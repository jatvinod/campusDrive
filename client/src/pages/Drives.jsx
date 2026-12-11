import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, formatDate } from '../api';
import { STAGE_BY_ID, decisionLabel, peopleNoun } from '../stages';

const emptyDrive = { collegeName: '', visitDate: '', venue: '', roles: '' };

const PIPELINE_ICON = {
  GD: '◎',
  WRITTEN: '✎',
  MACHINE: '⚙',
  L1: '◇',
  L2: '◆',
  MANAGERIAL: '▣',
  HR: '★',
};

function activityTone(decision) {
  if (decision === 'SELECTED' || decision === 'CLEARED') return 'good';
  if (decision === 'NOT_CLEARED') return 'bad';
  return 'hold';
}

function activityVerb(decision, stage) {
  if (decision === 'SELECTED') return 'SELECTED';
  if (decision === 'CLEARED' && STAGE_BY_ID[stage]?.kind === 'interview') return 'RECOMMENDED';
  if (decision === 'CLEARED') return 'CLEARED';
  if (decision === 'NOT_CLEARED' && STAGE_BY_ID[stage]?.kind === 'interview') return 'NOT REC';
  if (decision === 'NOT_CLEARED') return 'REJECTED';
  if (decision === 'ON_HOLD') return STAGE_BY_ID[stage]?.kind === 'interview' ? 'CANNOT SAY' : 'ON HOLD';
  return decisionLabel(decision, stage).toUpperCase();
}

function Spark({ values = [4, 8, 6, 10, 7, 12, 9] }) {
  const max = Math.max(...values, 1);
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * 64;
    const y = 22 - (value / max) * 18;
    return `${x},${y}`;
  }).join(' ');
  return (
    <svg className="spark" viewBox="0 0 64 24" aria-hidden="true">
      <polyline fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={points} />
    </svg>
  );
}

