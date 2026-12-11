import os from 'node:os';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { ROUND_LABEL, publicMessage } from './progress.js';
import { readStudentSheet, templateWorkbook } from './sheet.js';
import * as store from './db.js';
import { runSafetyNet, startBackupScheduler } from './backup.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const app = express();
const port = Number(process.env.PORT || 4000);

app.use(express.json({ limit: '1mb' }));

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  const match = raw.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : '';
}

function setSession(res, token) {
  res.setHeader('Set-Cookie', `campus=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 14}`);
}

function clearSession(res) {
  res.setHeader('Set-Cookie', 'campus=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}

function wrap(fn) {
  return (req, res, next) => {
    try {
      fn(req, res, next);
    } catch (error) {
      next(error);
    }
  };
}

const publicPaths = new Set(['/login', '/login-hint', '/network']);

app.use('/api', (req, res, next) => {
  const pathOnly = req.path.startsWith('/api/') ? req.path.slice(4) : req.path;
  if (publicPaths.has(pathOnly) || pathOnly.startsWith('/public/')) return next();
  if (!store.sessionValid(readCookie(req, 'campus'))) {
    return res.status(401).json({ error: 'Sign in required' });
  }
  next();
});

app.get('/api/login-hint', (req, res) => {
  res.json({ defaultVisible: !store.passwordChanged() });
});

app.post('/api/login', wrap((req, res) => {
  const result = store.login(req.body?.password || '', req.body?.login || '');
  if (!result) return res.status(401).json({ error: 'Wrong password' });
  setSession(res, result.token);
  res.json({ ok: true, user: result.user });
}));

app.post('/api/logout', wrap((req, res) => {
  store.logout(readCookie(req, 'campus'));
  clearSession(res);
  res.json({ ok: true });
}));

function currentUser(req) {
  return store.sessionUser(readCookie(req, 'campus'));
}

function requireAdmin(req, res) {
  const user = currentUser(req);
  if (!user) {
    res.status(401).json({ error: 'Sign in required' });
    return null;
  }
  if (user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Only admin can manage users and roles' });
    return null;
  }
  return user;
}

app.get('/api/me', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });
  res.json({ ok: true, passwordChanged: store.passwordChanged(), user });
});

app.get('/api/me/desk', wrap((req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });
  res.json(store.myDesk(user));
}));

app.post('/api/me/desk/students/:studentId/call', wrap((req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });
  if (user.role !== 'VOLUNTEER') return res.status(403).json({ error: 'Only volunteers use this call desk' });
  res.json(store.volunteerSetCall(user, Number(req.params.studentId), req.body?.status || ''));
}));

app.get('/api/drives/:id/gd-teams', wrap((req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json({ teams: store.listGdTeams(Number(req.params.id)) });
}));

app.get('/api/roles', wrap((req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json({ roles: store.listRoles() });
}));

app.get('/api/users', wrap((req, res) => {
  if (!requireAdmin(req, res)) return;
  const driveId = req.query.driveId ? Number(req.query.driveId) : null;
  res.json({ users: store.listUsers(driveId) });
}));

app.post('/api/users', wrap((req, res) => {
  if (!requireAdmin(req, res)) return;
  res.status(201).json({ user: store.createUser(req.body || {}) });
}));

app.patch('/api/users/:id', wrap((req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json({ user: store.updateUser(Number(req.params.id), req.body || {}) });
}));

app.delete('/api/users/:id', wrap((req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  if (admin.id === Number(req.params.id)) return res.status(400).json({ error: 'You cannot delete your own account' });
  res.json(store.deleteUser(Number(req.params.id)));
}));

app.post('/api/users/:id/reset-password', wrap((req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json(store.resetUserPassword(Number(req.params.id), req.body?.password));
}));

app.post('/api/password', wrap((req, res) => {
  store.changePassword(req.body?.current, req.body?.next);
  clearSession(res);
  res.json({ ok: true });
}));

app.get('/api/network', (req, res) => {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) addresses.push(entry.address);
    }
  }
  res.json({ addresses });
});

app.get('/api/drives', wrap((req, res) => {
  res.json({ drives: store.listDrives() });
}));

app.post('/api/drives', wrap((req, res) => {
  res.status(201).json({ drive: store.createDrive(req.body || {}) });
}));

