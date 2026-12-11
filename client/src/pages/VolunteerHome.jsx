import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatDate } from '../api';
import { useAuth } from '../App';
import { STAGE_BY_ID, decisionLabel } from '../stages';

function toneFor(decision) {
  if (decision === 'CLEARED' || decision === 'SELECTED') return 'good';
  if (decision === 'NOT_CLEARED') return 'bad';
  if (decision === 'ON_HOLD') return 'hold';
  return '';
}

function resultChip(stage, result) {
  if (!result) return <span className="muted">—</span>;
  return (
    <span className={`pill ${toneFor(result.decision)}`}>
      {STAGE_BY_ID[stage]?.short || stage}: {decisionLabel(result.decision, stage)}
    </span>
  );
}

export default function VolunteerHome() {
  const { user } = useAuth();
  const [desk, setDesk] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [query, setQuery] = useState('');

  function load() {
    return api('/api/me/desk')
      .then(setDesk)
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 4000);
    return () => window.clearInterval(timer);
  }, []);

  const students = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (desk?.students || []).filter((student) => {
      if (filter === 'GD_CLEAR' && student.gdResult?.decision !== 'CLEARED') return false;
      if (filter === 'GD_OUT' && student.gdResult?.decision !== 'NOT_CLEARED') return false;
      if (filter === 'GD_HOLD' && student.gdResult?.decision !== 'ON_HOLD') return false;
      if (filter === 'GD_WAIT' && student.gdResult) return false;
      if (filter === 'L1_CLEAR' && student.l1Result?.decision !== 'CLEARED') return false;
      if (filter === 'L1_OUT' && student.l1Result?.decision !== 'NOT_CLEARED') return false;
      if (filter === 'L1_WAIT' && !(student.gdResult?.decision === 'CLEARED' && !student.l1Result)) return false;
      if (filter === 'L2_CLEAR' && student.l2Result?.decision !== 'CLEARED') return false;
      if (filter === 'L2_OUT' && student.l2Result?.decision !== 'NOT_CLEARED') return false;
      if (filter === 'L2_WAIT' && !(student.l1Result?.decision === 'CLEARED' && !student.l2Result)) return false;
      if (filter === 'MGR_CLEAR' && student.managerialResult?.decision !== 'CLEARED') return false;
      if (filter === 'MGR_OUT' && student.managerialResult?.decision !== 'NOT_CLEARED') return false;
      if (!q) return true;
      return (
        student.fullName.toLowerCase().includes(q)
        || String(student.regNo || '').toLowerCase().includes(q)
        || String(student.phone || '').includes(q)
      );
    });
  }, [desk, filter, query]);

  if (!desk && !error) {
    return <main className="dash-main"><p className="muted">Loading your team…</p></main>;
  }

  if (error && !desk) {
    return (
      <main className="dash-main stack">
        <p className="banner">{error}</p>
        <p className="muted">Ask Admin to link this volunteer to a GD team in Settings.</p>
      </main>
    );
  }

  const stats = desk.stats || {};

  return (
    <>
      <header className="dash-top">
        <div className="dash-top-left">
          <p className="dash-kicker">Volunteer · Team {desk.team?.name}</p>
          <h1>{user?.name || 'Volunteer'}</h1>
          <p className="dash-sub">
            {desk.drive?.collegeName}
            {desk.drive?.visitDate ? ` · ${formatDate(desk.drive.visitDate)}` : ''}
            {desk.team?.l1Interviewers?.length
              ? ` · L1: ${desk.team.l1Interviewers.join(', ')}`
              : ''}
            {' · Results only — tell students what the panel decided'}
          </p>
        </div>
        <div className="dash-top-right">
          <Link className="button" to="/status" target="_blank" rel="noreferrer">Status check</Link>
        </div>
      </header>

      <main className="dash-main stack">
        {error && <p className="banner">{error}</p>}

        <section className="stat-grid">
          <article className="stat-card"><div><span>On your team</span><strong>{stats.assigned || 0}</strong></div></article>
          <article className="stat-card"><div><span>GD cleared</span><strong>{stats.gdCleared || 0}</strong></div></article>
          <article className="stat-card"><div><span>L1 cleared</span><strong>{stats.l1Cleared || 0}</strong></div></article>
          <article className="stat-card"><div><span>L2 cleared</span><strong>{stats.l2Cleared || 0}</strong></div></article>
        </section>

        <section className="card live-card stack">
          <div className="section-head">
            <h2>Team results</h2>
            <span className="ops-summary">Updates when moderators mark GD or L1</span>
          </div>

          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <label className="drive-pick">
              <span className="sr-only">Filter</span>
              <select value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value="ALL">All students</option>
                <option value="GD_WAIT">GD not marked yet</option>
                <option value="GD_CLEAR">GD cleared</option>
                <option value="GD_OUT">GD not cleared</option>
                <option value="GD_HOLD">GD on hold</option>
                <option value="L1_WAIT">Waiting for L1 result</option>
                <option value="L1_CLEAR">L1 cleared</option>
                <option value="L1_OUT">L1 not cleared</option>
                <option value="L2_WAIT">Waiting for L2 result</option>
                <option value="L2_CLEAR">L2 cleared</option>
                <option value="L2_OUT">L2 not cleared</option>
                <option value="MGR_CLEAR">Managerial cleared</option>
                <option value="MGR_OUT">Managerial not cleared</option>
              </select>
            </label>
            <label className="drive-pick" style={{ flex: 1, minWidth: 180 }}>
              <span className="sr-only">Search</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search name, reg no, phone"
              />
            </label>
          </div>

          {students.length === 0 ? (
            <p className="muted">
              {stats.assigned
                ? 'No students match this filter.'
                : 'No students are in this GD team yet.'}
            </p>
          ) : (
            <div className="table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Student</th>
                    <th>Appearing for</th>
                    <th>GD</th>
                    <th>L1</th>
                    <th>L2</th>
                    <th>Managerial</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((student) => (
                    <tr key={student.id}>
                      <td>{student.serial}</td>
                      <td>
                        <div className="ops-person">
                          <strong>{student.fullName}</strong>
                          <span className="muted">{student.regNo} · {student.phone}</span>
                        </div>
                      </td>
                      <td>
                        <span className="muted">
                          {student.waitingAt
                            ? (STAGE_BY_ID[student.waitingAt]?.label || student.waitingAt)
                            : student.outcome}
                        </span>
                      </td>
                      <td>{resultChip('GD', student.gdResult)}</td>
                      <td>{resultChip('L1', student.l1Result)}</td>
                      <td>{resultChip('L2', student.l2Result)}</td>
                      <td>{resultChip('MANAGERIAL', student.managerialResult)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