export default function Drives() {
  const navigate = useNavigate();
  const [drives, setDrives] = useState([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState(emptyDrive);
  const [setupOpen, setSetupOpen] = useState(false);
  const [password, setPassword] = useState({ current: '', next: '' });
  const [selectedId, setSelectedId] = useState(null);
  const [opsRound, setOpsRound] = useState(null);
  const [query, setQuery] = useState('');
  const [me, setMe] = useState(null);

  function load() {
    return api('/api/drives').then((data) => {
      const list = data.drives || [];
      setDrives(list);
      setSelectedId((current) => {
        if (list.some((item) => item.id === current)) return current;
        const richest = [...list].sort((a, b) => (b.dashboard?.stats?.registered || 0) - (a.dashboard?.stats?.registered || 0))[0];
        return richest?.id ?? list[0]?.id ?? null;
      });
    }).catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
    api('/api/me').then((data) => setMe(data.user || null)).catch(() => setMe(null));
    const timer = window.setInterval(load, 5000);
    return () => window.clearInterval(timer);
  }, []);

  function update(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function closeSetup() {
    setSetupOpen(false);
    setForm(emptyDrive);
    setError('');
  }

  async function createDrive(event) {
    event.preventDefault();
    setError('');
    try {
      const data = await api('/api/drives', { method: 'POST', body: form });
      navigate(`/drives/${data.drive.id}?stage=SETUP`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    setError('');
    try {
      await api('/api/password', { method: 'POST', body: password });
      window.location.href = '/login';
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    if (!setupOpen) return undefined;
    function onKey(event) {
      if (event.key === 'Escape') closeSetup();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setupOpen]);

  const drive = drives.find((item) => item.id === selectedId) || null;
  const dash = drive?.dashboard;
  const stats = dash?.stats || { registered: 0, selected: 0, interviewsToday: 0, pending: 0 };
  const pipeline = dash?.pipeline || [];
  const liveOpsAll = dash?.liveOps || [];
  const liveOps = liveOpsAll.filter((row) => {
    if (!query.trim()) return true;
    return row.name.toLowerCase().includes(query.trim().toLowerCase());
  });
  const activity = dash?.activity || [];
  const processIds = drive?.process?.length
    ? drive.process
    : [...new Set(liveOpsAll.map((row) => row.round))];
  const opsSegments = processIds
    .map((id) => {
      const rows = liveOps.filter((row) => row.round === id);
      const allRows = liveOpsAll.filter((row) => row.round === id);
      return {
        id,
        stage: STAGE_BY_ID[id],
        rows,
        panels: allRows.length,
        waiting: allRows.reduce((sum, row) => sum + (row.waiting || 0), 0),
        inProgress: allRows.reduce((sum, row) => sum + (row.inProgress || 0), 0),
      };
    })
    .filter((segment) => {
      const kind = segment.stage?.kind;
      return kind === 'discussion' || kind === 'interview' || kind === 'test' || segment.panels > 0;
    });
  const activeOps = opsSegments.find((segment) => segment.id === opsRound) || opsSegments[0] || null;

  useEffect(() => {
    if (!opsSegments.length) {
      setOpsRound(null);
      return;
    }
    setOpsRound((current) => {
      if (opsSegments.some((segment) => segment.id === current)) return current;
      const busiest = [...opsSegments].sort((a, b) => (b.waiting + b.inProgress) - (a.waiting + a.inProgress))[0];
      return busiest?.id || opsSegments[0].id;
    });
  }, [selectedId, opsSegments.map((segment) => segment.id).join('|')]);

  return (
    <>
      <header className="dash-top">
        <div className="dash-top-left">
          <p className="dash-kicker">Campus recruitment portal</p>
          {drive ? (
            <>
              <h1>{drive.collegeName}</h1>
              <p className="dash-sub">
                {formatDate(drive.visitDate)}
                {drive.venue ? ` | ${drive.venue}` : ''}
                {drive.roles?.length ? ` | ${drive.roles.join(', ')}` : ''}
              </p>
            </>
          ) : (
            <>
              <h1>Dashboard</h1>
              <p className="dash-sub">Set up a college visit to begin.</p>
            </>
          )}
        </div>
        <div className="dash-top-right">
          {drives.length > 0 && (
            <label className="drive-pick">
              <span className="sr-only">Drive</span>
              <select aria-label="College drive" value={selectedId ?? ''} onChange={(event) => setSelectedId(Number(event.target.value))}>
                {drives.map((item) => (
                  <option key={item.id} value={item.id}>{item.collegeName}</option>
                ))}
              </select>
            </label>
          )}
          <label className="dash-search">
            <span className="sr-only">Search interviewers</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search interviewers" />
          </label>
          <button type="button" className="plus" aria-label="Set up a drive" onClick={() => setSetupOpen(true)}>+</button>
          <button type="button" className="bell" aria-label="Notifications">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-5V11a7 7 0 1 0-14 0v6l-2 2v1h18v-1l-2-2Z" />
            </svg>
            {activity.length > 0 && <i>{Math.min(activity.length, 9)}</i>}
          </button>
          <div className="profile-chip" title="Signed in">
            <span className="avatar" aria-hidden="true">{(me?.name || 'CD').slice(0, 2).toUpperCase()}</span>
            <span>
              <strong>{me?.name || 'Campus Desk'}</strong>
              <small>{me?.roleLabel || 'Company'}</small>
            </span>
          </div>
        </div>
      </header>

      <main className="dash-main stack">
        {!setupOpen && error && <p className="banner">{error}</p>}
        {drives.length === 0 && <p className="muted">No drive yet. Use + to set up the first college visit.</p>}

        {drive && (
          <>
            <section className="stat-grid">
              <article className="stat-card">
                <div>
                  <span>Total Registered</span>
                  <strong>{stats.registered}</strong>
                  <em className="stat-delta up">Live roster</em>
                </div>
                <Spark />
              </article>
              <article className="stat-card">
                <div>
                  <span>Selected</span>
                  <strong>{stats.selected}</strong>
                  <em className="stat-delta">Final offers</em>
                </div>
                <Spark values={[2, 3, 4, 6, 5, 8, 7]} />
              </article>
              <article className="stat-card">
                <div>
                  <span>Interviews Today</span>
                  <strong>{stats.interviewsToday}</strong>
                  <em className="stat-delta up">Marked today</em>
                </div>
                <Spark values={[1, 4, 3, 7, 6, 9, 8]} />
              </article>
              <article className="stat-card">
                <div>
                  <span>Pending Evaluation</span>
                  <strong>{stats.pending}</strong>
                  <em className="stat-delta">Still in queue</em>
                </div>
                <Spark values={[8, 7, 9, 6, 8, 5, 7]} />
              </article>
            </section>

            <section className="card pipeline-card">
              <div className="section-head">
                <h2>Recruitment Pipeline</h2>
                <Link to={`/drives/${drive.id}`}>View all rounds</Link>
              </div>
              <div className="pipeline-track">
                {pipeline.map((step, index) => {
                  const stage = STAGE_BY_ID[step.id];
                  return (
                    <div key={step.id} className="pipeline-step">
                      {index > 0 && <span className="pipeline-arrow" aria-hidden="true">→</span>}
                      <Link to={`/drives/${drive.id}?stage=${step.id}`} className="pipeline-node">
                        <span className="pipeline-icon">{PIPELINE_ICON[step.id] || '•'}</span>
                        <strong>{stage?.short || step.id}</strong>
                        <span className="pipeline-meta">{step.eligible} Eligible · {step.evaluated} Evaluated</span>
                        <span className="pipeline-meta">
                          <em className="rec">{step.recommended} REC</em>
                          {' · '}
                          <em className="not-rec">{step.notRecommended} NOT REC</em>
                        </span>
                        <span className="pipeline-bar"><i style={{ width: `${step.progress}%` }} /></span>
                        <span className="pipeline-pct">{step.progress}%</span>
                      </Link>
                    </div>
                  );
                })}
              </div>
            </section>

            <div className="dash-split">
              <section className="card live-card">
                <div className="section-head">
                  <h2>Live Interview Operations</h2>
                  {activeOps && (
                    <span className="ops-summary">
                      {activeOps.waiting} waiting · {activeOps.inProgress} in progress
                    </span>
                  )}
                </div>
                {opsSegments.length === 0 ? (
                  <p className="muted">No moderators or interviewers yet. Open setup to add teams.</p>
                ) : (
                  <>
                    <div className="ops-segments" role="tablist" aria-label="Operation rounds">
                      {opsSegments.map((segment, index) => (
                        <button
                          key={segment.id}
                          type="button"
                          role="tab"
                          aria-selected={activeOps?.id === segment.id}
                          className={`ops-seg${activeOps?.id === segment.id ? ' active' : ''}`}
                          onClick={() => setOpsRound(segment.id)}
                        >
                          {index > 0 && <span className="ops-seg-arrow" aria-hidden="true">→</span>}
                          <span className="ops-seg-body">
                            <span className="pipeline-icon">{PIPELINE_ICON[segment.id] || '•'}</span>
                            <strong>{segment.stage?.short || segment.id}</strong>
                            <span className="ops-seg-meta">
                              {segment.panels} {peopleNoun(segment.stage).toLowerCase()}
                            </span>
                            <span className="ops-seg-counts">
                              <em>{segment.waiting} wait</em>
                              <em>{segment.inProgress} live</em>
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>

                    <div className="ops-panel" role="tabpanel">
                      <div className="ops-panel-head">
                        <div>
                          <h3>{activeOps?.stage?.label || activeOps?.id}</h3>
                          <p className="muted">
                            {activeOps?.rows.length || 0} desk{(activeOps?.rows.length || 0) === 1 ? '' : 's'}
                            {query.trim() ? ` matching “${query.trim()}”` : ''}
                          </p>
                        </div>
                        <Link to={`/drives/${drive.id}?stage=${activeOps?.id}`}>Open round</Link>
                      </div>
                      {!activeOps?.rows.length ? (
                        <p className="muted">
                          {query.trim()
                            ? 'No desks match that search in this round.'
                            : `No ${peopleNoun(activeOps?.stage).toLowerCase()} set up for this round yet.`}
                        </p>
                      ) : (
                        <div className="table-wrap">
                          <table className="ops-table">
                            <thead>
                              <tr>
                                <th>{peopleNoun(activeOps.stage)}</th>
                                <th>Group</th>
                                <th>Waiting</th>
                                <th>In Progress</th>
                                <th />
                              </tr>
                            </thead>
                            <tbody>
                              {activeOps.rows.map((row) => (
                                <tr key={row.id}>
                                  <td>
                                    <strong>{row.name}</strong>
                                  </td>
                                  <td>{row.group}</td>
                                  <td>{row.waiting}</td>
                                  <td>{row.inProgress}</td>
                                  <td>
                                    <a className="button quiet-link" href={`/gd/${row.token}`}>View Queue</a>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </section>

              <section className="card activity-card">
                <div className="section-head">
                  <h2>Recent Activity</h2>
                </div>
                {activity.length === 0 ? (
                  <p className="muted">Results will appear here as panels mark candidates.</p>
                ) : (
                  <ul className="activity-list">
                    {activity.map((item, index) => (
                      <li key={`${item.at}-${item.name}-${index}`}>
                        <span className="activity-dot" aria-hidden="true" />
                        <div>
                          <p>
                            <strong>{item.name}</strong>
                            {' marked as '}
                            <span className={`pill ${activityTone(item.decision)}`}>{activityVerb(item.decision, item.stage)}</span>
                            {' in '}
                            <Link to={`/drives/${drive.id}?stage=${item.stage}`}>{STAGE_BY_ID[item.stage]?.short || item.stage}</Link>
                          </p>
                          <span className="muted">{formatDate(String(item.at || '').slice(0, 10))}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <details className="fold">
              <summary>Change team password</summary>
              <form className="form-grid" onSubmit={changePassword} style={{ marginTop: 12 }}>
                <label>
                  <span>Current password</span>
                  <input type="password" value={password.current} onChange={(event) => setPassword((p) => ({ ...p, current: event.target.value }))} required />
                </label>
                <label>
                  <span>New password</span>
                  <input type="password" value={password.next} onChange={(event) => setPassword((p) => ({ ...p, next: event.target.value }))} required />
                </label>
                <div className="row"><button type="submit">Update password</button></div>
              </form>
            </details>
          </>
        )}
      </main>

      {setupOpen && (
        <div className="sheet-backdrop" onClick={closeSetup}>
          <form className="sheet stack" onClick={(event) => event.stopPropagation()} onSubmit={createDrive}>
            <div>
              <h2>Set up a drive</h2>
              <p className="muted">Name the college visit. The steps and people come next.</p>
            </div>
            {error && <p className="banner">{error}</p>}
            <div className="form-grid">
              <label>
                <span>College</span>
                <input name="collegeName" value={form.collegeName} onChange={update} required autoFocus />
              </label>
              <label>
                <span>Visit date</span>
                <input type="date" name="visitDate" value={form.visitDate} onChange={update} required />
              </label>
              <label>
                <span>Venue</span>
                <input name="venue" value={form.venue} onChange={update} />
              </label>
              <label>
                <span>Roles</span>
                <input name="roles" value={form.roles} onChange={update} placeholder="Java, Python" />
              </label>
            </div>
            <div className="row">
              <button type="button" onClick={closeSetup}>Cancel</button>
              <button className="primary" type="submit">Continue</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
