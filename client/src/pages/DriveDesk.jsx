import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, formatDate } from '../api';
import MarksPicker from '../components/MarksPicker';
import {
  DECISION_LABEL,
  STAGE_BY_ID,
  STAGE_CATALOG,
  YEARS,
  decisionsFor,
  emptyMarks,
  formatMarksLine,
  initials,
  peopleNoun,
  usesInterviewMarks,
  validateInterviewMarks,
} from '../stages';

const PIPELINE_ICON = {
  GD: '◎',
  WRITTEN: '✎',
  MACHINE: '⚙',
  L1: '◇',
  L2: '◆',
  MANAGERIAL: '▣',
  HR: '★',
};

const PANEL_ROUNDS = new Set(['L1', 'L2', 'MANAGERIAL', 'HR', 'WRITTEN', 'MACHINE']);

function roundState(student, stage) {
  const evaluation = student.evaluations.find((item) => item.stage === stage);
  if (!evaluation) return student.waitingAt === stage ? 'now' : 'ahead';
  if (evaluation.decision === 'NOT_CLEARED') return 'stop';
  if (evaluation.decision === 'ON_HOLD') return 'hold';
  return 'done';
}

function Journey({ student, process }) {
  return (
    <ol className="journey">
      {process.map((id) => {
        const round = STAGE_BY_ID[id];
        return <li key={id} className={roundState(student, id)}>{round?.short || id}</li>;
      })}
    </ol>
  );
}

function outcomeBadge(student) {
  if (student.outcome === 'SELECTED') return <span className="badge good">Selected</span>;
  if (student.outcome === 'REJECTED') return <span className="badge bad">Stopped at {labelFor(student.waitingAt)}</span>;
  if (student.outcome === 'ON_HOLD') return <span className="badge hold">On hold · {labelFor(student.waitingAt)}</span>;
  return <span className="badge">Waiting · {labelFor(student.waitingAt)}</span>;
}

function labelFor(stage) {
  return STAGE_BY_ID[stage]?.label || stage || '';
}

function hintFor(tab, process) {
  if (tab === 'SETUP') return 'Choose the steps for this visit, in the order students will take them. Then name the people for each step.';
  if (tab === 'ONBOARDING') return `Register every student here. They start at ${labelFor(process[0])}.`;
  if (tab === 'SELECTED') return 'Students selected in the last step of this drive.';
  if (tab === 'REJECTED') return 'Students whose process stopped, and the step where it stopped.';
  if (tab === 'GD') return 'Each moderator has their own group. Open a moderator desk to mark that group.';
  const next = process[process.indexOf(tab) + 1];
  if (!next) return 'This is the last step. Selected students finish the drive.';
  return `Cleared students move to ${labelFor(next)}.`;
}

function DecisionPad({ stage, process, groupName = '', onDone }) {
  const [panelist, setPanelist] = useState(() => localStorage.getItem('campus-panelist') || '');
  const [score, setScore] = useState('');
  const [marks, setMarks] = useState(() => emptyMarks());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const needsMarks = usesInterviewMarks(stage);

  async function choose(decision) {
    setBusy(true);
    setError('');
    try {
      if (needsMarks) {
        const invalid = validateInterviewMarks(marks);
        if (invalid) throw new Error(invalid);
      }
      if (panelist.trim()) localStorage.setItem('campus-panelist', panelist.trim());
      await onDone(needsMarks
        ? { stage, decision, panelist, marks, notes, groupName }
        : { stage, decision, panelist, score, notes, groupName });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="form-grid">
        <label>
          <span>Panelist</span>
          <input value={panelist} onChange={(event) => setPanelist(event.target.value)} placeholder="Who took this round" />
        </label>
        {!needsMarks && (
          <>
            <label>
              <span>Score, 1 to 10</span>
              <div className="score-rail single-score" role="group" aria-label="Score out of 10">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`score-pip${Number(score) === value ? ' on' : ''}`}
                    aria-pressed={Number(score) === value}
                    disabled={busy}
                    onClick={() => setScore(String(value))}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </label>
            <label>
              <span>Notes</span>
              <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional" />
            </label>
          </>
        )}
      </div>
      {needsMarks && (
        <MarksPicker
          marks={marks}
          onChange={setMarks}
          notes={notes}
          onNotesChange={setNotes}
          disabled={busy}
        />
      )}
      <div className="decision-dock-actions">
        {decisionsFor(stage, process).map((decision) => (
          <button key={decision.id} type="button" className={`decision-btn ${decision.tone}`} disabled={busy} onClick={() => choose(decision.id)}>
            {decision.label}
          </button>
        ))}
      </div>
      {error && <p className="banner">{error}</p>}
    </div>
  );
}

