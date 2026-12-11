import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, formatDate } from '../api';
import { STAGE_BY_ID, decisionLabel } from '../stages';

function statusInfo(student) {
  const round = STAGE_BY_ID[student.waitingAt]?.short || student.waitingAt || '—';
  if (student.outcome === 'SELECTED') {
    return { tone: 'good', label: 'Selected', detail: 'Offer closed', round: 'Selected' };
  }
  if (student.outcome === 'REJECTED') {
    return { tone: 'bad', label: 'Rejected', detail: `Stopped at ${round}`, round };
  }
  if (student.outcome === 'ON_HOLD') {
    return { tone: 'hold', label: 'On hold', detail: `Holding at ${round}`, round };
  }
  if (student.call === 'IN') {
    return { tone: 'live', label: 'In progress', detail: `Live in ${round}`, round };
  }
  return { tone: 'wait', label: 'Waiting', detail: `Queued for ${round}`, round };
}

function latestEval(student) {
  const list = student.evaluations || [];
  return list.length ? list[list.length - 1] : null;
}

function matchesQuery(student, query) {
  if (!query.trim()) return true;
  const hay = [student.regNo, student.fullName, student.phone, student.branch, student.roleApplied]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(query.trim().toLowerCase());
}

export default function Candidates() {
  const navigate = useNavigate();
  const [drives, setDrives] = useState([]);
  const [driveId, setDriveId] = useState(null);
  const [students, setStudents] = useState([]);
  const [process, setProcess] = useState([]);
  const [collegeName, setCollegeName] = useState('');
  const [meta, setMeta] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [updatedAt, setUpdatedAt] = useState(null);

  function loadDrives() {
    return api('/api/drives').then((data) => {
      const list = data.drives || [];
      setDrives(list);
      setDriveId((current) => {
        if (list.some((item) => item.id === current)) return current;
        const richest = [...list].sort((a, b) => (b.dashboard?.stats?.registered || 0) - (a.dashboard?.stats?.registered || 0))[0];
        return richest?.id ?? list[0]?.id ?? null;
      });
    }).catch((err) => setError(err.message));
  }

  function loadBundle(id) {
    if (!id) return Promise.resolve();
    return api(`/api/drives/${id}`).then((data) => {
      setStudents(data.students || []);
      setProcess(data.drive?.process || []);
      setCollegeName(data.drive?.collegeName || '');
      setMeta([
        formatDate(data.drive?.visitDate),
        data.drive?.venue,
        data.drive?.roles?.join(', '),
      ].filter(Boolean).join(' | '));
      setUpdatedAt(new Date());
      setError('');
    }).catch((err) => setError(err.message));
  }

  useEffect(() => {
    loadDrives();
  }, []);

  useEffect(() => {
    if (!driveId) return undefined;
    loadBundle(driveId);
    const timer = window.setInterval(() => loadBundle(driveId), 4000);
    return () => window.clearInterval(timer);
  }, [driveId]);

  const branches = useMemo(() => {
    const set = new Set();
    for (const student of students) {
      const branch = String(student.branch || '').trim();
      if (branch) set.add(branch);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [students]);

  useEffect(() => {
    if (branchFilter !== 'ALL' && !branches.includes(branchFilter)) {
      setBranchFilter('ALL');
    }
  }, [branches, branchFilter]);

  const branchStudents = useMemo(() => {
    if (branchFilter === 'ALL') return students;
    return students.filter((student) => String(student.branch || '').trim() === branchFilter);
  }, [students, branchFilter]);

  const counts = useMemo(() => {
    const tallies = {
      ALL: branchStudents.length,
      SELECTED: 0,
      REJECTED: 0,
      ON_HOLD: 0,
      LIVE: 0,
    };
    for (const id of process) tallies[id] = 0;
    for (const student of branchStudents) {
      if (student.outcome === 'SELECTED') tallies.SELECTED += 1;
      else if (student.outcome === 'REJECTED') tallies.REJECTED += 1;
      else if (student.outcome === 'ON_HOLD') tallies.ON_HOLD += 1;
      else if (student.waitingAt) tallies[student.waitingAt] = (tallies[student.waitingAt] || 0) + 1;
      if (student.call === 'IN' && student.outcome === 'IN_PROCESS') tallies.LIVE += 1;
    }
    return tallies;
  }, [branchStudents, process]);

  const rows = useMemo(() => {
    return branchStudents
      .filter((student) => matchesQuery(student, query))
      .filter((student) => {
        if (filter === 'ALL') return true;
        if (filter === 'SELECTED') return student.outcome === 'SELECTED';
        if (filter === 'REJECTED') return student.outcome === 'REJECTED';
        if (filter === 'ON_HOLD') return student.outcome === 'ON_HOLD';
        if (filter === 'LIVE') return student.call === 'IN' && student.outcome === 'IN_PROCESS';
        return student.outcome !== 'SELECTED' && student.outcome !== 'REJECTED' && student.waitingAt === filter;
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [branchStudents, query, filter]);

  return (
    <>
      <header className="dash-top">
        <div className="dash-top-left">
          <p className="dash-kicker">Campus recruitment portal</p>
          <h1>Candidates</h1>
          <p className="dash-sub">
            {collegeName || 'Pick a drive'}
            {meta ? ` · ${meta}` : ''}
            {updatedAt ? ` · Live · ${updatedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}
          </p>
        </div>
        <div className="dash-top-right">
          {drives.length > 0 && (
            <label className="drive-pick">
              <span className="sr-only">Drive</span>
              <select
                aria-label="College drive"
                value={driveId ?? ''}
                onChange={(event) => setDriveId(Number(event.target.value))}
              >
                {drives.map((item) => (
                  <option key={item.id} value={item.id}>{item.collegeName}</option>
                ))}
              </select>
            </label>
          )}
          <label className="drive-pick">
            <span className="sr-only">Branch</span>
            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(event) => setBranchFilter(event.target.value)}
            >
              <option value="ALL">All branches</option>
              {branches.map((branch) => (
                <option key={branch} value={branch}>{branch}</option>
              ))}
            </select>
          </label>
          <label className="dash-search">
            <span className="sr-only">Search candidates</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, reg, phone"
            />
          </label>
          {driveId && (
            <Link className="button" to={`/drives/${driveId}`}>Open desk</Link>
          )}
        </div>
      </header>

      <main className="dash-main stack">
        {error && <p className="banner">{error}</p>}
        {!driveId && <p className="muted">No drive yet. Set one up from the dashboard.</p>}

        {driveId && (
          <>
            <section className="stat-grid cand-stat-grid">
              <article className="stat-card">
                <div>
                  <span>Total</span>
                  <strong>{counts.ALL}</strong>
                  <em className="stat-delta">Registered</em>
                </div>
              </article>
              <article className="stat-card">
                <div>
                  <span>In process</span>
                  <strong>{branchStudents.filter((s) => s.outcome === 'IN_PROCESS').length}</strong>
                  <em className="stat-delta up">{counts.LIVE} live now</em>
                </div>
              </article>
              <article className="stat-card">
                <div>
                  <span>Selected</span>
                  <strong>{counts.SELECTED}</strong>
                  <em className="stat-delta up">Offers</em>
                </div>
              </article>
              <article className="stat-card">
                <div>
                  <span>Rejected</span>
                  <strong>{counts.REJECTED}</strong>
                  <em className="stat-delta">Stopped</em>
                </div>
              </article>
            </section>

            <section className="card live-card">
              <div className="section-head">
                <h2>Live roster</h2>
                <span className="ops-summary">{rows.length} shown · updates every few seconds</span>
              </div>

              <div className="cand-filters" role="tablist" aria-label="Candidate status">
                {[
                  { id: 'ALL', label: 'All', count: counts.ALL },
                  { id: 'LIVE', label: 'In progress', count: counts.LIVE },
                  ...process.map((id) => ({
                    id,
                    label: STAGE_BY_ID[id]?.short || id,
                    count: counts[id] || 0,
                  })),
                  { id: 'ON_HOLD', label: 'On hold', count: counts.ON_HOLD },
                  { id: 'SELECTED', label: 'Selected', count: counts.SELECTED },
                  { id: 'REJECTED', label: 'Rejected', count: counts.REJECTED },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === item.id}
                    className={`cand-filter${filter === item.id ? ' active' : ''}`}
                    onClick={() => setFilter(item.id)}
                  >
                    <strong>{item.label}</strong>
                    <span>{item.count}</span>
                  </button>
                ))}
              </div>

              {rows.length === 0 ? (
                <p className="muted">No candidates match this filter.</p>
              ) : (
                <div className="table-wrap">
                  <table className="ops-table cand-table">
                    <thead>
                      <tr>
                        <th>Reg</th>
                        <th>Candidate</th>
                        <th>Branch</th>
                        <th>Round</th>
                        <th>Status</th>
                        <th>Desk</th>
                        <th>Latest result</th>
                        <th>Path</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((student) => {
                        const status = statusInfo(student);
                        const last = latestEval(student);
                        const desk = student.desk;
                        const group = student.group;
                        return (
                          <tr
                            key={student.id}
                            className="cand-row"
                            tabIndex={0}
                            onClick={() => navigate(`/candidates/${student.id}`)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                navigate(`/candidates/${student.id}`);
                              }
                            }}
                          >
                            <td><code className="cand-reg">{student.regNo}</code></td>
                            <td>
                              <strong>{student.fullName}</strong>
                              <span className="cand-sub muted">
                                {[student.roleApplied, student.phone].filter(Boolean).join(' · ')}
                              </span>
                            </td>
                            <td>{student.branch || '—'}</td>
                            <td>
                              <Link
                                to={`/drives/${driveId}?stage=${student.waitingAt || 'SETUP'}`}
                                onClick={(event) => event.stopPropagation()}
                              >
                                {status.round}
                              </Link>
                              {(desk?.group || group?.letter) && (
                                <span className="cand-sub muted">Group {desk?.group || group.letter}</span>
                              )}
                            </td>
                            <td>
                              <span className={`pill ${status.tone === 'live' ? 'hold' : status.tone === 'wait' ? '' : status.tone}`}>
                                {status.label}
                              </span>
                              <span className="cand-sub muted">{status.detail}</span>
                            </td>
                            <td>
                              {desk?.name ? (
                                <>
                                  <strong>{desk.name}</strong>
                                  <span className="cand-sub muted">
                                    {desk.role}
                                    {desk.group ? ` · Group ${desk.group}` : ''}
                                  </span>
                                </>
                              ) : group?.moderator ? (
                                <>
                                  <strong>{group.moderator}</strong>
                                  <span className="cand-sub muted">
                                    GD moderator · Group {group.letter}
                                  </span>
                                </>
                              ) : (
                                <span className="muted">Unassigned</span>
                              )}
                            </td>
                            <td>
                              {last ? (
                                <>
                                  <span className={`pill ${last.decision === 'NOT_CLEARED' ? 'bad' : last.decision === 'ON_HOLD' ? 'hold' : last.decision === 'CLEARED' || last.decision === 'SELECTED' ? 'good' : ''}`}>
                                    {decisionLabel(last.decision, last.stage)}
                                  </span>
                                  <span className="cand-sub muted">
                                    {STAGE_BY_ID[last.stage]?.short || last.stage}
                                    {last.panelist ? ` · ${last.panelist}` : ''}
                                  </span>
                                </>
                              ) : (
                                <span className="muted">Not marked yet</span>
                              )}
                            </td>
                            <td>
                              <ol className="journey cand-journey">
                                {process.map((id) => {
                                  const evaluation = student.evaluations.find((item) => item.stage === id);
                                  let className = 'ahead';
                                  if (evaluation?.decision === 'NOT_CLEARED') className = 'stop';
                                  else if (evaluation?.decision === 'ON_HOLD') className = 'hold';
                                  else if (evaluation) className = 'done';
                                  else if (student.waitingAt === id) className = 'now';
                                  return (
                                    <li key={id} className={className}>
                                      {STAGE_BY_ID[id]?.short || id}
                                    </li>
                                  );
                                })}
                              </ol>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}
