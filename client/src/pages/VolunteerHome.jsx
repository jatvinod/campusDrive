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
  const [busyId, setBusyId] = useState(null);
  const [filter, setFilter] = useState('ALL');
  const [query, setQuery] = useState('');

  function load() {
    return api('/api/me/desk')
      .then(setDesk)
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 5000);
    return () => window.clearInterval(timer);
  }, []);

  async function setCall(studentId, status) {
    setBusyId(studentId);
    setError('');
    try {
      const data = await api(`/api/me/desk/students/${studentId}/call`, {
        method: 'POST',
        body: { status },
      });
      setDesk(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  const students = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (desk?.students || []).filter((student) => {
      if (filter === 'WAITING' && student.call) return false;
      if (filter === 'IN' && student.call !== 'IN') return false;
      if (filter === 'ABSENT' && student.call !== 'ABSENT') return false;
      if (filter === 'DONE' && student.call !== 'DONE') return false;
      if (filter === 'GD_CLEAR' && student.gdResult?.decision !== 'CLEARED') return false;
      if (filter === 'L1_CLEAR' && student.l1Result?.decision !== 'CLEARED') return false;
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
            {' · Call students in and tell them their results'}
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
          <article className="stat-card"><div><span>To call</span><strong>{stats.waiting || 0}</strong></div></article>
          <article className="stat-card"><div><span>With you now</span><strong>{stats.inProgress || 0}</strong></div></article>
          <article className="stat-card"><div><span>Told result</span><strong>{stats.informed || 0}</strong></div></article>
        </section>

        <section className="card live-card stack">
          <div className="section-head">
            <h2>Team roster</h2>
            <span className="ops-summary">
              GD cleared {stats.gdCleared || 0} · L1 cleared {stats.l1Cleared || 0}
            </span>
          </div>

          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <label className="drive-pick">
              <span className="sr-only">Filter</span>
              <select value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value="ALL">All students</option>
                <option value="WAITING">Not called yet</option>
                <option value="IN">Called in</option>
                <option value="ABSENT">Absent</option>
                <option value="DONE">Result told</option>
                <option value="GD_CLEAR">GD cleared</option>
                <option value="L1_CLEAR">L1 cleared</option>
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
                : 'No students are in this GD team yet. Admin should finish GD team assignment.'}
            </p>
          ) : (
            <div className="table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Student</th>
                    <th>Now</th>
                    <th>Results</th>
                    <th>Volunteer</th>
                    <th />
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
                            ? `Waiting at ${STAGE_BY_ID[student.waitingAt]?.short || student.waitingAt}`
                            : student.outcome}
                        </span>
                      </td>
                      <td>
                        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                          {resultChip('GD', student.gdResult)}
                          {resultChip('L1', student.l1Result)}
                          {(student.laterResults || []).map((item) => (
                            <span key={item.stage} className={`pill ${toneFor(item.decision)}`}>
                              {STAGE_BY_ID[item.stage]?.short || item.stage}: {decisionLabel(item.decision, item.stage)}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        {!student.call && <span className="muted">—</span>}
                        {student.call === 'IN' && <span className="pill hold">In</span>}
                        {student.call === 'ABSENT' && <span className="pill bad">Absent</span>}
                        {student.call === 'DONE' && <span className="pill good">Told</span>}
                      </td>
                      <td className="user-row-actions">
                        {student.call !== 'IN' && (
                          <button
                            type="button"
                            className="button quiet-link"
                            disabled={busyId === student.id}
                            onClick={() => setCall(student.id, 'IN')}
                          >
                            {student.call === 'ABSENT' || student.call === 'DONE' ? 'Call again' : 'Call in'}
                          </button>
                        )}
                        {student.call === 'IN' && (
                          <button
                            type="button"
                            className="button quiet-link"
                            disabled={busyId === student.id}
                            onClick={() => setCall(student.id, 'DONE')}
                          >
                            Told result
                          </button>
                        )}
                        {student.call !== 'ABSENT' && (
                          <button
                            type="button"
                            className="button quiet-link"
                            disabled={busyId === student.id}
                            onClick={() => setCall(student.id, 'ABSENT')}
                          >
                            Absent
                          </button>
                        )}
                        {!!student.call && (
                          <button
                            type="button"
                            className="button quiet-link"
                            disabled={busyId === student.id}
                            onClick={() => setCall(student.id, '')}
                          >
                            Clear
                          </button>
                        )}
                      </td>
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