function StudentFields({ drive, value, onChange }) {
  return (
    <div className="form-grid">
      <label>
        <span>Full name</span>
        <input name="fullName" value={value.fullName} onChange={onChange} required />
      </label>
      <label>
        <span>Phone</span>
        <input name="phone" value={value.phone} onChange={onChange} required inputMode="tel" />
      </label>
      <label>
        <span>Email</span>
        <input name="email" value={value.email} onChange={onChange} />
      </label>
      <label>
        <span>Branch</span>
        <input name="branch" value={value.branch} onChange={onChange} />
      </label>
      <label>
        <span>Year</span>
        <select name="year" value={value.year} onChange={onChange}>
          <option value="">Year</option>
          {YEARS.map((year) => <option key={year}>{year}</option>)}
        </select>
      </label>
      <RoleField roles={drive.roles} value={value.roleApplied} onChange={onChange} />
    </div>
  );
}

function RoleField({ roles, value, onChange }) {
  if (!roles.length) {
    return (
      <label>
        <span>Role</span>
        <input name="roleApplied" value={value} onChange={onChange} />
      </label>
    );
  }
  const known = roles.includes(value) || value === '';
  return (
    <label>
      <span>Role</span>
      <select name="roleApplied" value={known ? value : 'Other'} onChange={onChange}>
        <option value="">Role</option>
        {roles.map((role) => <option key={role}>{role}</option>)}
        <option>Other</option>
      </select>
    </label>
  );
}