app.get('/api/drives/:id', wrap((req, res) => {
  const bundle = store.driveBundle(Number(req.params.id));
  if (!bundle) return res.status(404).json({ error: 'Drive not found' });
  res.json(bundle);
}));

app.get('/api/drives/:id/reports', wrap((req, res) => {
  const report = store.driveReports(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Drive not found' });
  res.json(report);
}));

app.patch('/api/drives/:id', wrap((req, res) => {
  res.json(store.updateDrive(Number(req.params.id), req.body || {}));
}));

app.post('/api/drives/:id/students', wrap((req, res) => {
  const student = store.registerStudent(Number(req.params.id), req.body || {}, { includeNote: true });
  res.status(201).json({ student });
}));

app.get('/api/student-template.xlsx', (req, res) => {
  const buffer = templateWorkbook();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="students-template.xlsx"');
  res.send(Buffer.from(buffer));
});

app.post('/api/drives/:id/students/import', (req, res, next) => {
  upload.single('file')(req, res, (error) => {
    if (error) return res.status(400).json({ error: 'Use an Excel or CSV file under 5 MB' });
    next();
  });
}, wrap((req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose an Excel file' });
  const name = String(req.file.originalname || '').toLowerCase();
  if (!name.endsWith('.xlsx') && !name.endsWith('.xls') && !name.endsWith('.csv')) {
    return res.status(400).json({ error: 'Upload an .xlsx, .xls, or .csv file' });
  }
  const parsed = readStudentSheet(req.file.buffer);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  res.json(store.importStudents(Number(req.params.id), parsed.students));
}));

app.get('/api/drives/:id/export.csv', wrap((req, res) => {
  const bundle = store.driveBundle(Number(req.params.id));
  if (!bundle) return res.status(404).json({ error: 'Drive not found' });
  const header = [
    'Registration', 'Name', 'Phone', 'Email', 'Branch', 'Year', 'Role', 'Outcome', 'Round',
    ...bundle.drive.process.map((stage) => ROUND_LABEL[stage] || stage),
  ];
  const lines = [header.join(',')];
  for (const student of bundle.students) {
    const byStage = Object.fromEntries(student.evaluations.map((item) => [item.stage, item]));
    const cell = (stage) => {
      const item = byStage[stage];
      if (!item) return '';
      const score = item.score ? ` ${item.score}/10` : '';
      return `${item.decision}${score}`;
    };
    const round = student.outcome === 'SELECTED'
      ? 'Selected'
      : `${student.outcome} ${ROUND_LABEL[student.waitingAt] || ''}`.trim();
    lines.push([
      student.regNo,
      student.fullName,
      student.phone,
      student.email,
      student.branch,
      student.year,
      student.roleApplied,
      student.outcome,
      round,
      ...bundle.drive.process.map((stage) => cell(stage)),
    ].map(csvCell).join(','));
  }
  const filename = `${bundle.drive.collegeName.replace(/[^\w]+/g, '-') || 'drive'}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(lines.join('\n'));
}));

app.get('/api/students/:id', wrap((req, res) => {
  const detail = store.studentDetail(Number(req.params.id));
  if (!detail) return res.status(404).json({ error: 'Candidate not found' });
  res.json(detail);
}));

app.patch('/api/students/:id', wrap((req, res) => {
  res.json({ student: store.updateStudent(Number(req.params.id), req.body || {}) });
}));

app.delete('/api/students/:id', wrap((req, res) => {
  store.deleteStudent(Number(req.params.id));
  res.json({ ok: true });
}));

app.post('/api/students/:id/decision', wrap((req, res) => {
  res.json({ student: store.saveDecision(Number(req.params.id), req.body || {}) });
}));

app.post('/api/students/:id/undo', wrap((req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json({ student: store.undoLatest(Number(req.params.id)) });
}));

app.post('/api/drives/:id/process', wrap((req, res) => {
  res.json(store.saveProcess(Number(req.params.id), req.body?.steps || []));
}));

app.post('/api/drives/:id/gd-moderators', wrap((req, res) => {
  res.json(store.assignGdModerators(Number(req.params.id), req.body?.names ?? ''));
}));

app.post('/api/drives/:id/gd-teams', wrap((req, res) => {
  res.json(store.addGdTeam(Number(req.params.id), req.body || {}));
}));

app.post('/api/drives/:id/panel/:round', wrap((req, res) => {
  res.json(store.saveRoundNames(Number(req.params.id), String(req.params.round || '').toUpperCase(), req.body?.names ?? ''));
}));

app.post('/api/drives/:id/groups', wrap((req, res) => {
  res.status(201).json({ group: store.createGroup(Number(req.params.id), req.body || {}) });
}));

app.delete('/api/groups/:id', wrap((req, res) => {
  store.deleteGroup(Number(req.params.id));
  res.json({ ok: true });
}));

app.post('/api/groups/:id/members', wrap((req, res) => {
  store.addMembers(Number(req.params.id), req.body?.studentIds || []);
  res.json({ ok: true });
}));

app.delete('/api/groups/:id/members/:studentId', wrap((req, res) => {
  store.removeMember(Number(req.params.id), Number(req.params.studentId));
  res.json({ ok: true });
}));

app.get('/api/public/drives/:id', wrap((req, res) => {
  const drive = store.getDrive(Number(req.params.id));
  if (!drive) return res.status(404).json({ error: 'This registration link is not active' });
  res.json({
    drive: {
      id: drive.id,
      collegeName: drive.collegeName,
      visitDate: drive.visitDate,
      venue: drive.venue,
      roles: drive.roles,
    },
  });
}));

app.post('/api/public/drives/:id/register', wrap((req, res) => {
  const student = store.registerStudent(Number(req.params.id), req.body || {}, { includeNote: false });
  res.status(201).json({
    regNo: student.regNo,
    fullName: student.fullName,
  });
}));

app.get('/api/public/moderators/:token', wrap((req, res) => {
  const desk = store.moderatorDesk(req.params.token);
  if (!desk) return res.status(404).json({ error: 'This moderator link is not active' });
  res.json(desk);
}));

app.post('/api/public/moderators/:token/students/:studentId/call', wrap((req, res) => {
  res.json(store.setStudentCall(req.params.token, Number(req.params.studentId), req.body?.status || '', {
    start: Boolean(req.body?.start),
  }));
}));

app.post('/api/public/moderators/:token/students/:studentId/decision', wrap((req, res) => {
  res.json(store.moderatorDecision(req.params.token, Number(req.params.studentId), req.body || {}));
}));

app.post('/api/public/moderators/:token/students/:studentId/undo', wrap((_req, res) => {
  res.status(403).json({ error: 'Only Admin can undo a result' });
}));

app.post('/api/public/status', wrap((req, res) => {
  const found = store.findByRegAndPhone(req.body?.regNo, req.body?.phone);
  if (!found) return res.status(404).json({ error: 'Registration number and phone do not match' });
  const position = { waitingAt: found.student.waitingAt, outcome: found.student.outcome };
  res.json({
    collegeName: found.drive.collegeName,
    regNo: found.student.regNo,
    fullName: found.student.fullName,
    ...publicMessage(position, found.drive.process),
  });
}));

function csvCell(value) {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

const clientDist = path.resolve('client/dist');
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((error, req, res, next) => {
  const status = error.status || 500;
  if (status === 500) console.error(error);
  res.status(status).json({ error: status === 500 ? 'Something went wrong' : error.message });
});

function lanAddresses() {
  try {
    return Object.values(os.networkInterfaces())
      .flat()
      .filter((item) => item && item.family === 'IPv4' && !item.internal)
      .map((item) => item.address);
  } catch {
    return [];
  }
}

app.get('/api/settings/backup', wrap((req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json(store.getBackupSettings());
}));

app.put('/api/settings/backup', wrap((req, res) => {
  if (!requireAdmin(req, res)) return;
  const patch = {};
  if (req.body?.enabled !== undefined) patch.enabled = Boolean(req.body.enabled);
  if (req.body?.slackWebhookUrl !== undefined) patch.slackWebhookUrl = req.body.slackWebhookUrl;
  res.json(store.saveBackupSettings(patch));
}));

app.post('/api/settings/backup/run', wrap((req, res, next) => {
  if (!requireAdmin(req, res)) return;
  runSafetyNet(store, { forceSlack: true })
    .then((summary) => res.json({ ok: true, summary }))
    .catch(next);
}));

app.listen(port, '0.0.0.0', () => {
  console.log(`Campus Drive API on http://localhost:${port}`);
  for (const address of lanAddresses()) {
    console.log(`Campus Drive API on LAN http://${address}:${port}`);
  }
  startBackupScheduler(store);
});
