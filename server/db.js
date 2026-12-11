import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { parseNames, splitEvenly } from './assign.js';
import {
  allowedDecisions,
  counts,
  locate,
  parseProcess,
  parseRoles,
  phoneKey,
  storedProcess,
  httpError,
} from './progress.js';
import { ROLE_BY_ID, ROLE_CATALOG, assertRole, roleFromRound } from './roles.js';

const dataDir = path.resolve('data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'campus.sqlite'));
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS drives (
    id INTEGER PRIMARY KEY,
    college_name TEXT NOT NULL,
    visit_date TEXT NOT NULL,
    venue TEXT NOT NULL DEFAULT '',
    roles TEXT NOT NULL DEFAULT '[]',
    process TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY,
    drive_id INTEGER NOT NULL REFERENCES drives(id),
    reg_no TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL,
    phone_key TEXT NOT NULL,
    branch TEXT NOT NULL DEFAULT '',
    year TEXT NOT NULL DEFAULT '',
    role_applied TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS evaluations (
    id INTEGER PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    stage TEXT NOT NULL,
    panelist TEXT NOT NULL DEFAULT '',
    score INTEGER,
    decision TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    group_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE (student_id, stage)
  );

  CREATE TABLE IF NOT EXISTS gd_groups (
    id INTEGER PRIMARY KEY,
    drive_id INTEGER NOT NULL REFERENCES drives(id),
    name TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT '',
    panelist TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS gd_members (
    group_id INTEGER NOT NULL REFERENCES gd_groups(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL UNIQUE REFERENCES students(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, student_id)
  );

  CREATE TABLE IF NOT EXISTS reg_counters (
    drive_id INTEGER PRIMARY KEY REFERENCES drives(id),
    next_no INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS gd_calls (
    student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
    status TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS panelists (
    id INTEGER PRIMARY KEY,
    drive_id INTEGER NOT NULL REFERENCES drives(id),
    round TEXT NOT NULL,
    name TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    login TEXT,
    password_hash TEXT,
    role TEXT NOT NULL,
    drive_id INTEGER REFERENCES drives(id) ON DELETE CASCADE,
    panelist_id INTEGER UNIQUE REFERENCES panelists(id) ON DELETE SET NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );
`);

const driveColumns = db.prepare('PRAGMA table_info(drives)').all();
if (!driveColumns.some((column) => column.name === 'process')) {
  db.exec("ALTER TABLE drives ADD COLUMN process TEXT NOT NULL DEFAULT ''");
}
if (!driveColumns.some((column) => column.name === 'active')) {
  db.exec('ALTER TABLE drives ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
}

const groupColumns = db.prepare('PRAGMA table_info(gd_groups)').all();
if (!groupColumns.some((column) => column.name === 'panelist_id')) {
  db.exec('ALTER TABLE gd_groups ADD COLUMN panelist_id INTEGER');
}

const panelistColumns = db.prepare('PRAGMA table_info(panelists)').all();
if (!panelistColumns.some((column) => column.name === 'team_gd_id')) {
  db.exec('ALTER TABLE panelists ADD COLUMN team_gd_id INTEGER');
}

const callColumns = db.prepare('PRAGMA table_info(gd_calls)').all();
if (!callColumns.some((column) => column.name === 'started_at')) {
  db.exec('ALTER TABLE gd_calls ADD COLUMN started_at TEXT');
}
if (!callColumns.some((column) => column.name === 'panelist_id')) {
  db.exec('ALTER TABLE gd_calls ADD COLUMN panelist_id INTEGER');
}
if (!callColumns.some((column) => column.name === 'stage')) {
  db.exec('ALTER TABLE gd_calls ADD COLUMN stage TEXT');
}

/** Rounds where every cleared candidate is visible to all desks; claim locks on Call in. */
const SHARED_POOL_ROUNDS = new Set(['L2']);
const TIMER_ROUNDS = new Set(['L1', 'L2']);

const sessionColumns = db.prepare('PRAGMA table_info(sessions)').all();
if (!sessionColumns.some((column) => column.name === 'user_id')) {
  db.exec('ALTER TABLE sessions ADD COLUMN user_id INTEGER');
}

const userColumns = db.prepare('PRAGMA table_info(users)').all();
if (!userColumns.some((column) => column.name === 'password_plain')) {
  db.exec('ALTER TABLE users ADD COLUMN password_plain TEXT');
}
if (!userColumns.some((column) => column.name === 'team_gd_id')) {
  db.exec('ALTER TABLE users ADD COLUMN team_gd_id INTEGER');
}

const evaluationColumns = db.prepare('PRAGMA table_info(evaluations)').all();
if (!evaluationColumns.some((column) => column.name === 'marks_json')) {
  db.exec('ALTER TABLE evaluations ADD COLUMN marks_json TEXT');
}
if (!evaluationColumns.some((column) => column.name === 'interview_started_at')) {
  db.exec('ALTER TABLE evaluations ADD COLUMN interview_started_at TEXT');
}
if (!evaluationColumns.some((column) => column.name === 'duration_seconds')) {
  db.exec('ALTER TABLE evaluations ADD COLUMN duration_seconds INTEGER');
}

const INTERVIEW_MARK_STAGES = new Set(['L1', 'L2', 'MANAGERIAL']);
const MARK_FIELDS = [
  { key: 'technical', label: 'Technical' },
  { key: 'communication', label: 'Communication' },
  { key: 'confidence', label: 'Confidence' },
  { key: 'attitude', label: 'Attitude' },
];

db.exec(`
  CREATE TABLE IF NOT EXISTS interview_assignments (
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    panelist_id INTEGER NOT NULL REFERENCES panelists(id) ON DELETE CASCADE,
    stage TEXT NOT NULL,
    PRIMARY KEY (student_id, stage)
  );

  CREATE TABLE IF NOT EXISTS volunteer_calls (
    student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

function withTx(run) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // The transaction may already be closed.
    }
    throw error;
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const next = crypto.scryptSync(password, salt, 32);
  const previous = Buffer.from(hash, 'hex');
  if (next.length !== previous.length) return false;
  return crypto.timingSafeEqual(next, previous);
}

function setting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

function putSetting(key, value) {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

const DESK_DEFAULT_PASSWORD = 'campus123';

// Desk accounts keep a shareable password so admin can email it and reuse it later.
db.prepare(`
  UPDATE users
  SET password_plain = ?
  WHERE role != 'ADMIN'
    AND password_hash IS NOT NULL
    AND (password_plain IS NULL OR trim(password_plain) = '')
`).run(DESK_DEFAULT_PASSWORD);

function loginSlug(name, fallback = 'user') {
  const base = String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '.')
    .slice(0, 28);
  return base || fallback;
}

function uniqueLogin(name, excludeId = null) {
  const base = loginSlug(name);
  let candidate = base;
  let n = 2;
  while (true) {
    const row = excludeId == null
      ? db.prepare('SELECT id FROM users WHERE lower(login) = ?').get(candidate)
      : db.prepare('SELECT id FROM users WHERE lower(login) = ? AND id != ?').get(candidate, excludeId);
    if (!row) return candidate;
    candidate = `${base}${n}`;
    n += 1;
    if (n > 99) return `${base}${crypto.randomBytes(2).toString('hex')}`;
  }
}

function userFrom(row) {
  if (!row) return null;
  const role = ROLE_BY_ID[row.role] || ROLE_BY_ID.VOLUNTEER;
  let deskToken = null;
  if (row.panelist_id) {
    deskToken = db.prepare('SELECT token FROM panelists WHERE id = ?').get(row.panelist_id)?.token || null;
  }
  let teamGdId = row.team_gd_id || null;
  let teamName = null;
  if (teamGdId) {
    teamName = db.prepare('SELECT name FROM panelists WHERE id = ?').get(teamGdId)?.name || null;
  }
  return {
    id: row.id,
    name: row.name,
    login: row.login || '',
    role: role.id,
    roleLabel: role.label,
    driveId: row.drive_id || null,
    panelistId: row.panelist_id || null,
    teamGdId,
    teamName,
    deskToken,
    hasPassword: Boolean(row.password_hash),
    defaultPassword: row.password_hash ? null : DESK_DEFAULT_PASSWORD,
    active: row.active !== 0,
    createdAt: row.created_at,
    permissions: {
      canSeeAllDrives: role.canSeeAllDrives,
      canManageSetup: role.canManageSetup,
      canManageUsers: role.canManageUsers,
      canExport: role.canExport,
      canDecide: role.canDecide,
      seesAllCandidates: role.seesAllCandidates,
      seesPriorReviews: role.seesPriorReviews,
      round: role.round,
    },
  };
}

function ensureDeskCredentials(userId) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row) return null;
  const role = ROLE_BY_ID[row.role];
  const needsDeskLogin = role?.round || role?.id === 'VOLUNTEER' || role?.id === 'HR';
  if (!needsDeskLogin && role?.id !== 'ADMIN') return getUser(userId);
  let login = row.login;
  let passwordHash = row.password_hash;
  let passwordPlain = row.password_plain;
  let changed = false;
  if (!login) {
    login = uniqueLogin(row.name, row.id);
    changed = true;
  }
  if (!passwordHash) {
    passwordHash = hashPassword(DESK_DEFAULT_PASSWORD);
    passwordPlain = DESK_DEFAULT_PASSWORD;
    changed = true;
  } else if (!passwordPlain && row.role !== 'ADMIN') {
    passwordPlain = DESK_DEFAULT_PASSWORD;
    changed = true;
  }
  if (changed) {
    db.prepare('UPDATE users SET login = ?, password_hash = ?, password_plain = ? WHERE id = ?')
      .run(login, passwordHash, passwordPlain || null, row.id);
  }
  return getUser(userId);
}

function ensureAdminUser() {
  const existing = db.prepare(`SELECT id FROM users WHERE role = 'ADMIN' ORDER BY id LIMIT 1`).get();
  if (existing) return Number(existing.id);
  const info = db.prepare(`
    INSERT INTO users (name, login, password_hash, role, drive_id, panelist_id, active, created_at)
    VALUES (?, ?, ?, 'ADMIN', NULL, NULL, 1, ?)
  `).run('Campus Admin', 'admin', setting('password_hash'), new Date().toISOString());
  return Number(info.lastInsertRowid);
}

function syncUserForPanelist(panelist) {
  const roleId = roleFromRound(panelist.round);
  if (!roleId) return null;
  const existing = db.prepare('SELECT * FROM users WHERE panelist_id = ?').get(panelist.id);
  if (existing) {
    db.prepare(`
      UPDATE users
      SET name = ?, role = ?, drive_id = ?, active = 1
      WHERE id = ?
    `).run(panelist.name, roleId, panelist.drive_id, existing.id);
    ensureDeskCredentials(existing.id);
    return Number(existing.id);
  }
  const byName = db.prepare(`
    SELECT * FROM users
    WHERE drive_id = ? AND role = ? AND panelist_id IS NULL AND lower(name) = lower(?)
    LIMIT 1
  `).get(panelist.drive_id, roleId, panelist.name);
  if (byName) {
    db.prepare('UPDATE users SET panelist_id = ?, name = ?, active = 1 WHERE id = ?')
      .run(panelist.id, panelist.name, byName.id);
    ensureDeskCredentials(byName.id);
    return Number(byName.id);
  }
  const login = uniqueLogin(panelist.name);
  const info = db.prepare(`
    INSERT INTO users (name, login, password_hash, password_plain, role, drive_id, panelist_id, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    panelist.name,
    login,
    hashPassword(DESK_DEFAULT_PASSWORD),
    DESK_DEFAULT_PASSWORD,
    roleId,
    panelist.drive_id,
    panelist.id,
    new Date().toISOString(),
  );
  return Number(info.lastInsertRowid);
}

function backfillUsersFromPanelists() {
  const rows = db.prepare('SELECT id, drive_id, round, name FROM panelists ORDER BY id').all();
  for (const row of rows) syncUserForPanelist(row);
  const deskUsers = db.prepare(`
    SELECT id FROM users
    WHERE role IN ('GD_MODERATOR', 'L1_INTERVIEWER', 'L2_INTERVIEWER', 'MANAGERIAL_INTERVIEWER', 'HR', 'VOLUNTEER')
  `).all();
  for (const row of deskUsers) ensureDeskCredentials(row.id);
}

function ensureAuth() {
  if (!setting('password_hash')) {
    putSetting('password_hash', hashPassword('campus'));
    putSetting('password_changed', '0');
  }
  ensureAdminUser();
  backfillUsersFromPanelists();
}

/** Keep only the live AITR campus drive visible. */
function ensurePrimaryDriveOnly() {
  const primary = db.prepare(`
    SELECT id FROM drives
    ORDER BY CASE WHEN upper(college_name) = 'AITR' THEN 0 ELSE 1 END, id
    LIMIT 1
  `).get();
  if (!primary) return;
  db.prepare(`
    UPDATE drives
    SET college_name = 'AITR',
        venue = CASE WHEN venue IS NULL OR trim(venue) = '' THEN 'AITR Campus' ELSE venue END,
        active = 1
    WHERE id = ?
  `).run(primary.id);
  const extras = db.prepare('SELECT id FROM drives WHERE id != ?').all(primary.id);
  for (const row of extras) {
    db.prepare('UPDATE drives SET active = 0 WHERE id = ?').run(row.id);
    db.prepare('UPDATE users SET active = 0 WHERE drive_id = ?').run(row.id);
  }
}

ensureAuth();
ensurePrimaryDriveOnly();

function driveFrom(row) {
  const process = storedProcess(row.process);
  return {
    id: row.id,
    collegeName: row.college_name,
    visitDate: row.visit_date,
    venue: row.venue,
    roles: JSON.parse(row.roles || '[]'),
    process: process.steps,
    processChosen: process.chosen,
    active: row.active !== 0,
    createdAt: row.created_at,
  };
}

function assertDriveActive(drive, { allowInactive = false } = {}) {
  if (!drive) throw httpError(404, 'Drive not found');
  if (!allowInactive && drive.active === false) {
    throw httpError(404, 'This drive is not active');
  }
  return drive;
}

function parseMarks(raw) {
  if (!raw) return null;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object') return null;
    const marks = {};
    for (const field of MARK_FIELDS) {
      const value = Number(parsed[field.key]);
      if (Number.isInteger(value) && value >= 1 && value <= 10) marks[field.key] = value;
    }
    return Object.keys(marks).length ? marks : null;
  } catch {
    return null;
  }
}

function evaluationFrom(row) {
  const marks = parseMarks(row.marks_json);
  return {
    stage: row.stage,
    panelist: row.panelist,
    score: row.score,
    marks,
    decision: row.decision,
    notes: row.notes,
    groupName: row.group_name,
    at: row.created_at,
    interviewStartedAt: row.interview_started_at || null,
    durationSeconds: row.duration_seconds == null ? null : Number(row.duration_seconds),
  };
}

function studentFrom(row, evaluations, order) {
  const position = locate(evaluations, order);
  return {
    id: row.id,
    driveId: row.drive_id,
    regNo: row.reg_no,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    branch: row.branch,
    year: row.year,
    roleApplied: row.role_applied,
    note: row.note,
    createdAt: row.created_at,
    evaluations,
    waitingAt: position.waitingAt,
    outcome: position.outcome,
  };
}

function listEvaluations(driveId) {
  return db.prepare(`
    SELECT e.*
    FROM evaluations e
    JOIN students s ON s.id = e.student_id
    WHERE s.drive_id = ?
    ORDER BY e.id
  `).all(driveId);
}

function listCalls(driveId) {
  return new Map(
    db.prepare(`
      SELECT c.student_id, c.status
      FROM gd_calls c
      JOIN students s ON s.id = c.student_id
      WHERE s.drive_id = ?
    `).all(driveId).map((row) => [row.student_id, row.status]),
  );
}

export function listStudents(driveId) {
  const drive = getDrive(driveId);
  const order = drive?.process;
  const rows = db.prepare('SELECT * FROM students WHERE drive_id = ? ORDER BY id').all(driveId);
  const grouped = new Map();
  for (const row of listEvaluations(driveId)) {
    const list = grouped.get(row.student_id) || [];
    list.push(evaluationFrom(row));
    grouped.set(row.student_id, list);
  }
  const calls = listCalls(driveId);
  return rows.map((row) => {
    const student = studentFrom(row, grouped.get(row.id) || [], order);
    student.call = calls.get(row.id) || null;
    return student;
  });
}

export function getDrive(id) {
  const row = db.prepare('SELECT * FROM drives WHERE id = ?').get(id);
  return row ? driveFrom(row) : null;
}

function deskRoleLabel(round) {
  if (round === 'GD') return 'GD moderator';
  if (round === 'L1') return 'L1 interviewer';
  if (round === 'L2') return 'L2 interviewer';
  if (round === 'MANAGERIAL') return 'Managerial interviewer';
  if (round === 'HR') return 'HR';
  return 'Evaluator';
}

function withStudentDesks(driveId, students) {
  const groups = listGroups(driveId);
  const panelists = listPanelists(driveId);
  const assignments = listAssignments(driveId);
  const panelistById = new Map(panelists.map((person) => [person.id, person]));
  const groupByStudent = new Map();
  groups.forEach((group, index) => {
    const info = {
      id: group.id,
      name: group.name,
      letter: String.fromCharCode(65 + index),
      moderator: group.panelist || '',
    };
    for (const studentId of group.memberIds) groupByStudent.set(studentId, info);
  });
  const assignmentByKey = new Map(
    assignments.map((row) => [`${row.student_id}:${row.stage}`, row]),
  );

  return students.map((student) => {
    const group = groupByStudent.get(student.id) || null;
    let desk = null;
    const stage = student.waitingAt;
    if (stage === 'GD' && group?.moderator) {
      desk = {
        round: 'GD',
        role: 'GD moderator',
        name: group.moderator,
        group: group.letter,
      };
    } else if (stage) {
      const assigned = assignmentByKey.get(`${student.id}:${stage}`);
      const person = assigned ? panelistById.get(assigned.panelist_id) : null;
      const claim = SHARED_POOL_ROUNDS.has(stage) ? claimCall(student.id) : null;
      const claimPerson = claim?.panelist_id ? panelistById.get(claim.panelist_id) : null;
      if (claimPerson && claim.status === 'IN') {
        desk = {
          round: stage,
          role: deskRoleLabel(stage),
          name: claimPerson.name,
          group: group?.letter || null,
        };
      } else if (person) {
        desk = {
          round: stage,
          role: deskRoleLabel(stage),
          name: person.name,
          group: group?.letter || null,
        };
      } else if (SHARED_POOL_ROUNDS.has(stage)) {
        desk = {
          round: stage,
          role: deskRoleLabel(stage),
          name: 'Open pool',
          group: group?.letter || null,
        };
      } else if (group?.moderator && stage === 'GD') {
        desk = {
          round: 'GD',
          role: 'GD moderator',
          name: group.moderator,
          group: group.letter,
        };
      }
    }
    return { ...student, group, desk };
  });
}

export function driveBundle(id) {
  const drive = getDrive(id);
  if (!drive || !drive.active) return null;
  const students = withStudentDesks(id, listStudents(id));
  return {
    drive,
    students,
    groups: listGroups(id),
    panelists: enrichPanelists(id, students),
    counts: counts(students, drive.process),
  };
}

function emptyRoundBucket() {
  return { evaluated: 0, passed: 0, failed: 0, hold: 0, pending: 0 };
}

function markRound(bucket, decision) {
  if (!decision) {
    bucket.pending += 1;
    return;
  }
  bucket.evaluated += 1;
  if (decision === 'CLEARED' || decision === 'SELECTED') bucket.passed += 1;
  else if (decision === 'NOT_CLEARED') bucket.failed += 1;
  else if (decision === 'ON_HOLD') bucket.hold += 1;
}

export function driveReports(id) {
  const drive = getDrive(id);
  if (!drive) return null;
  const students = listStudents(id);
  const groups = listGroups(id);
  const panelists = enrichPanelists(id, students);
  const order = drive.process || [];
  const studentById = new Map(students.map((student) => [student.id, student]));

  const byRound = order.map((stage) => {
    const bucket = { stage, ...emptyRoundBucket(), eligible: 0 };
    for (const student of students) {
      if (!stageReached(student, stage, order)) continue;
      bucket.eligible += 1;
      const result = student.evaluations.find((item) => item.stage === stage);
      markRound(bucket, result?.decision);
    }
    return bucket;
  });

  const branchMap = new Map();
  for (const student of students) {
    const branch = String(student.branch || '').trim() || 'Unspecified';
    if (!branchMap.has(branch)) {
      branchMap.set(branch, {
        branch,
        registered: 0,
        selected: 0,
        rejected: 0,
        onHold: 0,
        inProcess: 0,
        rounds: Object.fromEntries(order.map((stage) => [stage, emptyRoundBucket()])),
      });
    }
    const row = branchMap.get(branch);
    row.registered += 1;
    if (student.outcome === 'SELECTED') row.selected += 1;
    else if (student.outcome === 'REJECTED') row.rejected += 1;
    else if (student.outcome === 'ON_HOLD') row.onHold += 1;
    else row.inProcess += 1;
    for (const stage of order) {
      if (!stageReached(student, stage, order)) continue;
      const result = student.evaluations.find((item) => item.stage === stage);
      markRound(row.rounds[stage], result?.decision);
    }
  }
  const byBranch = [...branchMap.values()].sort((a, b) => b.registered - a.registered || a.branch.localeCompare(b.branch));

  const evaluatorMap = new Map();
  for (const student of students) {
    for (const evaluation of student.evaluations) {
      const key = `${evaluation.stage}::${(evaluation.panelist || 'Unknown').trim() || 'Unknown'}`;
      if (!evaluatorMap.has(key)) {
        evaluatorMap.set(key, {
          name: (evaluation.panelist || 'Unknown').trim() || 'Unknown',
          round: evaluation.stage,
          evaluated: 0,
          passed: 0,
          failed: 0,
          hold: 0,
        });
      }
      const row = evaluatorMap.get(key);
      row.evaluated += 1;
      if (evaluation.decision === 'CLEARED' || evaluation.decision === 'SELECTED') row.passed += 1;
      else if (evaluation.decision === 'NOT_CLEARED') row.failed += 1;
      else if (evaluation.decision === 'ON_HOLD') row.hold += 1;
    }
  }
  for (const person of panelists) {
    const key = `${person.round}::${person.name}`;
    if (!evaluatorMap.has(key)) {
      evaluatorMap.set(key, {
        name: person.name,
        round: person.round,
        evaluated: 0,
        passed: 0,
        failed: 0,
        hold: 0,
      });
    }
  }
  const byEvaluator = [...evaluatorMap.values()].sort((a, b) => {
    const ai = order.indexOf(a.round);
    const bi = order.indexOf(b.round);
    if (ai !== bi) return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    return b.evaluated - a.evaluated || a.name.localeCompare(b.name);
  });

  const byGroup = groups.map((group, index) => {
    const members = group.memberIds.map((studentId) => studentById.get(studentId)).filter(Boolean);
    const bucket = {
      id: group.id,
      name: group.name,
      letter: String.fromCharCode(65 + index),
      moderator: group.panelist || '—',
      members: members.length,
      waiting: 0,
      passed: 0,
      failed: 0,
      hold: 0,
    };
    for (const student of members) {
      const result = student.evaluations.find((item) => item.stage === 'GD');
      if (!result) bucket.waiting += 1;
      else if (result.decision === 'CLEARED') bucket.passed += 1;
      else if (result.decision === 'NOT_CLEARED') bucket.failed += 1;
      else if (result.decision === 'ON_HOLD') bucket.hold += 1;
    }
    return bucket;
  });

  const tally = counts(students, order);
  return {
    drive,
    overview: {
      registered: tally.registered,
      selected: tally.selected,
      rejected: tally.rejected,
      onHold: students.filter((student) => student.outcome === 'ON_HOLD').length,
      inProcess: students.filter((student) => student.outcome === 'IN_PROCESS').length,
    },
    byRound,
    byBranch,
    byEvaluator,
    byGroup,
  };
}

function gdProgress(students, memberIds) {
  const members = students.filter((student) => memberIds.includes(student.id));
  let cleared = 0;
  let outside = 0;
  let waiting = 0;
  let inProgress = 0;
  for (const student of members) {
    const result = student.evaluations.find((item) => item.stage === 'GD');
    if (result?.decision === 'CLEARED') cleared += 1;
    else if (result) outside += 1;
    else if (student.call === 'IN') inProgress += 1;
    else if (student.call === 'ABSENT') outside += 1;
    else waiting += 1;
  }
  return { students: members.length, cleared, outside, waiting, inProgress };
}

function stageReached(student, stage, order) {
  const index = order.indexOf(stage);
  if (index < 0) return false;
  if (student.evaluations.some((item) => order.indexOf(item.stage) >= index)) return true;
  if (student.waitingAt && order.indexOf(student.waitingAt) >= index) return true;
  return false;
}

function pipelineStats(students, order) {
  return order.map((stage) => {
    let eligible = 0;
    let evaluated = 0;
    let recommended = 0;
    let notRecommended = 0;
    for (const student of students) {
      if (!stageReached(student, stage, order)) continue;
      eligible += 1;
      const result = student.evaluations.find((item) => item.stage === stage);
      if (!result) continue;
      evaluated += 1;
      if (result.decision === 'CLEARED' || result.decision === 'SELECTED') recommended += 1;
      else if (result.decision === 'NOT_CLEARED') notRecommended += 1;
    }
    const progress = eligible ? Math.round((evaluated / eligible) * 100) : 0;
    return { id: stage, eligible, evaluated, recommended, notRecommended, progress };
  });
}

function recentActivity(driveId) {
  return db.prepare(`
    SELECT s.full_name AS name, e.stage, e.decision, e.created_at AS at
    FROM evaluations e
    JOIN students s ON s.id = e.student_id
    WHERE s.drive_id = ?
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT 8
  `).all(driveId).map((row) => ({
    name: row.name,
    stage: row.stage,
    decision: row.decision,
    at: row.at,
  }));
}

function liveOps(driveId, panelists) {
  const deskRounds = new Set(['GD', 'L1', 'L2', 'MANAGERIAL', 'HR', 'WRITTEN', 'MACHINE']);
  const gdOrder = panelists.filter((person) => person.round === 'GD');
  const groupLetter = new Map(gdOrder.map((person, index) => [person.id, String.fromCharCode(65 + index)]));
  return panelists
    .filter((person) => deskRounds.has(person.round))
    .map((person) => {
      const letter = person.round === 'GD'
        ? groupLetter.get(person.id)
        : groupLetter.get(person.teamGdId) || '—';
      return {
        id: person.id,
        name: person.name,
        token: person.token,
        round: person.round,
        group: letter || '—',
        waiting: person.waiting || 0,
        inProgress: person.inProgress || 0,
        students: person.students || 0,
        cleared: person.cleared || 0,
        outside: person.outside || 0,
      };
    });
}

function dashboardFor(drive, students, panelists) {
  const tally = counts(students, drive.process);
  const interviewsToday = db.prepare(`
    SELECT COUNT(*) AS n
    FROM evaluations e
    JOIN students s ON s.id = e.student_id
    WHERE s.drive_id = ? AND date(e.created_at) = date('now', 'localtime')
  `).get(drive.id).n;
  const pending = students.filter((student) => student.outcome === 'IN_PROCESS' || student.outcome === 'ON_HOLD').length;
  return {
    stats: {
      registered: tally.registered,
      selected: tally.selected,
      interviewsToday,
      pending,
    },
    pipeline: pipelineStats(students, drive.process),
    liveOps: liveOps(drive.id, panelists),
    activity: recentActivity(drive.id),
  };
}

export function listDrives({ includeInactive = false } = {}) {
  const rows = includeInactive
    ? db.prepare('SELECT * FROM drives ORDER BY visit_date DESC, id DESC').all()
    : db.prepare('SELECT * FROM drives WHERE active != 0 ORDER BY visit_date DESC, id DESC').all();
  return rows.map((row) => {
    const drive = driveFrom(row);
    const students = listStudents(drive.id);
    const panelists = enrichPanelists(drive.id, students);
    return {
      ...drive,
      counts: counts(students, drive.process),
      panelists,
      dashboard: dashboardFor(drive, students, panelists),
    };
  });
}

function cleanText(value, max, label, { required = false } = {}) {
  const text = String(value || '').trim().replace(/\s+/g, ' ');
  if (required && text.length < 2) throw httpError(400, `Enter the ${label}`);
  if (text.length > max) throw httpError(400, `${label} is too long`);
  return text;
}

function cleanCollege(value) {
  return cleanText(value, 120, 'college name', { required: true });
}

function cleanDate(value) {
  const date = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'Choose the visit date');
  return date;
}

export function createDrive(input) {
  const collegeName = cleanCollege(input.collegeName);
  const visitDate = cleanDate(input.visitDate);
  const venue = cleanText(input.venue, 160, 'Venue');
  const roles = JSON.stringify(parseRoles(input.roles));
  const info = db.prepare(`
    INSERT INTO drives (college_name, visit_date, venue, roles, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(collegeName, visitDate, venue, roles, new Date().toISOString());
  return getDrive(Number(info.lastInsertRowid));
}

export function updateDrive(id, input) {
  if (!getDrive(id)) throw httpError(404, 'Drive not found');
  const collegeName = cleanCollege(input.collegeName);
  const visitDate = cleanDate(input.visitDate);
  const venue = cleanText(input.venue, 160, 'Venue');
  const roles = JSON.stringify(parseRoles(input.roles));
  db.prepare(`
    UPDATE drives
    SET college_name = ?, visit_date = ?, venue = ?, roles = ?
    WHERE id = ?
  `).run(collegeName, visitDate, venue, roles, id);
  return driveBundle(id);
}

function cleanEmail(email) {
  const value = String(email || '').trim();
  if (!value) return '';
  if (value.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw httpError(400, 'Enter a valid email or leave it blank');
  }
  return value;
}

function cleanPhone(phone) {
  const value = String(phone || '').trim();
  const key = phoneKey(value);
  if (key.length < 10 || key.length > 15) {
    throw httpError(400, 'Enter a phone number with at least 10 digits');
  }
  return { phone: value.slice(0, 20), phoneKey: key };
}

function studentFields(input, { includeNote }) {
  const fullName = cleanText(input.fullName, 80, 'student name', { required: true });
  const { phone, phoneKey: key } = cleanPhone(input.phone);
  const email = cleanEmail(input.email);
  const branch = cleanText(input.branch, 80, 'Branch');
  const year = cleanText(input.year, 40, 'Year');
  const roleApplied = cleanText(input.roleApplied, 80, 'Role');
  const note = includeNote ? cleanText(input.note, 500, 'Note') : '';
  return { fullName, phone, phoneKey: key, email, branch, year, roleApplied, note };
}

function assertPhoneFree(driveId, key, exceptId = null) {
  const row = db.prepare(`
    SELECT id FROM students
    WHERE drive_id = ? AND phone_key = ? AND id != ?
  `).get(driveId, key, exceptId || 0);
  if (row) throw httpError(409, 'This phone number is already registered for the drive');
}

function insertStudent(driveId, fields) {
  return withTx(() => {
    assertPhoneFree(driveId, fields.phoneKey);
    const counter = db.prepare('SELECT next_no FROM reg_counters WHERE drive_id = ?').get(driveId);
    const number = counter ? counter.next_no : 1;
    if (counter) {
      db.prepare('UPDATE reg_counters SET next_no = ? WHERE drive_id = ?').run(number + 1, driveId);
    } else {
      db.prepare('INSERT INTO reg_counters (drive_id, next_no) VALUES (?, ?)').run(driveId, number + 1);
    }
    const regNo = `CD-${driveId}-${String(number).padStart(3, '0')}`;
    const info = db.prepare(`
      INSERT INTO students (
        drive_id, reg_no, full_name, email, phone, phone_key, branch, year, role_applied, note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      driveId,
      regNo,
      fields.fullName,
      fields.email,
      fields.phone,
      fields.phoneKey,
      fields.branch,
      fields.year,
      fields.roleApplied,
      fields.note,
      new Date().toISOString(),
    );
    return Number(info.lastInsertRowid);
  });
}

export function registerStudent(driveId, input, { includeNote = false } = {}) {
  if (!getDrive(driveId)) throw httpError(404, 'Drive not found');
  const fields = studentFields(input, { includeNote });
  const id = insertStudent(driveId, fields);
  return getStudent(id);
}

export function importStudents(driveId, rows) {
  if (!getDrive(driveId)) throw httpError(404, 'Drive not found');
  const existing = db.prepare('SELECT phone_key FROM students WHERE drive_id = ?').all(driveId);
  const seen = new Set(existing.map((row) => row.phone_key));
  const added = [];
  const skipped = [];
  for (const row of rows) {
    const key = phoneKey(row.phone);
    if (key && seen.has(key)) {
      skipped.push({
        row: row.rowNumber,
        name: row.fullName,
        reason: 'This phone number is already on the drive or repeated in the sheet',
      });
      continue;
    }
    try {
      const student = registerStudent(driveId, row, { includeNote: true });
      if (key) seen.add(key);
      added.push({ row: row.rowNumber, name: student.fullName, regNo: student.regNo });
    } catch (error) {
      skipped.push({
        row: row.rowNumber,
        name: row.fullName,
        reason: error.status ? error.message : 'Could not add this row',
      });
    }
  }
  return { added, skipped };
}

export function getStudent(id) {
  const row = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  if (!row) return null;
  const evaluations = db.prepare(`
    SELECT * FROM evaluations WHERE student_id = ? ORDER BY id
  `).all(id).map(evaluationFrom);
  const drive = getDrive(row.drive_id);
  const student = studentFrom(row, evaluations, drive?.process);
  const call = db.prepare('SELECT status, started_at FROM gd_calls WHERE student_id = ?').get(id);
  student.call = call?.status || null;
  student.callStartedAt = call?.started_at || null;
  return student;
}

export function studentDetail(id) {
  const student = getStudent(id);
  if (!student) return null;
  const drive = getDrive(student.driveId);
  if (!drive) return null;
  const group = db.prepare(`
    SELECT g.name, g.panelist, g.panelist_id
    FROM gd_members m
    JOIN gd_groups g ON g.id = m.group_id
    WHERE m.student_id = ?
  `).get(id);
  const assignment = db.prepare(`
    SELECT a.stage, a.panelist_id, p.name AS panelist_name, p.round
    FROM interview_assignments a
    JOIN panelists p ON p.id = a.panelist_id
    WHERE a.student_id = ?
    ORDER BY a.stage
  `).all(id).map((row) => ({
    stage: row.stage,
    panelistId: row.panelist_id,
    panelistName: row.panelist_name,
    round: row.round,
  }));
  return {
    drive,
    student,
    group: group ? {
      name: group.name,
      moderator: group.panelist,
      panelistId: group.panelist_id,
    } : null,
    assignments: assignment,
  };
}

export function updateStudent(id, input) {
  const existing = getStudent(id);
  if (!existing) throw httpError(404, 'Student not found');
  const fields = studentFields({ ...input, note: input.note ?? existing.note }, { includeNote: true });
  assertPhoneFree(existing.driveId, fields.phoneKey, id);
  db.prepare(`
    UPDATE students
    SET full_name = ?, email = ?, phone = ?, phone_key = ?, branch = ?, year = ?, role_applied = ?, note = ?
    WHERE id = ?
  `).run(
    fields.fullName,
    fields.email,
    fields.phone,
    fields.phoneKey,
    fields.branch,
    fields.year,
    fields.roleApplied,
    fields.note,
    id,
  );
  return getStudent(id);
}

export function deleteStudent(id) {
  const existing = getStudent(id);
  if (!existing) throw httpError(404, 'Student not found');
  if (existing.evaluations.length > 0) {
    throw httpError(400, 'This student already has a round result. Undo that result first.');
  }
  db.prepare('DELETE FROM students WHERE id = ?').run(id);
}

function cleanScore(score, { required = false, label = 'Score' } = {}) {
  if (score === '' || score === null || score === undefined) {
    if (required) throw httpError(400, `${label} is required (1 to 10)`);
    return null;
  }
  const value = Number(score);
  if (!Number.isInteger(value) || value < 1 || value > 10) {
    throw httpError(400, `${label} must be a whole number from 1 to 10`);
  }
  return value;
}

function cleanInterviewMarks(input, stage) {
  if (!INTERVIEW_MARK_STAGES.has(stage)) {
    return { marks: null, score: cleanScore(input.score), marksJson: null };
  }
  const source = input.marks && typeof input.marks === 'object' ? input.marks : input;
  const marks = {};
  for (const field of MARK_FIELDS) {
    marks[field.key] = cleanScore(source[field.key], { required: true, label: field.label });
  }
  const score = Math.round(
    (marks.technical + marks.communication + marks.confidence + marks.attitude) / 4,
  );
  return { marks, score, marksJson: JSON.stringify(marks) };
}

export function saveDecision(studentId, input) {
  const student = getStudent(studentId);
  if (!student) throw httpError(404, 'Student not found');
  const drive = getDrive(student.driveId);
  const order = drive?.process || [];
  const stage = String(input.stage || '');
  if (!order.includes(stage)) throw httpError(400, 'That step is not in this drive');
  const decision = String(input.decision || '');
  if (!allowedDecisions(stage, order).includes(decision)) {
    throw httpError(400, 'That result is not used in this step');
  }
  const position = locate(student.evaluations, order);
  if (position.outcome === 'REJECTED' || position.outcome === 'SELECTED' || position.waitingAt !== stage) {
    throw httpError(400, 'Record the result for the step this student is in');
  }
  const panelist = cleanText(input.panelist, 80, 'Panelist');
  const notes = String(input.notes || '').trim().slice(0, 2000);
  const groupName = cleanText(input.groupName, 80, 'Group');
  const { score, marksJson } = cleanInterviewMarks(input, stage);
  const now = new Date().toISOString();
  const interviewStartedAt = input.interviewStartedAt ? String(input.interviewStartedAt) : null;
  const durationSeconds = Number.isFinite(Number(input.durationSeconds))
    ? Math.max(0, Math.round(Number(input.durationSeconds)))
    : null;
  db.prepare(`
    INSERT INTO evaluations (
      student_id, stage, panelist, score, decision, notes, group_name, created_at, marks_json,
      interview_started_at, duration_seconds
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, stage) DO UPDATE SET
      panelist = excluded.panelist,
      score = excluded.score,
      decision = excluded.decision,
      notes = excluded.notes,
      group_name = excluded.group_name,
      created_at = excluded.created_at,
      marks_json = excluded.marks_json,
      interview_started_at = COALESCE(excluded.interview_started_at, evaluations.interview_started_at),
      duration_seconds = COALESCE(excluded.duration_seconds, evaluations.duration_seconds)
  `).run(
    studentId,
    stage,
    panelist,
    score,
    decision,
    notes,
    groupName,
    now,
    marksJson,
    interviewStartedAt,
    durationSeconds,
  );
  if (decision === 'CLEARED' || decision === 'SELECTED') {
    routeAfterClear(studentId, stage);
  }
  return getStudent(studentId);
}

function nextStageAfter(driveId, stage) {
  const order = getDrive(driveId)?.process || [];
  const index = order.indexOf(stage);
  return index >= 0 ? order[index + 1] || null : null;
}

function routeAfterClear(studentId, stage) {
  const student = getStudent(studentId);
  if (!student) return;
  const next = nextStageAfter(student.driveId, stage);
  if (!next) return;
  db.prepare('DELETE FROM interview_assignments WHERE student_id = ? AND stage = ?').run(studentId, next);
  if (stage === 'GD' && next === 'L1') {
    assignClearedGdToL1(student);
    return;
  }
  // Shared-pool rounds stay open to every desk until someone calls the candidate in.
  if (SHARED_POOL_ROUNDS.has(next)) return;
  assignEvenlyToRound(student, next);
}

function claimCall(studentId) {
  return db.prepare(`
    SELECT c.status, c.started_at, c.panelist_id, c.stage, p.name AS panelist_name
    FROM gd_calls c
    LEFT JOIN panelists p ON p.id = c.panelist_id
    WHERE c.student_id = ?
  `).get(studentId) || null;
}

function assignClearedGdToL1(student) {
  const group = db.prepare(`
    SELECT g.panelist_id
    FROM gd_members m
    JOIN gd_groups g ON g.id = m.group_id
    WHERE m.student_id = ?
  `).get(student.id);
  if (!group?.panelist_id) return;
  const interviewers = db.prepare(`
    SELECT id FROM panelists
    WHERE drive_id = ? AND round = 'L1' AND team_gd_id = ?
    ORDER BY id
  `).all(student.driveId, group.panelist_id);
  if (interviewers.length === 0) return;
  const counts = interviewers.map((person) => ({
    id: person.id,
    n: db.prepare(`
      SELECT COUNT(*) AS n FROM interview_assignments
      WHERE panelist_id = ? AND stage = 'L1'
    `).get(person.id).n,
  }));
  counts.sort((a, b) => a.n - b.n || a.id - b.id);
  db.prepare(`
    INSERT INTO interview_assignments (student_id, panelist_id, stage)
    VALUES (?, ?, 'L1')
    ON CONFLICT(student_id, stage) DO UPDATE SET panelist_id = excluded.panelist_id
  `).run(student.id, counts[0].id);
}

function assignEvenlyToRound(student, stage) {
  const interviewers = db.prepare(`
    SELECT id FROM panelists WHERE drive_id = ? AND round = ? ORDER BY id
  `).all(student.driveId, stage);
  if (interviewers.length === 0) return;
  const counts = interviewers.map((person) => ({
    id: person.id,
    n: db.prepare(`
      SELECT COUNT(*) AS n FROM interview_assignments
      WHERE panelist_id = ? AND stage = ?
    `).get(person.id, stage).n,
  }));
  counts.sort((a, b) => a.n - b.n || a.id - b.id);
  db.prepare(`
    INSERT INTO interview_assignments (student_id, panelist_id, stage)
    VALUES (?, ?, ?)
    ON CONFLICT(student_id, stage) DO UPDATE SET panelist_id = excluded.panelist_id
  `).run(student.id, counts[0].id, stage);
}

/** Assign waiting candidates when a desk round is added after people already cleared into it. */
function backfillRoundAssignments(driveId, stage) {
  if (!stage || stage === 'GD' || SHARED_POOL_ROUNDS.has(stage)) return;
  const interviewers = db.prepare(`
    SELECT id FROM panelists WHERE drive_id = ? AND round = ? ORDER BY id
  `).all(driveId, stage);
  if (interviewers.length === 0) return;
  const waiting = listStudents(driveId).filter((student) => (
    student.waitingAt === stage
    && (student.outcome === 'IN_PROCESS' || student.outcome === 'ON_HOLD')
  ));
  for (const student of waiting) {
    const existing = db.prepare(`
      SELECT 1 AS n FROM interview_assignments WHERE student_id = ? AND stage = ?
    `).get(student.id, stage);
    if (existing) continue;
    assignEvenlyToRound(student, stage);
  }
}

export function undoLatest(studentId) {
  const student = getStudent(studentId);
  if (!student) throw httpError(404, 'Student not found');
  const order = getDrive(student.driveId)?.process || [];
  const latest = [...order].reverse().find((stage) => student.evaluations.some((item) => item.stage === stage));
  if (!latest) throw httpError(400, 'There is no round result to undo');
  const next = nextStageAfter(student.driveId, latest);
  withTx(() => {
    db.prepare('DELETE FROM evaluations WHERE student_id = ? AND stage = ?').run(studentId, latest);
    if (next) db.prepare('DELETE FROM interview_assignments WHERE student_id = ? AND stage = ?').run(studentId, next);
  });
  return getStudent(studentId);
}

export function listGroups(driveId) {
  const groups = db.prepare('SELECT * FROM gd_groups WHERE drive_id = ? ORDER BY id').all(driveId);
  const members = db.prepare(`
    SELECT m.group_id, m.student_id
    FROM gd_members m
    JOIN gd_groups g ON g.id = m.group_id
    WHERE g.drive_id = ?
  `).all(driveId);
  return groups.map((group) => ({
    id: group.id,
    name: group.name,
    topic: group.topic,
    panelist: group.panelist,
    panelistId: group.panelist_id,
    memberIds: members.filter((member) => member.group_id === group.id).map((member) => member.student_id),
  }));
}

export function listPanelists(driveId) {
  return db.prepare(`
    SELECT id, round, name, token, team_gd_id
    FROM panelists
    WHERE drive_id = ?
    ORDER BY id
  `).all(driveId).map((row) => ({
    id: row.id,
    round: row.round,
    name: row.name,
    token: row.token,
    teamGdId: row.team_gd_id || null,
  }));
}

function listAssignments(driveId) {
  return db.prepare(`
    SELECT a.student_id, a.panelist_id, a.stage
    FROM interview_assignments a
    JOIN students s ON s.id = a.student_id
    WHERE s.drive_id = ?
  `).all(driveId);
}

function interviewerProgress(students, memberIds, stage) {
  const members = students.filter((student) => memberIds.includes(student.id));
  let waiting = 0;
  let inProgress = 0;
  let cleared = 0;
  let outside = 0;
  for (const student of members) {
    const result = student.evaluations.find((item) => item.stage === stage);
    if (result?.decision === 'CLEARED' || result?.decision === 'SELECTED') cleared += 1;
    else if (result) outside += 1;
    else if (student.waitingAt === stage && (student.outcome === 'IN_PROCESS' || student.outcome === 'ON_HOLD')) {
      if (student.call === 'IN') inProgress += 1;
      else waiting += 1;
    }
  }
  return { students: members.length, waiting, inProgress, cleared, outside };
}

function enrichPanelists(driveId, students) {
  const assignments = listAssignments(driveId);
  const groups = listGroups(driveId);
  const byPanelist = new Map();
  for (const row of assignments) {
    const list = byPanelist.get(row.panelist_id) || [];
    list.push(row.student_id);
    byPanelist.set(row.panelist_id, list);
  }
  const calls = new Map(
    db.prepare(`
      SELECT c.student_id, c.status, c.panelist_id
      FROM gd_calls c
      JOIN students s ON s.id = c.student_id
      WHERE s.drive_id = ?
    `).all(driveId).map((row) => [row.student_id, row]),
  );
  return listPanelists(driveId).map((person) => {
    if (person.round === 'GD') {
      const memberIds = groups.find((group) => group.panelistId === person.id)?.memberIds || [];
      return { ...person, ...gdProgress(students, memberIds) };
    }
    if (SHARED_POOL_ROUNDS.has(person.round)) {
      const memberIds = students
        .filter((student) => {
          if (student.waitingAt === person.round && (student.outcome === 'IN_PROCESS' || student.outcome === 'ON_HOLD')) {
            return true;
          }
          return (student.evaluations || []).some((item) => item.stage === person.round && item.panelist === person.name);
        })
        .map((student) => student.id);
      const members = students.filter((student) => memberIds.includes(student.id));
      let waiting = 0;
      let inProgress = 0;
      let cleared = 0;
      let outside = 0;
      for (const student of members) {
        const result = student.evaluations.find((item) => item.stage === person.round);
        if (result?.decision === 'CLEARED' || result?.decision === 'SELECTED') cleared += 1;
        else if (result) outside += 1;
        else if (student.waitingAt === person.round) {
          const call = calls.get(student.id);
          if (call?.status === 'IN' && call.panelist_id === person.id) inProgress += 1;
          else waiting += 1;
        }
      }
      return {
        ...person,
        students: members.length,
        waiting,
        inProgress,
        cleared,
        outside,
        sharedPool: true,
      };
    }
    const memberIds = byPanelist.get(person.id) || [];
    return { ...person, ...interviewerProgress(students, memberIds, person.round) };
  });
}

function namesFrom(input) {
  try {
    return parseNames(input);
  } catch (error) {
    throw httpError(400, error.message);
  }
}

function syncPanelists(driveId, round, names) {
  const existing = db.prepare('SELECT * FROM panelists WHERE drive_id = ? AND round = ? ORDER BY id').all(driveId, round);
  const pool = [...existing];
  const next = [];
  for (const name of names) {
    const index = pool.findIndex((row) => row.name.toLowerCase() === name.toLowerCase());
    if (index >= 0) {
      const row = pool.splice(index, 1)[0];
      if (row.name !== name) db.prepare('UPDATE panelists SET name = ? WHERE id = ?').run(name, row.id);
      next.push({ ...row, name });
    } else {
      const token = crypto.randomBytes(18).toString('base64url');
      const info = db.prepare(`
        INSERT INTO panelists (drive_id, round, name, token, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(driveId, round, name, token, new Date().toISOString());
      next.push({ id: Number(info.lastInsertRowid), drive_id: driveId, round, name, token });
    }
  }
  for (const row of next) syncUserForPanelist(row);
  for (const row of pool) {
    db.prepare('UPDATE users SET panelist_id = NULL, active = 0 WHERE panelist_id = ?').run(row.id);
  }
  return { next, removed: pool };
}

function markedCount(panelistId) {
  const row = db.prepare(`
    SELECT COUNT(*) AS n
    FROM gd_members m
    JOIN gd_groups g ON g.id = m.group_id
    JOIN evaluations e ON e.student_id = m.student_id AND e.stage = 'GD'
    WHERE g.panelist_id = ?
  `).get(panelistId);
  return row.n;
}

export function saveProcess(driveId, steps) {
  const drive = getDrive(driveId);
  if (!drive) throw httpError(404, 'Drive not found');
  let order;
  try {
    order = parseProcess(steps);
  } catch (error) {
    throw httpError(400, error.message);
  }
  const hasResults = db.prepare(`
    SELECT 1 AS n
    FROM evaluations e
    JOIN students s ON s.id = e.student_id
    WHERE s.drive_id = ?
    LIMIT 1
  `).get(driveId);
  if (hasResults) {
    throw httpError(400, 'Students already have results. Undo those results before changing the process.');
  }
  withTx(() => {
    for (const stage of drive.process) {
      if (order.includes(stage)) continue;
      if (stage === 'GD') {
        db.prepare('DELETE FROM gd_members WHERE group_id IN (SELECT id FROM gd_groups WHERE drive_id = ?)').run(driveId);
        db.prepare('DELETE FROM gd_groups WHERE drive_id = ?').run(driveId);
      }
      db.prepare('DELETE FROM panelists WHERE drive_id = ? AND round = ?').run(driveId, stage);
    }
    db.prepare('UPDATE drives SET process = ? WHERE id = ?').run(JSON.stringify(order), driveId);
  });
  if (order.includes('GD')) {
    const names = db.prepare(`SELECT name FROM panelists WHERE drive_id = ? AND round = 'GD' ORDER BY id`).all(driveId).map((row) => row.name);
    if (names.length > 0) return assignGdModerators(driveId, names);
  }
  return driveBundle(driveId);
}

function createPanelist(driveId, round, name, teamGdId = null) {
  const token = crypto.randomBytes(18).toString('base64url');
  const info = db.prepare(`
    INSERT INTO panelists (drive_id, round, name, token, created_at, team_gd_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(driveId, round, name, token, new Date().toISOString(), teamGdId);
  const panelist = { id: Number(info.lastInsertRowid), drive_id: driveId, round, name, token, team_gd_id: teamGdId };
  syncUserForPanelist(panelist);
  return panelist;
}

function removeTeamInterviewers(gdPanelistId) {
  const linked = db.prepare(`SELECT * FROM panelists WHERE team_gd_id = ?`).all(gdPanelistId);
  for (const row of linked) {
    const marked = db.prepare(`
      SELECT 1 AS n FROM evaluations e
      JOIN interview_assignments a ON a.student_id = e.student_id
      WHERE a.panelist_id = ? AND e.stage = ? LIMIT 1
    `).get(row.id, row.round);
    if (marked) throw httpError(400, `${row.name} already has interview results. Undo those before removing this team.`);
    db.prepare('UPDATE users SET panelist_id = NULL, active = 0 WHERE panelist_id = ?').run(row.id);
    db.prepare('DELETE FROM interview_assignments WHERE panelist_id = ?').run(row.id);
    db.prepare('DELETE FROM panelists WHERE id = ?').run(row.id);
  }
}

export function addGdTeam(driveId, input) {
  const drive = getDrive(driveId);
  if (!drive) throw httpError(404, 'Drive not found');
  if (!drive.process.includes('GD')) throw httpError(400, 'Group discussion is not part of this drive');
  const moderator = cleanText(input.moderator, 80, 'Moderator', { required: true });
  if (moderator.length < 2) throw httpError(400, 'Enter the moderator’s name');
  let interviewers = [];
  if (drive.process.includes('L1')) {
    try {
      interviewers = parseNames(input.interviewers || []);
    } catch (error) {
      throw httpError(400, error.message);
    }
    if (interviewers.length < 1) throw httpError(400, 'Add at least one L1 interviewer for this team');
    if (interviewers.length > 4) throw httpError(400, 'Add up to four L1 interviewers for one team');
  }
  const existingGd = db.prepare(`SELECT name FROM panelists WHERE drive_id = ? AND round = 'GD'`).all(driveId);
  if (existingGd.some((row) => row.name.toLowerCase() === moderator.toLowerCase())) {
    throw httpError(400, 'That moderator is already on the list');
  }
  withTx(() => {
    const panelist = createPanelist(driveId, 'GD', moderator, null);
    db.prepare(`
      INSERT INTO gd_groups (drive_id, name, topic, panelist, panelist_id, created_at)
      VALUES (?, ?, '', ?, ?, ?)
    `).run(driveId, moderator, moderator, panelist.id, new Date().toISOString());
    for (const name of interviewers) {
      const clash = db.prepare(`
        SELECT id FROM panelists WHERE drive_id = ? AND round = 'L1' AND lower(name) = lower(?)
      `).get(driveId, name);
      if (clash) {
        db.prepare('UPDATE panelists SET team_gd_id = ? WHERE id = ?').run(panelist.id, clash.id);
      } else {
        createPanelist(driveId, 'L1', name, panelist.id);
      }
    }
  });
  const names = db.prepare(`SELECT name FROM panelists WHERE drive_id = ? AND round = 'GD' ORDER BY id`).all(driveId).map((row) => row.name);
  return assignGdModerators(driveId, names);
}

export function assignGdModerators(driveId, input) {
  const drive = getDrive(driveId);
  if (!drive) throw httpError(404, 'Drive not found');
  if (!drive.process.includes('GD')) throw httpError(400, 'Group discussion is not part of this drive');
  const names = namesFrom(input);
  withTx(() => {
    const { next, removed } = syncPanelists(driveId, 'GD', names);
    for (const row of removed) {
      if (markedCount(row.id) > 0) {
        throw httpError(400, `${row.name} has already marked students. Keep them on the list.`);
      }
      removeTeamInterviewers(row.id);
      db.prepare('DELETE FROM gd_groups WHERE panelist_id = ?').run(row.id);
      db.prepare('DELETE FROM panelists WHERE id = ?').run(row.id);
    }
    if (next.length === 0) return;
    const waiting = listStudents(driveId)
      .filter((student) => student.waitingAt === 'GD' && student.outcome === 'IN_PROCESS')
      .map((student) => student.id);
    const waitingSet = new Set(waiting);
    const members = db.prepare(`
      SELECT m.student_id
      FROM gd_members m
      JOIN gd_groups g ON g.id = m.group_id
      WHERE g.drive_id = ?
    `).all(driveId);
    for (const member of members) {
      if (waitingSet.has(member.student_id)) continue;
      const marked = db.prepare(`SELECT 1 AS n FROM evaluations WHERE student_id = ? AND stage = 'GD'`).get(member.student_id);
      if (!marked) db.prepare('DELETE FROM gd_members WHERE student_id = ?').run(member.student_id);
    }
    for (const studentId of waiting) {
      db.prepare('DELETE FROM gd_members WHERE student_id = ?').run(studentId);
    }
    db.prepare(`
      DELETE FROM gd_groups
      WHERE drive_id = ? AND id NOT IN (SELECT group_id FROM gd_members)
    `).run(driveId);
    const buckets = splitEvenly(waiting, next.length);
    next.forEach((panelist, index) => {
      db.prepare('UPDATE gd_groups SET name = ?, panelist = ? WHERE panelist_id = ?').run(panelist.name, panelist.name, panelist.id);
      let group = db.prepare('SELECT id FROM gd_groups WHERE drive_id = ? AND panelist_id = ?').get(driveId, panelist.id);
      if (!group) {
        const info = db.prepare(`
          INSERT INTO gd_groups (drive_id, name, topic, panelist, panelist_id, created_at)
          VALUES (?, ?, '', ?, ?, ?)
        `).run(driveId, panelist.name, panelist.name, panelist.id, new Date().toISOString());
        group = { id: Number(info.lastInsertRowid) };
      }
      const insert = db.prepare('INSERT INTO gd_members (group_id, student_id) VALUES (?, ?)');
      for (const studentId of buckets[index]) insert.run(group.id, studentId);
    });
  });
  return driveBundle(driveId);
}

export function saveRoundNames(driveId, round, input) {
  const drive = getDrive(driveId);
  if (!drive) throw httpError(404, 'Drive not found');
  if (!drive.process.includes(round)) throw httpError(400, 'That step is not in this drive');
  if (round === 'GD') throw httpError(400, 'Add group discussion moderators on that step');
  const names = namesFrom(input);
  withTx(() => {
    const { removed } = syncPanelists(driveId, round, names);
    for (const row of removed) db.prepare('DELETE FROM panelists WHERE id = ?').run(row.id);
    backfillRoundAssignments(driveId, round);
  });
  return driveBundle(driveId);
}

function deskStatsFromStudents(students, stage) {
  if (stage === 'GD') {
    let waiting = 0;
    let inProgress = 0;
    let passed = 0;
    let failed = 0;
    let hold = 0;
    let absent = 0;
    for (const student of students) {
      const result = student.evaluations.find((item) => item.stage === 'GD');
      if (result?.decision === 'CLEARED') passed += 1;
      else if (result?.decision === 'NOT_CLEARED') failed += 1;
      else if (result?.decision === 'ON_HOLD') hold += 1;
      else if (student.call === 'ABSENT') absent += 1;
      else if (student.call === 'IN') inProgress += 1;
      else waiting += 1;
    }
    return {
      assigned: students.length,
      waiting,
      inProgress,
      passed,
      failed,
      hold,
      absent,
      evaluated: passed + failed + hold,
    };
  }
  let waiting = 0;
  let inProgress = 0;
  let passed = 0;
  let failed = 0;
  let hold = 0;
  for (const student of students) {
    const result = student.evaluations.find((item) => item.stage === stage);
    if (result?.decision === 'CLEARED' || result?.decision === 'SELECTED') passed += 1;
    else if (result?.decision === 'NOT_CLEARED') failed += 1;
    else if (result?.decision === 'ON_HOLD') hold += 1;
    else if (student.call === 'IN') inProgress += 1;
    else waiting += 1;
  }
  return {
    assigned: students.length,
    waiting,
    inProgress,
    passed,
    failed,
    hold,
    absent: 0,
    evaluated: passed + failed + hold,
  };
}

export function myDesk(user) {
  if (user?.role === 'VOLUNTEER') return volunteerDesk(user);
  if (!user?.panelistId) {
    throw httpError(403, 'No interview desk is linked to this account');
  }
  const panelist = db.prepare('SELECT * FROM panelists WHERE id = ?').get(user.panelistId);
  if (!panelist) throw httpError(404, 'Desk not found');
  const desk = moderatorDesk(panelist.token);
  if (!desk) throw httpError(404, 'Desk not found');
  const stats = deskStatsFromStudents(desk.students || [], panelist.round);
  const recent = [...(desk.students || [])]
    .flatMap((student) => (student.evaluations || [])
      .filter((item) => item.stage === panelist.round)
      .map((item) => ({
        studentId: student.id,
        name: student.fullName,
        regNo: student.regNo,
        decision: item.decision,
        notes: item.notes,
        score: item.score,
        at: item.at,
      })))
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
    .slice(0, 8);
  return {
    token: panelist.token,
    round: panelist.round,
    stats,
    recent,
    drive: desk.drive,
    moderator: desk.moderator,
    students: desk.students,
  };
}

function volunteerTeamMembers(teamGdId) {
  const group = db.prepare('SELECT * FROM gd_groups WHERE panelist_id = ?').get(teamGdId);
  if (!group) return [];
  return db.prepare('SELECT student_id FROM gd_members WHERE group_id = ? ORDER BY student_id')
    .all(group.id)
    .map((row) => row.student_id);
}

export function volunteerDesk(user) {
  if (user?.role !== 'VOLUNTEER') throw httpError(403, 'Volunteer desk only');
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  if (!row?.team_gd_id) {
    throw httpError(403, 'This volunteer is not linked to a GD team yet. Ask Admin to assign a team.');
  }
  const gd = db.prepare(`SELECT * FROM panelists WHERE id = ? AND round = 'GD'`).get(row.team_gd_id);
  if (!gd) throw httpError(404, 'GD team not found');
  const drive = getDrive(gd.drive_id);
  if (!drive || !drive.active) throw httpError(404, 'Drive not found');
  const l1 = db.prepare(`
    SELECT name FROM panelists
    WHERE drive_id = ? AND round = 'L1' AND team_gd_id = ?
    ORDER BY id
  `).all(gd.drive_id, gd.id).map((item) => item.name);
  const memberIds = volunteerTeamMembers(gd.id);
  const calls = new Map(
    db.prepare(`
      SELECT student_id, status FROM volunteer_calls
      WHERE student_id IN (${memberIds.length ? memberIds.map(() => '?').join(',') : 'NULL'})
    `).all(...memberIds).map((item) => [item.student_id, item.status]),
  );
  const students = listStudents(gd.drive_id)
    .filter((student) => memberIds.includes(student.id))
    .sort((a, b) => a.id - b.id)
    .map((student, index) => {
      const gdResult = (student.evaluations || []).find((item) => item.stage === 'GD') || null;
      const l1Result = (student.evaluations || []).find((item) => item.stage === 'L1') || null;
      const l2Result = (student.evaluations || []).find((item) => item.stage === 'L2') || null;
      const managerialResult = (student.evaluations || []).find((item) => item.stage === 'MANAGERIAL') || null;
      const hrResult = (student.evaluations || []).find((item) => item.stage === 'HR') || null;
      return {
        ...student,
        serial: index + 1,
        call: calls.get(student.id) || null,
        gdResult,
        l1Result,
        l2Result,
        managerialResult,
        hrResult,
        resultSummary: [
          gdResult ? `GD: ${gdResult.decision}` : 'GD: waiting',
          l1Result ? `L1: ${l1Result.decision}` : (gdResult?.decision === 'CLEARED' ? 'L1: waiting' : 'L1: —'),
          l2Result ? `L2: ${l2Result.decision}` : (l1Result?.decision === 'CLEARED' ? 'L2: waiting' : 'L2: —'),
          managerialResult ? `Managerial: ${managerialResult.decision}` : 'Managerial: —',
        ].join(' · '),
      };
    });
  const stats = {
    assigned: students.length,
    waiting: students.filter((item) => !item.call).length,
    inProgress: students.filter((item) => item.call === 'IN').length,
    absent: students.filter((item) => item.call === 'ABSENT').length,
    informed: students.filter((item) => item.call === 'DONE').length,
    gdCleared: students.filter((item) => item.gdResult?.decision === 'CLEARED').length,
    l1Cleared: students.filter((item) => item.l1Result?.decision === 'CLEARED').length,
    l2Cleared: students.filter((item) => item.l2Result?.decision === 'CLEARED').length,
  };
  return {
    kind: 'volunteer',
    round: 'VOLUNTEER',
    stats,
    drive: {
      id: drive.id,
      collegeName: drive.collegeName,
      visitDate: drive.visitDate,
      venue: drive.venue,
      process: drive.process,
    },
    team: {
      gdId: gd.id,
      name: gd.name,
      l1Interviewers: l1,
    },
    moderator: { name: user.name, round: 'VOLUNTEER', team: gd.name },
    students,
  };
}

export function volunteerSetCall(user, studentId, status) {
  if (user?.role !== 'VOLUNTEER') throw httpError(403, 'Volunteer desk only');
  const desk = volunteerDesk(user);
  const student = desk.students.find((item) => item.id === Number(studentId));
  if (!student) throw httpError(403, 'This student is not on your GD team');
  const next = status || null;
  if (next && next !== 'IN' && next !== 'ABSENT' && next !== 'DONE') {
    throw httpError(400, 'Unknown call status');
  }
  if (next) {
    db.prepare(`
      INSERT INTO volunteer_calls (student_id, status, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(student_id) DO UPDATE SET
        status = excluded.status,
        updated_at = excluded.updated_at
    `).run(student.id, next, new Date().toISOString());
  } else {
    db.prepare('DELETE FROM volunteer_calls WHERE student_id = ?').run(student.id);
  }
  return volunteerDesk(user);
}

export function listGdTeams(driveId) {
  if (!getDrive(driveId)) throw httpError(404, 'Drive not found');
  return db.prepare(`
    SELECT p.id, p.name,
      (SELECT COUNT(*) FROM gd_members m JOIN gd_groups g ON g.id = m.group_id WHERE g.panelist_id = p.id) AS students,
      (SELECT GROUP_CONCAT(l.name, ', ') FROM panelists l WHERE l.team_gd_id = p.id AND l.round = 'L1') AS l1Names
    FROM panelists p
    WHERE p.drive_id = ? AND p.round = 'GD'
    ORDER BY p.id
  `).all(driveId).map((row) => ({
    id: row.id,
    name: row.name,
    students: row.students,
    l1Names: row.l1Names || '',
  }));
}

function stagesBefore(process, round) {
  const order = Array.isArray(process) ? process : [];
  const index = order.indexOf(round);
  if (index <= 0) return [];
  return order.slice(0, index);
}

function deskVisibleStages(process, round) {
  const prior = stagesBefore(process, round);
  return prior.includes(round) ? prior : [...prior, round];
}

export function moderatorDesk(token) {
  const panelist = db.prepare('SELECT * FROM panelists WHERE token = ?').get(token);
  if (!panelist) return null;
  const drive = getDrive(panelist.drive_id);
  if (!drive || !drive.active) return null;
  if (panelist.round !== 'GD') {
    const sharedPool = SHARED_POOL_ROUNDS.has(panelist.round);
    const assigned = sharedPool
      ? []
      : db.prepare(`
          SELECT student_id FROM interview_assignments
          WHERE panelist_id = ? AND stage = ?
          ORDER BY student_id
        `).all(panelist.id, panelist.round).map((row) => row.student_id);
    const process = drive.process || [];
    const priorStages = stagesBefore(process, panelist.round);
    const visible = new Set(deskVisibleStages(process, panelist.round));
    const allStudents = listStudents(panelist.drive_id);
    const poolStudents = sharedPool
      ? allStudents.filter((student) => {
        const mine = (student.evaluations || []).some(
          (item) => item.stage === panelist.round && item.panelist === panelist.name,
        );
        const inRound = student.waitingAt === panelist.round
          && (student.outcome === 'IN_PROCESS' || student.outcome === 'ON_HOLD');
        return mine || inRound;
      })
      : allStudents.filter((student) => assigned.includes(student.id));
    const ids = poolStudents.map((student) => student.id);
    const calls = new Map(
      db.prepare(`
        SELECT c.student_id, c.status, c.started_at, c.panelist_id, c.stage, p.name AS panelist_name
        FROM gd_calls c
        LEFT JOIN panelists p ON p.id = c.panelist_id
        WHERE c.student_id IN (${ids.length ? ids.map(() => '?').join(',') : 'NULL'})
      `).all(...ids)
        .map((row) => [row.student_id, row]),
    );
    const students = poolStudents
      .sort((a, b) => a.id - b.id)
      .map((student, index) => {
        const call = calls.get(student.id);
        const evaluations = (student.evaluations || []).filter((item) => visible.has(item.stage));
        const claimedByMe = Boolean(call?.status === 'IN' && call.panelist_id === panelist.id);
        const claimedByOther = Boolean(
          call?.status === 'IN'
          && call.panelist_id
          && call.panelist_id !== panelist.id
          && (!call.stage || call.stage === panelist.round),
        );
        return {
          ...student,
          evaluations,
          priorReviews: evaluations.filter((item) => priorStages.includes(item.stage)),
          serial: index + 1,
          call: call?.status || null,
          interviewStartedAt: claimedByMe || !sharedPool ? (call?.started_at || null) : null,
          claimedByMe,
          claimedBy: claimedByOther ? (call.panelist_name || 'another interviewer') : null,
          sharedPool,
        };
      });
    const teamGd = panelist.team_gd_id
      ? db.prepare('SELECT name FROM panelists WHERE id = ?').get(panelist.team_gd_id)
      : null;
    return {
      drive: {
        collegeName: drive.collegeName,
        visitDate: drive.visitDate,
        venue: drive.venue,
        process,
      },
      moderator: {
        name: panelist.name,
        round: panelist.round,
        team: teamGd?.name || null,
      },
      priorStages,
      sharedPool,
      students,
    };
  }
  const group = db.prepare('SELECT * FROM gd_groups WHERE panelist_id = ?').get(panelist.id);
  const memberIds = group
    ? db.prepare('SELECT student_id FROM gd_members WHERE group_id = ? ORDER BY student_id').all(group.id).map((row) => row.student_id)
    : [];
  const students = listStudents(panelist.drive_id)
    .filter((student) => memberIds.includes(student.id))
    .sort((a, b) => a.id - b.id);
  const calls = new Map(
    db.prepare(`SELECT student_id, status FROM gd_calls WHERE student_id IN (${memberIds.length ? memberIds.map(() => '?').join(',') : 'NULL'})`).all(...memberIds)
      .map((row) => [row.student_id, row.status]),
  );
  students.forEach((student, index) => {
    student.serial = index + 1;
    student.call = calls.get(student.id) || null;
  });
  return {
    drive: {
      collegeName: drive.collegeName,
      visitDate: drive.visitDate,
      venue: drive.venue,
    },
    moderator: { name: panelist.name, round: 'GD' },
    students,
  };
}

export function moderatorDecision(token, studentId, input) {
  const panelist = db.prepare('SELECT * FROM panelists WHERE token = ?').get(token);
  if (!panelist) throw httpError(404, 'This moderator link is not active');
  const desk = moderatorDesk(token);
  if (!desk.students.some((student) => student.id === Number(studentId))) {
    throw httpError(403, 'This student is not on your desk');
  }
  const stage = panelist.round;
  let interviewStartedAt = null;
  let durationSeconds = null;
  if (stage !== 'GD') {
    const student = desk.students.find((item) => item.id === Number(studentId));
    if (student.waitingAt !== stage || (student.outcome !== 'IN_PROCESS' && student.outcome !== 'ON_HOLD')) {
      throw httpError(400, 'This student is not waiting for this step');
    }
    if (SHARED_POOL_ROUNDS.has(stage)) {
      if (student.claimedBy) {
        throw httpError(409, `This candidate is already picked by ${student.claimedBy}. Choose someone else.`);
      }
      if (!student.claimedByMe && student.call !== 'IN') {
        throw httpError(400, 'Call this candidate in before marking a result');
      }
    }
    if (TIMER_ROUNDS.has(stage)) {
      const call = claimCall(Number(studentId));
      const prior = (student.evaluations || []).find((item) => item.stage === stage);
      const holdReuse = prior?.decision === 'ON_HOLD' && prior.durationSeconds != null;
      if (!call?.started_at && !holdReuse) {
        throw httpError(400, 'Start the interview before marking a result');
      }
      if (call?.started_at) {
        interviewStartedAt = call.started_at;
        durationSeconds = Math.max(1, Math.round((Date.now() - new Date(call.started_at).getTime()) / 1000));
      } else {
        interviewStartedAt = prior.interviewStartedAt || null;
        durationSeconds = prior.durationSeconds;
      }
    }
  }
  saveDecision(Number(studentId), {
    stage,
    decision: input.decision,
    score: input.score,
    marks: input.marks,
    notes: input.notes,
    panelist: desk.moderator.name,
    groupName: desk.moderator.team || desk.moderator.name,
    interviewStartedAt,
    durationSeconds,
  });
  if (SHARED_POOL_ROUNDS.has(stage) || panelist.round !== 'GD') {
    db.prepare(`
      INSERT INTO interview_assignments (student_id, panelist_id, stage)
      VALUES (?, ?, ?)
      ON CONFLICT(student_id, stage) DO UPDATE SET panelist_id = excluded.panelist_id
    `).run(Number(studentId), panelist.id, stage);
  }
  db.prepare(`DELETE FROM gd_calls WHERE student_id = ?`).run(Number(studentId));
  return moderatorDesk(token);
}

export function setStudentCall(token, studentId, status, options = {}) {
  const panelist = db.prepare('SELECT * FROM panelists WHERE token = ?').get(token);
  if (!panelist) throw httpError(404, 'This moderator link is not active');
  const desk = moderatorDesk(token);
  const student = desk.students.find((item) => item.id === Number(studentId));
  if (!student) throw httpError(403, 'This student is not on your desk');
  const stage = panelist.round;
  if (student.evaluations.some((item) => item.stage === stage)) {
    throw httpError(400, 'This student already has a result for this step');
  }
  if (stage !== 'GD' && (student.waitingAt !== stage || (student.outcome !== 'IN_PROCESS' && student.outcome !== 'ON_HOLD'))) {
    throw httpError(400, 'This student is not waiting for this step');
  }
  const existing = claimCall(student.id);
  const ownedByOther = Boolean(
    existing?.status === 'IN'
    && existing.panelist_id
    && existing.panelist_id !== panelist.id
    && (!existing.stage || existing.stage === stage),
  );
  const startTimer = Boolean(options.start);
  if (startTimer) {
    if (!TIMER_ROUNDS.has(stage)) throw httpError(400, 'The interview timer is not used on this desk');
    if (ownedByOther) {
      throw httpError(409, `This candidate is already picked by ${existing.panelist_name || 'another interviewer'}. Choose someone else.`);
    }
    if (student.call !== 'IN' && !student.claimedByMe) {
      throw httpError(400, 'Call the candidate in before starting the interview');
    }
    db.prepare(`
      INSERT INTO gd_calls (student_id, status, started_at, panelist_id, stage)
      VALUES (?, 'IN', ?, ?, ?)
      ON CONFLICT(student_id) DO UPDATE SET
        status = 'IN',
        started_at = excluded.started_at,
        panelist_id = excluded.panelist_id,
        stage = excluded.stage
    `).run(student.id, new Date().toISOString(), panelist.id, stage);
    return moderatorDesk(token);
  }
  const next = status || null;
  if (next && next !== 'IN' && next !== 'ABSENT') throw httpError(400, 'Unknown call status');
  if (stage !== 'GD' && next === 'ABSENT') throw httpError(400, 'Use waiting or in interview for this desk');
  if (next === 'IN') {
    if (ownedByOther) {
      throw httpError(409, `This candidate is already picked by ${existing.panelist_name || 'another interviewer'}. Choose someone else.`);
    }
    db.prepare(`
      INSERT INTO gd_calls (student_id, status, started_at, panelist_id, stage)
      VALUES (?, 'IN', NULL, ?, ?)
      ON CONFLICT(student_id) DO UPDATE SET
        status = 'IN',
        started_at = NULL,
        panelist_id = excluded.panelist_id,
        stage = excluded.stage
    `).run(student.id, panelist.id, stage);
  } else if (next) {
    db.prepare(`
      INSERT INTO gd_calls (student_id, status, started_at, panelist_id, stage)
      VALUES (?, ?, NULL, ?, ?)
      ON CONFLICT(student_id) DO UPDATE SET
        status = excluded.status,
        started_at = NULL,
        panelist_id = excluded.panelist_id,
        stage = excluded.stage
    `).run(student.id, next, panelist.id, stage);
  } else {
    if (ownedByOther) {
      throw httpError(409, `This candidate is already picked by ${existing.panelist_name || 'another interviewer'}.`);
    }
    db.prepare('DELETE FROM gd_calls WHERE student_id = ?').run(student.id);
  }
  return moderatorDesk(token);
}

export function moderatorUndo(token, studentId) {
  const panelist = db.prepare('SELECT * FROM panelists WHERE token = ?').get(token);
  if (!panelist) throw httpError(404, 'This moderator link is not active');
  const desk = moderatorDesk(token);
  const student = desk.students.find((item) => item.id === Number(studentId));
  if (!student) throw httpError(403, 'This student is not on your desk');
  const latest = [...(getDrive(student.driveId)?.process || [])].reverse().find((stage) => student.evaluations.some((item) => item.stage === stage));
  if (latest !== panelist.round) throw httpError(400, 'This student has already moved past your step');
  undoLatest(Number(studentId));
  return moderatorDesk(token);
}

export function createGroup(driveId, input) {
  if (!getDrive(driveId)) throw httpError(404, 'Drive not found');
  const name = cleanText(input.name, 40, 'group name', { required: true });
  const topic = cleanText(input.topic, 200, 'Topic');
  const panelist = cleanText(input.panelist, 80, 'Panelist');
  const info = db.prepare(`
    INSERT INTO gd_groups (drive_id, name, topic, panelist, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(driveId, name, topic, panelist, new Date().toISOString());
  return listGroups(driveId).find((group) => group.id === Number(info.lastInsertRowid));
}

export function deleteGroup(groupId) {
  const group = db.prepare('SELECT id FROM gd_groups WHERE id = ?').get(groupId);
  if (!group) throw httpError(404, 'Group not found');
  db.prepare('DELETE FROM gd_groups WHERE id = ?').run(groupId);
}

export function addMembers(groupId, studentIds) {
  const group = db.prepare('SELECT * FROM gd_groups WHERE id = ?').get(groupId);
  if (!group) throw httpError(404, 'Group not found');
  const ids = [...new Set((studentIds || []).map(Number))].filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) throw httpError(400, 'Choose at least one student');
  withTx(() => {
    for (const studentId of ids) {
      const student = getStudent(studentId);
      if (!student || student.driveId !== group.drive_id) {
        throw httpError(400, 'That student is not on this drive');
      }
      if (student.waitingAt !== 'GD' || student.outcome === 'REJECTED' || student.outcome === 'SELECTED') {
        throw httpError(400, `${student.fullName} is no longer waiting for group discussion`);
      }
      db.prepare('DELETE FROM gd_members WHERE student_id = ?').run(studentId);
      db.prepare('INSERT INTO gd_members (group_id, student_id) VALUES (?, ?)').run(groupId, studentId);
    }
  });
}

export function removeMember(groupId, studentId) {
  db.prepare('DELETE FROM gd_members WHERE group_id = ? AND student_id = ?').run(groupId, studentId);
}

export function passwordChanged() {
  return setting('password_changed') === '1';
}

export function listRoles() {
  return ROLE_CATALOG.map((role) => ({
    id: role.id,
    label: role.label,
    short: role.short,
    summary: role.summary,
    round: role.round,
    permissions: {
      canSeeAllDrives: role.canSeeAllDrives,
      canManageSetup: role.canManageSetup,
      canManageUsers: role.canManageUsers,
      canExport: role.canExport,
      canDecide: role.canDecide,
      seesAllCandidates: role.seesAllCandidates,
      seesPriorReviews: role.seesPriorReviews,
    },
  }));
}

export function listUsers(driveId = null) {
  const rows = driveId == null
    ? db.prepare('SELECT * FROM users ORDER BY role, name, id').all()
    : db.prepare(`
        SELECT * FROM users
        WHERE drive_id IS NULL OR drive_id = ?
        ORDER BY role, name, id
      `).all(driveId);
  return rows.map((row) => {
    const user = userFrom(row);
    if (user.role !== 'ADMIN') {
      user.sharedPassword = row.password_plain || DESK_DEFAULT_PASSWORD;
      user.initialPassword = user.sharedPassword;
    }
    return user;
  });
}

export function resetUserPassword(id, next = DESK_DEFAULT_PASSWORD) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!row) throw httpError(404, 'User not found');
  const value = String(next || DESK_DEFAULT_PASSWORD).trim();
  if (value.length < 6) throw httpError(400, 'Use at least 6 characters');
  if (value.length > 100) throw httpError(400, 'That password is too long');
  db.prepare('UPDATE users SET password_hash = ?, password_plain = ? WHERE id = ?')
    .run(hashPassword(value), value, id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  return { ...getUser(id), temporaryPassword: value, sharedPassword: value };
}

export function getUser(id) {
  return userFrom(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
}

export function createUser(input = {}) {
  const role = assertRole(String(input.role || '').toUpperCase());
  const name = cleanText(input.name, 80, 'Name');
  let login = String(input.login || '').trim().toLowerCase();
  if (login && (login.length < 2 || login.length > 40)) throw httpError(400, 'Login should be 2 to 40 characters');
  // Volunteers and desk helpers must always have a login they can type on the sign-in screen.
  if (!login) login = uniqueLogin(name);
  const taken = db.prepare('SELECT id FROM users WHERE lower(login) = ?').get(login);
  if (taken) throw httpError(400, 'That login is already used');
  let driveId = input.driveId == null || input.driveId === '' ? null : Number(input.driveId);
  if (role.id === 'ADMIN') driveId = null;
  else if (!driveId) throw httpError(400, 'Pick a drive for this role');
  else if (!getDrive(driveId)) throw httpError(404, 'Drive not found');

  let passwordHash = null;
  let passwordPlain = null;
  const password = String(input.password || '').trim();
  if (password) {
    if (password.length < 6) throw httpError(400, 'Use at least 6 characters for the password');
    if (password.length > 100) throw httpError(400, 'That password is too long');
    passwordHash = hashPassword(password);
    passwordPlain = role.id === 'ADMIN' ? null : password;
  } else if (role.id === 'ADMIN' || role.id === 'VOLUNTEER' || role.id === 'HR') {
    throw httpError(400, 'Set a password for this role');
  } else {
    passwordHash = hashPassword(DESK_DEFAULT_PASSWORD);
    passwordPlain = DESK_DEFAULT_PASSWORD;
  }

  let teamGdId = null;
  if (role.id === 'VOLUNTEER') {
    teamGdId = input.teamGdId == null || input.teamGdId === '' ? null : Number(input.teamGdId);
    if (!teamGdId) throw httpError(400, 'Pick the GD team this volunteer supports');
    const team = db.prepare(`SELECT id FROM panelists WHERE id = ? AND drive_id = ? AND round = 'GD'`).get(teamGdId, driveId);
    if (!team) throw httpError(400, 'That GD team is not on this drive');
    const takenTeam = db.prepare(`
      SELECT id, name FROM users
      WHERE role = 'VOLUNTEER' AND team_gd_id = ? AND active = 1
      LIMIT 1
    `).get(teamGdId);
    if (takenTeam) throw httpError(400, `${takenTeam.name} is already the volunteer for that GD team`);
  }

  const info = db.prepare(`
    INSERT INTO users (name, login, password_hash, password_plain, role, drive_id, panelist_id, team_gd_id, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 1, ?)
  `).run(name, login, passwordHash, passwordPlain, role.id, driveId, teamGdId, new Date().toISOString());
  const created = getUser(Number(info.lastInsertRowid));
  if (passwordPlain) {
    created.sharedPassword = passwordPlain;
    created.initialPassword = passwordPlain;
  }
  return created;
}

export function updateUser(id, input = {}) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!row) throw httpError(404, 'User not found');
  const role = input.role ? assertRole(String(input.role).toUpperCase()) : ROLE_BY_ID[row.role];
  const name = input.name != null ? cleanText(input.name, 80, 'Name') : row.name;
  let login = row.login;
  if (input.login != null) {
    login = String(input.login || '').trim().toLowerCase() || null;
    if (login && (login.length < 2 || login.length > 40)) throw httpError(400, 'Login should be 2 to 40 characters');
    if (login) {
      const taken = db.prepare('SELECT id FROM users WHERE lower(login) = ? AND id != ?').get(login, id);
      if (taken) throw httpError(400, 'That login is already used');
    }
  }
  let driveId = row.drive_id;
  if (role.id === 'ADMIN') driveId = null;
  else if (input.driveId != null && input.driveId !== '') {
    driveId = Number(input.driveId);
    if (!getDrive(driveId)) throw httpError(404, 'Drive not found');
  }
  let passwordHash = row.password_hash;
  let passwordPlain = row.password_plain;
  if (input.password) {
    const password = String(input.password).trim();
    if (password.length < 6) throw httpError(400, 'Use at least 6 characters for the password');
    if (password.length > 100) throw httpError(400, 'That password is too long');
    passwordHash = hashPassword(password);
    passwordPlain = role.id === 'ADMIN' ? null : password;
  }
  let teamGdId = row.team_gd_id;
  if (role.id === 'VOLUNTEER' && input.teamGdId != null) {
    teamGdId = input.teamGdId === '' ? null : Number(input.teamGdId);
    if (!teamGdId) throw httpError(400, 'Pick the GD team this volunteer supports');
    const team = db.prepare(`SELECT id FROM panelists WHERE id = ? AND drive_id = ? AND round = 'GD'`).get(teamGdId, driveId);
    if (!team) throw httpError(400, 'That GD team is not on this drive');
    const takenTeam = db.prepare(`
      SELECT id, name FROM users
      WHERE role = 'VOLUNTEER' AND team_gd_id = ? AND active = 1 AND id != ?
      LIMIT 1
    `).get(teamGdId, id);
    if (takenTeam) throw httpError(400, `${takenTeam.name} is already the volunteer for that GD team`);
  } else if (role.id !== 'VOLUNTEER') {
    teamGdId = null;
  }
  const active = input.active == null ? row.active : (input.active ? 1 : 0);
  db.prepare(`
    UPDATE users
    SET name = ?, login = ?, password_hash = ?, password_plain = ?, role = ?, drive_id = ?, team_gd_id = ?, active = ?
    WHERE id = ?
  `).run(name, login, passwordHash, passwordPlain, role.id, driveId, teamGdId, active, id);
  return getUser(id);
}

export function deleteUser(id) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!row) throw httpError(404, 'User not found');
  if (row.role === 'ADMIN') {
    const admins = db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'ADMIN' AND active = 1`).get().n;
    if (admins <= 1) throw httpError(400, 'Keep at least one admin');
  }
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return { ok: true };
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)')
    .run(token, userId, new Date().toISOString());
  return token;
}

export function login(password, loginName = '') {
  const name = String(loginName || '').trim().toLowerCase();
  if (name) {
    const row = db.prepare(`
      SELECT * FROM users
      WHERE active = 1 AND lower(login) = ?
      LIMIT 1
    `).get(name);
    if (!row?.password_hash || !verifyPassword(password, row.password_hash)) return null;
    if (row.drive_id) {
      const drive = getDrive(row.drive_id);
      if (!drive?.active) return null;
    }
    return { token: createSession(row.id), user: userFrom(row) };
  }
  if (!verifyPassword(password, setting('password_hash'))) return null;
  const adminId = ensureAdminUser();
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(setting('password_hash'), adminId);
  return { token: createSession(adminId), user: getUser(adminId) };
}

export function sessionValid(token) {
  if (!token) return false;
  return Boolean(db.prepare('SELECT token FROM sessions WHERE token = ?').get(token));
}

export function sessionUser(token) {
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.*
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND u.active = 1
  `).get(token);
  if (row) return userFrom(row);
  const legacy = db.prepare('SELECT token, user_id FROM sessions WHERE token = ?').get(token);
  if (!legacy) return null;
  if (legacy.user_id) return null;
  const adminId = ensureAdminUser();
  db.prepare('UPDATE sessions SET user_id = ? WHERE token = ?').run(adminId, token);
  return getUser(adminId);
}

export function logout(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function changePassword(current, next) {
  if (!verifyPassword(current, setting('password_hash'))) {
    throw httpError(400, 'Current password is wrong');
  }
  const value = String(next || '');
  if (value.length < 6) throw httpError(400, 'Use at least 6 characters');
  if (value.length > 100) throw httpError(400, 'That password is too long');
  putSetting('password_hash', hashPassword(value));
  putSetting('password_changed', '1');
  const adminId = ensureAdminUser();
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(setting('password_hash'), adminId);
  db.prepare('DELETE FROM sessions').run();
}

export function findByRegAndPhone(regNo, phone) {
  const key = phoneKey(phone);
  const row = db.prepare('SELECT * FROM students WHERE reg_no = ?').get(String(regNo || '').trim().toUpperCase());
  if (!row || row.phone_key !== key) return null;
  const student = getStudent(row.id);
  const drive = getDrive(student.driveId);
  return { student, drive };
}

export function getSlackWebhookUrl() {
  return String(setting('slack_webhook_url') || process.env.SLACK_WEBHOOK_URL || '').trim();
}

export function isBackupScheduleOn() {
  if (process.env.BACKUP_ENABLED === '0') return false;
  const flag = setting('backup_enabled');
  if (flag === '0') return false;
  if (flag === '1') return true;
  if (process.env.BACKUP_ENABLED === '1') return true;
  return false;
}

export function getBackupSettings() {
  const webhook = getSlackWebhookUrl();
  return {
    enabled: isBackupScheduleOn(),
    intervalMinutes: Number(process.env.BACKUP_INTERVAL_MINUTES || 20) || 20,
    backupDir: process.env.BACKUP_DIR || path.join('data', 'backups'),
    hasWebhook: Boolean(webhook),
    webhookHint: webhook ? `…${webhook.slice(-12)}` : '',
  };
}

export function saveBackupSettings(input = {}) {
  if (Object.prototype.hasOwnProperty.call(input, 'enabled')) {
    putSetting('backup_enabled', input.enabled ? '1' : '0');
  }
  if (Object.prototype.hasOwnProperty.call(input, 'slackWebhookUrl')) {
    const value = String(input.slackWebhookUrl || '').trim();
    if (value && !/^https:\/\/hooks\.slack\.com\//i.test(value)) {
      throw httpError(400, 'Slack webhook must start with https://hooks.slack.com/');
    }
    putSetting('slack_webhook_url', value);
  }
  return getBackupSettings();
}

// Stop automatic backups until admin turns them back on in Settings.
if (setting('backup_enabled') == null) {
  putSetting('backup_enabled', '0');
}

export function createDatabaseBackup(destPath) {
  const abs = path.resolve(destPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  if (fs.existsSync(abs)) fs.unlinkSync(abs);
  db.exec('PRAGMA wal_checkpoint(FULL)');
  db.exec(`VACUUM INTO '${abs.replace(/'/g, "''")}'`);
  return abs;
}

export function safetyDigests() {
  const rows = db.prepare('SELECT * FROM drives WHERE active != 0 ORDER BY visit_date DESC, id DESC').all();
  return rows.map((row) => {
    const drive = driveFrom(row);
    const students = listStudents(drive.id);
    const reports = driveReports(drive.id);
    const byRound = (drive.process || []).map((stage) => {
      const cleared = students.filter((student) => student.evaluations.some((item) => (
        item.stage === stage && (item.decision === 'CLEARED' || item.decision === 'SELECTED')
      ))).length;
      return { stage, cleared };
    });
    const selected = students
      .filter((student) => student.outcome === 'SELECTED')
      .map((student) => ({
        fullName: student.fullName,
        regNo: student.regNo,
        branch: student.branch || '',
        phone: student.phone || '',
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    return {
      collegeName: drive.collegeName,
      visitDate: drive.visitDate,
      overview: reports.overview,
      byRound,
      selected,
    };
  });
}

export function safetyCsv(digests = safetyDigests()) {
  const header = ['College', 'Visit date', 'Registration', 'Name', 'Phone', 'Branch', 'Outcome', 'Round clears'];
  const lines = [header.join(',')];
  const cell = (value) => {
    const text = String(value ?? '');
    if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
    return text;
  };
  for (const digest of digests) {
    for (const person of digest.selected) {
      lines.push([
        digest.collegeName,
        digest.visitDate,
        person.regNo,
        person.fullName,
        person.phone,
        person.branch,
        'SELECTED',
        digest.byRound.map((row) => `${row.stage}:${row.cleared}`).join(' '),
      ].map(cell).join(','));
    }
    if (!digest.selected.length) {
      lines.push([
        digest.collegeName,
        digest.visitDate,
        '',
        '(none selected yet)',
        '',
        '',
        '',
        digest.byRound.map((row) => `${row.stage}:${row.cleared}`).join(' '),
      ].map(cell).join(','));
    }
  }
  return `${lines.join('\n')}\n`;
}