export default function DriveDesk() {
  const { driveId } = useParams();
  const [params, setParams] = useSearchParams();
  const requested = params.get('stage') || 'SETUP';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [hosts, setHosts] = useState([]);
  const [form, setForm] = useState(emptyStudent());
  const [editing, setEditing] = useState(null);

  function load() {
    return api(`/api/drives/${driveId}`).then(setData).catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
    api('/api/network').then((info) => setHosts(info.addresses)).catch(() => {});
  }, [driveId]);

  const students = data?.students || [];
  const process = data?.drive?.process || [];
  const tab = ['SETUP', 'ONBOARDING', 'SELECTED', 'REJECTED', ...process].includes(requested) ? requested : 'SETUP';
  const visible = useMemo(() => {
    return students.filter((student) => {
      if (tab === 'ONBOARDING') return true;
      if (tab === 'SELECTED') return student.outcome === 'SELECTED';
      if (tab === 'REJECTED') return student.outcome === 'REJECTED';
      return student.waitingAt === tab && student.outcome !== 'REJECTED';
    });
  }, [students, tab]);

  if (!data) {
    return (
      <main className="dash-main">
        {error ? <p className="banner">{error}</p> : <p className="muted">Loading…</p>}
      </main>
    );
  }

  const { drive, counts, groups } = data;
  const panelists = data.panelists || [];
  const joinLinks = registrationLinks(drive.id, hosts);
  const panelPeople = panelists.filter((person) => person.round === tab);
  const showStudentList = tab === 'ONBOARDING' || tab === 'SELECTED' || tab === 'REJECTED'
    || (process.includes(tab) && tab !== 'GD' && panelPeople.length === 0);

  async function addStudent(event) {
    event.preventDefault();
    setError('');
    try {
      await api(`/api/drives/${drive.id}/students`, { method: 'POST', body: form });
      setForm(emptyStudent());
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveDecision(studentId, body) {
    await api(`/api/students/${studentId}/decision`, { method: 'POST', body });
    await load();
  }

  async function undo(student) {
    if (!window.confirm(`Undo the last round for ${student.fullName}?`)) return;
    setError('');
    try {
      await api(`/api/students/${student.id}/undo`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeStudent(student) {
    if (!window.confirm(`Remove ${student.fullName} from this drive?`)) return;
    setError('');
    try {
      await api(`/api/students/${student.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  function setTab(stage) {
    setParams({ stage });
  }

  const stageMeta = STAGE_BY_ID[tab];

  return (
    <>
      <header className="dash-top">
        <div className="dash-top-left">
          <p className="dash-kicker">Campus recruitment portal</p>
          <h1>{drive.collegeName}</h1>
          <p className="dash-sub">
            {formatDate(drive.visitDate)}
            {drive.venue ? ` | ${drive.venue}` : ''}
            {drive.roles.length ? ` | ${drive.roles.join(', ')}` : ''}
          </p>
        </div>
        <div className="dash-top-right">
          <Link className="button" to="/">Dashboard</Link>
          <a className="button" href={`/api/drives/${drive.id}/export.csv`}>Export</a>
          <button type="button" className={tab === 'REJECTED' ? 'bad' : ''} onClick={() => setTab('REJECTED')}>
            Rejected · {counts.rejected}
          </button>
        </div>
      </header>

      <main className="dash-main stack">
        <section className="card desk-nav-card">
          <div className="section-head">
            <h2>Drive pipeline</h2>
            <span className="ops-summary">{hintFor(tab, process)}</span>
          </div>
          <div className="desk-nav" role="tablist" aria-label="Drive steps">
            <button type="button" role="tab" aria-selected={tab === 'SETUP'} className={`desk-nav-item${tab === 'SETUP' ? ' active' : ''}`} onClick={() => setTab('SETUP')}>
              <span className="pipeline-icon">⚙</span>
              <strong>Setup</strong>
              <span className="desk-nav-meta">{process.length} steps</span>
            </button>
            <button type="button" role="tab" aria-selected={tab === 'ONBOARDING'} className={`desk-nav-item${tab === 'ONBOARDING' ? ' active' : ''}`} onClick={() => setTab('ONBOARDING')}>
              <span className="pipeline-icon">◎</span>
              <strong>Onboarding</strong>
              <span className="desk-nav-meta">{counts.registered} registered</span>
            </button>
            {process.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`desk-nav-item${tab === id ? ' active' : ''}`}
                onClick={() => setTab(id)}
              >
                <span className="pipeline-icon">{PIPELINE_ICON[id] || '•'}</span>
                <strong>{STAGE_BY_ID[id]?.short || id}</strong>
                <span className="desk-nav-meta">{counts[id] || 0} waiting</span>
              </button>
            ))}
            <button type="button" role="tab" aria-selected={tab === 'SELECTED'} className={`desk-nav-item${tab === 'SELECTED' ? ' active' : ''}`} onClick={() => setTab('SELECTED')}>
              <span className="pipeline-icon">★</span>
              <strong>Selected</strong>
              <span className="desk-nav-meta">{counts.selected} offers</span>
            </button>
          </div>
        </section>

        {error && <p className="banner">{error}</p>}

        {tab === 'SETUP' && (
          <DriveSetup
            drive={drive}
            students={students}
            groups={groups}
            panelists={panelists}
            onSaved={load}
          />
        )}

        {tab === 'ONBOARDING' && (
          <SheetUpload driveId={drive.id} onUploaded={load} />
        )}

        {tab === 'ONBOARDING' && (
          <section className="card stack">
            <div className="section-head">
              <h2>Or add one student</h2>
            </div>
            <form className="stack" onSubmit={addStudent}>
              <StudentFields drive={drive} value={form} onChange={(event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }))} />
              <label>
                <span>Desk note</span>
                <input name="note" value={form.note} onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))} placeholder="Optional, only the team sees this" />
              </label>
              <div className="row"><button className="primary" type="submit">Add student</button></div>
            </form>
            <div className="links">
              <span className="muted">Students can register on their phones with this link.</span>
              {joinLinks.map((link) => <code key={link}>{link}</code>)}
            </div>
          </section>
        )}

        {tab === 'GD' && (
          <GdSummary groups={groups} panelists={panelists} students={students} />
        )}

        {PANEL_ROUNDS.has(tab) && (
          <InterviewSummary stage={tab} panelists={panelists} />
        )}

        {showStudentList && (
          <section className="card live-card">
            <div className="section-head">
              <h2>{stageMeta?.label || (tab === 'ONBOARDING' ? 'Registered students' : tab === 'SELECTED' ? 'Selected students' : tab === 'REJECTED' ? 'Rejected students' : 'Candidates')}</h2>
              <span className="ops-summary">{visible.length} shown</span>
            </div>
            {visible.length === 0 ? (
              <p className="muted">No students in this round.</p>
            ) : (
              <div className="desk-student-list">
                {visible.map((student) => (
                  <article key={student.id} className="desk-student">
                    <div className="person-main">
                      <div>
                        <div className="reg">{student.regNo}</div>
                        <p className="student-name">{student.fullName}</p>
                        <p className="muted">{[student.branch, student.year, student.roleApplied, student.phone].filter(Boolean).join(' · ')}</p>
                      </div>
                      {outcomeBadge(student)}
                    </div>
                    <Journey student={student} process={process} />
                    {student.note && <p className="muted">Note: {student.note}</p>}
                    {student.evaluations.length > 0 && (
                      <p className="muted">
                        {student.evaluations.map((item) => {
                          const marksLine = formatMarksLine(item.marks, item.score);
                          return `${labelFor(item.stage)} ${DECISION_LABEL[item.decision]}${marksLine ? ` · ${marksLine}` : ''}`;
                        }).join(' · ')}
                      </p>
                    )}
                    {tab !== 'ONBOARDING' && tab !== 'SELECTED' && tab !== 'REJECTED' && student.waitingAt === tab && (
                      <DecisionPad stage={tab} process={process} onDone={(body) => saveDecision(student.id, body)} />
                    )}
                    <div className="row">
                      {tab === 'ONBOARDING' && (
                        <button type="button" onClick={() => setEditing(editing === student.id ? null : student.id)}>Edit</button>
                      )}
                      {student.evaluations.length > 0 && (
                        <button type="button" className="quiet" onClick={() => undo(student)}>Undo last round</button>
                      )}
                      {student.evaluations.length === 0 && (
                        <button type="button" className="quiet" onClick={() => removeStudent(student)}>Remove</button>
                      )}
                    </div>
                    {editing === student.id && (
                      <EditStudent student={student} drive={drive} onSaved={async () => { setEditing(null); await load(); }} />
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        <EditDrive drive={drive} onSaved={load} />
      </main>
    </>
  );
}

function SheetUpload({ driveId, onUploaded }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    setReport(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const response = await fetch(`/api/drives/${driveId}/students/import`, {
        method: 'POST',
        body,
        credentials: 'same-origin',
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || 'Could not read that sheet');
      setReport(data);
      await onUploaded();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <h2>Upload a student sheet</h2>
      <p className="muted">Use the Excel file you already have. The header row needs Name and Phone. Email, Branch, Year, Role, and Note are used when those columns are there. A repeated phone number is skipped.</p>
      <div className="row">
        <a className="button" href="/api/student-template.xlsx">Download a blank template</a>
        <label className="button primary">
          {busy ? 'Uploading…' : 'Upload Excel'}
          <input
            type="file"
            accept=".xlsx,.xls,.csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={onFile}
            disabled={busy}
          />
        </label>
      </div>
      {error && <p className="banner">{error}</p>}
      {report && (
        <div className="stack">
          <p className="ok">Added {report.added.length} {report.added.length === 1 ? 'student' : 'students'}.</p>
          {report.skipped.length > 0 && (
            <div className="banner">
              <p>Skipped {report.skipped.length}.</p>
              {report.skipped.slice(0, 8).map((item) => (
                <p key={`${item.row}-${item.name}`}>Row {item.row}{item.name ? `, ${item.name}` : ''}: {item.reason}</p>
              ))}
              {report.skipped.length > 8 && <p>And {report.skipped.length - 8} more.</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function emptyStudent() {
  return { fullName: '', phone: '', email: '', branch: '', year: '', roleApplied: '', note: '' };
}

function registrationLinks(driveId, hosts) {
  const path = `/join/${driveId}`;
  const origin = window.location.origin;
  const links = [`${origin}${path}`];
  const port = window.location.port;
  for (const host of hosts) {
    const link = `${window.location.protocol}//${host}${port ? `:${port}` : ''}${path}`;
    if (!links.includes(link)) links.push(link);
  }
  return links;
}

function EditStudent({ student, drive, onSaved }) {
  const [form, setForm] = useState({
    fullName: student.fullName,
    phone: student.phone,
    email: student.email,
    branch: student.branch,
    year: student.year,
    roleApplied: student.roleApplied,
    note: student.note,
  });
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    setError('');
    try {
      await api(`/api/students/${student.id}`, { method: 'PATCH', body: form });
      await onSaved();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <form className="stack" onSubmit={save}>
      <StudentFields drive={drive} value={form} onChange={(event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }))} />
      <label>
        <span>Desk note</span>
        <input name="note" value={form.note} onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))} />
      </label>
      {error && <p className="banner">{error}</p>}
      <div className="row"><button className="primary" type="submit">Save student</button></div>
    </form>
  );
}

function evenCounts(total, parts) {
  if (parts < 1) return [];
  const base = Math.floor(total / parts);
  const extra = total % parts;
  return Array.from({ length: parts }, (_, index) => base + (index < extra ? 1 : 0));
}

function DriveSetup({ drive, students, groups, panelists, onSaved }) {
  const [drafts, setDrafts] = useState({});
  const [teamDraft, setTeamDraft] = useState({ moderator: '', interviewers: [''] });
  const [error, setError] = useState('');
  const [errorRound, setErrorRound] = useState('');
  const [busy, setBusy] = useState('');
  const teamsWithL1 = drive.process.includes('GD') && drive.process.includes('L1');

  async function commit(round, names) {
    setBusy(round);
    setError('');
    setErrorRound(round);
    try {
      const path = round === 'GD'
        ? `/api/drives/${drive.id}/gd-moderators`
        : `/api/drives/${drive.id}/panel/${round}`;
      await api(path, { method: 'POST', body: { names } });
      await onSaved();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy('');
    }
  }

  async function addPerson(round) {
    const name = String(drafts[round] || '').trim().replace(/\s+/g, ' ');
    const existing = panelists.filter((person) => person.round === round).map((person) => person.name);
    if (name.length < 2) {
      setErrorRound(round);
      setError('Enter the person’s name');
      return;
    }
    if (existing.some((item) => item.toLowerCase() === name.toLowerCase())) {
      setErrorRound(round);
      setError('That person is already on this list');
      return;
    }
    const saved = await commit(round, [...existing, name]);
    if (saved) setDrafts((current) => ({ ...current, [round]: '' }));
  }

  async function addTeam(event) {
    event.preventDefault();
    setBusy('GD');
    setError('');
    setErrorRound('GD');
    try {
      await api(`/api/drives/${drive.id}/gd-teams`, {
        method: 'POST',
        body: {
          moderator: teamDraft.moderator,
          interviewers: teamDraft.interviewers.map((name) => name.trim()).filter(Boolean),
        },
      });
      setTeamDraft({ moderator: '', interviewers: [''] });
      await onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  function removePerson(round, name) {
    const step = STAGE_BY_ID[round]?.label || 'this step';
    if (!window.confirm(`Remove ${name} from ${step}?`)) return undefined;
    const existing = panelists.filter((person) => person.round === round).map((person) => person.name);
    return commit(round, existing.filter((item) => item !== name));
  }

  return (
    <div className="stack">
      <ProcessBuilder drive={drive} onSaved={onSaved} />
      <div>
        <h2>People for each step</h2>
        <p className="lede">
          {teamsWithL1
            ? 'Add a group discussion team: one moderator and one to four L1 interviewers. Cleared students from that group move to that L1 team.'
            : 'Add one person at a time. Group discussion splits the students who are waiting for that step. The other steps keep a named list.'}
        </p>
      </div>
      {drive.process.map((id) => {
        const stage = STAGE_BY_ID[id];
        if (id === 'GD') {
          return (
            <GdPeople
              key={id}
              drive={drive}
              students={students}
              groups={groups}
              panelists={panelists}
              busy={busy === 'GD'}
              error={errorRound === 'GD' ? error : ''}
              teamsWithL1={teamsWithL1}
              teamDraft={teamDraft}
              onTeamDraft={setTeamDraft}
              onAddTeam={addTeam}
              draft={drafts.GD || ''}
              onDraft={(value) => setDrafts((current) => ({ ...current, GD: value }))}
              onAdd={() => addPerson('GD')}
              onRemove={(name) => removePerson('GD', name)}
            />
          );
        }
        if (id === 'L1' && teamsWithL1) return null;
        const people = panelists.filter((person) => person.round === id);
        return (
          <PeoplePanel
            key={id}
            title={`${stage?.label || id} · ${peopleNoun(stage)}`}
            draft={drafts[id] || ''}
            busy={busy === id}
            error={errorRound === id ? error : ''}
            onDraft={(value) => setDrafts((current) => ({ ...current, [id]: value }))}
            onAdd={() => addPerson(id)}
            empty={`No ${peopleNoun(stage).toLowerCase()} yet.`}
          >
            {people.length > 0 && (
              <div className="people-cards">
                {people.map((person) => (
                  <article key={person.id} className="person-card">
                    <span className="avatar" aria-hidden="true">{initials(person.name)}</span>
                    <div className="person-copy">
                      <a className="person-name" href={`/gd/${person.token}`}>{person.name}</a>
                    </div>
                    <button type="button" className="icon-remove" aria-label={`Remove ${person.name}`} disabled={busy === id} onClick={() => removePerson(id, person.name)}>×</button>
                  </article>
                ))}
              </div>
            )}
          </PeoplePanel>
        );
      })}
    </div>
  );
}

function ProcessBuilder({ drive, onSaved }) {
  const saved = drive.process.join('|');
  const [steps, setSteps] = useState(drive.process);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSteps(drive.process); }, [saved]);
  const dirty = steps.join('|') !== saved;

  function toggle(id) {
    setError('');
    setSteps((current) => (current.includes(id) ? current.filter((step) => step !== id) : [...current, id]));
  }

  function move(index, direction) {
    setError('');
    setSteps((current) => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function save(event) {
    event.preventDefault();
    if (steps.length === 0) {
      setError('Choose at least one step');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api(`/api/drives/${drive.id}/process`, { method: 'POST', body: { steps } });
      await onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <div>
        <h2>Set up the drive</h2>
        <p className="lede">Pick the steps this company will use. The order is the order students walk through. The last step is where a student is selected.</p>
      </div>
      <div className="choice-grid">
        {STAGE_CATALOG.map((stage) => {
          const on = steps.includes(stage.id);
          return (
            <button key={stage.id} type="button" className={on ? 'choice on' : 'choice'} aria-pressed={on} onClick={() => toggle(stage.id)}>
              <strong>{stage.label}</strong>
              <small>{stage.detail}</small>
            </button>
          );
        })}
      </div>
      {steps.length === 0 ? (
        <p className="muted">No steps yet. Choose at least one from the list above.</p>
      ) : (
        <ol className="roster process-order">
          {steps.map((id, index) => (
            <li key={id} className="process-line">
              <span className="serial">{index + 1}</span>
              <div className="grow">
                <strong>{STAGE_BY_ID[id]?.label || id}</strong>
                {index === steps.length - 1 && <span className="muted">Last step · selection</span>}
              </div>
              <button type="button" className="quiet" onClick={() => move(index, -1)} disabled={index === 0}>Up</button>
              <button type="button" className="quiet" onClick={() => move(index, 1)} disabled={index === steps.length - 1}>Down</button>
              <button type="button" className="quiet" onClick={() => toggle(id)}>Remove</button>
            </li>
          ))}
        </ol>
      )}
      {error && <p className="banner">{error}</p>}
      <div className="row">
        <button className="primary" type="button" disabled={busy || !dirty} onClick={save}>Save this process</button>
        {!drive.processChosen && !dirty && <span className="muted">This is the standard process until you save a different one.</span>}
      </div>
    </section>
  );
}

function GdPeople({
  students, groups, panelists, busy, error, teamsWithL1, teamDraft, onTeamDraft, onAddTeam,
  draft, onDraft, onAdd, onRemove,
}) {
  const waiting = students.filter((student) => student.waitingAt === 'GD' && student.outcome === 'IN_PROCESS').length;
  const moderators = panelists.filter((person) => person.round === 'GD');
  const split = evenCounts(waiting, moderators.length);
  const interviewers = panelists.filter((person) => person.round === 'L1');

  function setInterviewer(index, value) {
    onTeamDraft((current) => {
      const next = [...current.interviewers];
      next[index] = value;
      return { ...current, interviewers: next };
    });
  }

  function addInterviewerField() {
    onTeamDraft((current) => {
      if (current.interviewers.length >= 4) return current;
      return { ...current, interviewers: [...current.interviewers, ''] };
    });
  }

  return (
    <section className="card stack">
      <header className="panel-head">
        <div>
          <h2>{teamsWithL1 ? 'GD + L1 teams' : 'Group discussion · Moderators'}</h2>
          <p>
            {teamsWithL1
              ? `${waiting} waiting for group discussion. Add one team at a time: the moderator and their L1 interviewers.`
              : `${waiting} waiting for group discussion. Add one moderator at a time.`}
          </p>
        </div>
      </header>
      {teamsWithL1 ? (
        <form className="stack team-form" onSubmit={onAddTeam}>
          <div className="form-grid">
            <label>
              <span>GD moderator</span>
              <input
                value={teamDraft.moderator}
                onChange={(event) => onTeamDraft((current) => ({ ...current, moderator: event.target.value }))}
                placeholder="Moderator name"
                autoComplete="off"
              />
            </label>
            {teamDraft.interviewers.map((name, index) => (
              <label key={`l1-${index}`}>
                <span>{index === 0 ? 'L1 interviewer' : `L1 interviewer ${index + 1}`}</span>
                <input
                  value={name}
                  onChange={(event) => setInterviewer(index, event.target.value)}
                  placeholder="Interviewer name"
                  autoComplete="off"
                />
              </label>
            ))}
          </div>
          <div className="row">
            {teamDraft.interviewers.length < 4 && (
              <button type="button" onClick={addInterviewerField}>Add another L1</button>
            )}
            <button className="primary" type="submit" disabled={busy}>Add team</button>
          </div>
        </form>
      ) : (
        <form className="add-line" onSubmit={(event) => { event.preventDefault(); onAdd(); }}>
          <input aria-label="Add a GD moderator" value={draft} onChange={(event) => onDraft(event.target.value)} placeholder="Add a moderator" autoComplete="off" />
          <button className="primary" type="submit" disabled={busy}>Add</button>
        </form>
      )}
      {error && <p className="banner">{error}</p>}
      {moderators.length > 0 && (
        <p className="muted">
          {waiting} waiting {waiting === 1 ? 'student' : 'students'} across {moderators.length} {moderators.length === 1 ? 'group' : 'groups'}
          {split.length > 0 ? `: ${split.join(', ')}` : ''}.
        </p>
      )}
      {moderators.length > 0 ? (
        <div className="people-cards">
          {moderators.map((person) => {
            const group = groups.find((item) => item.panelistId === person.id);
            const count = group?.memberIds.length || 0;
            const team = interviewers.filter((item) => item.teamGdId === person.id);
            return (
              <article key={person.id} className="person-card gd">
                <div className="person-top">
                  <span className="avatar" aria-hidden="true">{initials(person.name)}</span>
                  <div className="person-copy">
                    <a className="person-name" href={`/gd/${person.token}`}>{person.name}</a>
                    <span className="muted">{count} in group</span>
                  </div>
                  <button type="button" className="icon-remove" aria-label={`Remove ${person.name}`} disabled={busy} onClick={() => onRemove(person.name)}>×</button>
                </div>
                {teamsWithL1 && (
                  <div className="team-l1">
                    {team.length === 0 ? (
                      <span className="muted">No L1 interviewer on this team yet</span>
                    ) : team.map((member) => (
                      <a key={member.id} className="team-chip" href={`/gd/${member.token}`}>{member.name}</a>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <p className="muted">No team yet. Add the first moderator{teamsWithL1 ? ' and L1 interviewer' : ''}.</p>
      )}
    </section>
  );
}

function PeoplePanel({ title, hint, draft, busy, error, onDraft, onAdd, empty, children }) {
  const listed = Array.isArray(children) ? children.some(Boolean) : Boolean(children);
  return (
    <section className="card stack">
      <header className="panel-head">
        <div>
          <h2>{title}</h2>
          {hint && <p>{hint}</p>}
        </div>
        <form className="add-line" onSubmit={(event) => { event.preventDefault(); onAdd(); }}>
          <input aria-label={`Add a person to ${title}`} value={draft} onChange={(event) => onDraft(event.target.value)} placeholder="Add a person" autoComplete="off" />
          <button className="primary" type="submit" disabled={busy}>Add</button>
        </form>
      </header>
      {error && <p className="banner">{error}</p>}
      {children}
      {!listed && !error && <p className="muted">{empty}</p>}
    </section>
  );
}

function gdResult(student) {
  return student.evaluations.find((item) => item.stage === 'GD');
}

function GdSummary({ groups, panelists, students }) {
  const moderators = panelists.filter((person) => person.round === 'GD');
  const interviewers = panelists.filter((person) => person.round === 'L1');
  const rows = moderators.map((person, index) => {
    const group = groups.find((item) => item.panelistId === person.id);
    const members = students.filter((student) => group?.memberIds.includes(student.id));
    const cleared = members.filter((student) => gdResult(student)?.decision === 'CLEARED').length;
    const outside = members.filter((student) => {
      const result = gdResult(student);
      return result && result.decision !== 'CLEARED';
    }).length;
    const waiting = members.filter((student) => !gdResult(student)).length;
    const inProgress = Math.max(0, (person.inProgress || 0));
    const team = interviewers.filter((item) => item.teamGdId === person.id);
    return {
      person,
      letter: String.fromCharCode(65 + index),
      members: members.length,
      waiting,
      inProgress,
      cleared,
      outside,
      team,
    };
  });
  const waitingTotal = rows.reduce((sum, row) => sum + row.waiting, 0);
  const liveTotal = rows.reduce((sum, row) => sum + row.inProgress, 0);

  return (
    <section className="card live-card">
      <div className="section-head">
        <h2>Group discussion desks</h2>
        <span className="ops-summary">{waitingTotal} waiting · {liveTotal} in progress</span>
      </div>
      {rows.length === 0 ? (
        <p className="muted">Add each GD moderator in Setup. Students are split as soon as a moderator is added.</p>
      ) : (
        <div className="table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>Moderator</th>
                <th>Group</th>
                <th>In group</th>
                <th>Waiting</th>
                <th>In Progress</th>
                <th>Cleared</th>
                <th>Out</th>
                <th>L1 desk</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.person.id}>
                  <td>
                    <div className="ops-person">
                      <span className="avatar" aria-hidden="true">{initials(row.person.name)}</span>
                      <strong>{row.person.name}</strong>
                    </div>
                  </td>
                  <td>{row.letter}</td>
                  <td>{row.members}</td>
                  <td>{row.waiting}</td>
                  <td>{row.inProgress}</td>
                  <td><span className="pill good">{row.cleared}</span></td>
                  <td><span className="pill bad">{row.outside}</span></td>
                  <td>
                    {row.team.length === 0 ? (
                      <span className="muted">Unpaired</span>
                    ) : (
                      <div className="team-l1">
                        {row.team.map((member) => (
                          <a key={member.id} className="team-chip" href={`/gd/${member.token}`}>{member.name}</a>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>
                    <a className="button quiet-link" href={`/gd/${row.person.token}`}>View Queue</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function InterviewSummary({ stage, panelists }) {
  const people = panelists.filter((person) => person.round === stage);
  const meta = STAGE_BY_ID[stage];
  const nextLabel = stage === 'L1' ? 'L2' : 'Next';
  const gdOrder = panelists.filter((person) => person.round === 'GD');
  const groupLetter = new Map(gdOrder.map((person, index) => [person.id, String.fromCharCode(65 + index)]));
  const waitingTotal = people.reduce((sum, person) => sum + (person.waiting || 0), 0);
  const liveTotal = people.reduce((sum, person) => sum + (person.inProgress || 0), 0);

  return (
    <section className="card live-card">
      <div className="section-head">
        <h2>{meta?.label || stage} desks</h2>
        <span className="ops-summary">{waitingTotal} waiting · {liveTotal} in progress</span>
      </div>
      {people.length === 0 ? (
        <p className="muted">Add {peopleNoun(meta).toLowerCase()} in Setup. Candidates appear here after they clear the previous step.</p>
      ) : (
        <div className="table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>{peopleNoun(meta)}</th>
                <th>Group</th>
                <th>Waiting</th>
                <th>In Progress</th>
                <th>{nextLabel}</th>
                <th>Out</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.id}>
                  <td>
                    <div className="ops-person">
                      <span className="avatar" aria-hidden="true">{initials(person.name)}</span>
                      <strong>{person.name}</strong>
                    </div>
                  </td>
                  <td>{groupLetter.get(person.teamGdId) || '—'}</td>
                  <td>{person.waiting || 0}</td>
                  <td>{person.inProgress || 0}</td>
                  <td><span className="pill good">{person.cleared || 0}</span></td>
                  <td><span className="pill bad">{person.outside || 0}</span></td>
                  <td>
                    <a className="button quiet-link" href={`/gd/${person.token}`}>View Queue</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}


function EditDrive({ drive, onSaved }) {
  const [form, setForm] = useState({
    collegeName: drive.collegeName,
    visitDate: drive.visitDate,
    venue: drive.venue,
    roles: drive.roles.join(', '),
  });
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    setError('');
    try {
      await api(`/api/drives/${drive.id}`, { method: 'PATCH', body: form });
      await onSaved();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <details className="fold">
      <summary>Edit college, date, venue, or roles</summary>
      <form className="form-grid" onSubmit={save} style={{ marginTop: 12 }}>
        <label>
          <span>College</span>
          <input value={form.collegeName} onChange={(event) => setForm((current) => ({ ...current, collegeName: event.target.value }))} required />
        </label>
        <label>
          <span>Visit date</span>
          <input type="date" value={form.visitDate} onChange={(event) => setForm((current) => ({ ...current, visitDate: event.target.value }))} required />
        </label>
        <label>
          <span>Venue</span>
          <input value={form.venue} onChange={(event) => setForm((current) => ({ ...current, venue: event.target.value }))} />
        </label>
        <label>
          <span>Roles</span>
          <input value={form.roles} onChange={(event) => setForm((current) => ({ ...current, roles: event.target.value }))} />
        </label>
        {error && <p className="banner">{error}</p>}
        <div className="row"><button type="submit">Save drive</button></div>
      </form>
    </details>
  );
}
