import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatDate } from '../api';
import { useAuth } from '../App';
import { STAGE_BY_ID, decisionLabel } from '../stages';

function decisionTone(decision) {
  if (decision === 'SELECTED' || decision === 'CLEARED') return 'good';
  if (decision === 'NOT_CLEARED') return 'bad';
  if (decision === 'ON_HOLD') return 'hold';
  return '';
}

export default function DeskHome() {
  const { user } = useAuth();
  const [desk, setDesk] = useState(null);
  const [error, setError] = useState('');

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

  const round = STAGE_BY_ID[desk?.round];
  const stats = desk?.stats || {
    assigned: 0, waiting: 0, inProgress: 0, passed: 0, failed: 0, hold: 0, evaluated: 0,
  };
  const passLabel = desk?.round === 'GD' ? 'Cleared' : 'Recommended';
  const failLabel = desk?.round === 'GD' ? 'Not cleared' : 'Not recommended';

  const live = useMemo(() => {
    const students = desk?.students || [];
    const stage = desk?.round;
    return students
      .filter((student) => {
        const result = student.evaluations?.find((item) => item.stage === stage);
        return !result && student.call === 'IN';
      })
      .slice(0, 6);
  }, [desk]);

  if (!desk && !error) {
    return <main className="dash-main"><p className="muted">Loading your desk…</p></main>;
  }

  if (error && !desk) {
    return (
      <main className="dash-main stack">
        <p className="banner">{error}</p>
        <p className="muted">Ask Admin to link this login to a GD or interview desk.</p>
      </main>
    );
  }

  return (
    <>
      <header className="dash-top">
        <div className="dash-top-left">
          <p className="dash-kicker">{round?.label || desk.round} desk</p>
          <h1>{desk.moderator?.name || user?.name}</h1>
          <p className="dash-sub">
            {desk.drive?.collegeName}
            {desk.drive?.visitDate ? ` · ${formatDate(desk.drive.visitDate)}` : ''}
            {desk.moderator?.team ? ` · Team · ${desk.moderator.team}` : ''}
            {' · Only your assigned candidates'}
          </p>
        </div>
        <div className="dash-top-right">
          <Link className="button primary" to={`/gd/${desk.token}`}>Open my queue</Link>
        </div>
      </header>

      <main className="dash-main stack">
        {error && <p className="banner">{error}</p>}

        <section className="stat-grid">
          <article className="stat-card">
            <div>
              <span>Assigned to you</span>
              <strong>{stats.assigned}</strong>
              <em className="stat-delta">Your roster</em>
            </div>
          </article>
          <article className="stat-card">
            <div>
              <span>Waiting</span>
              <strong>{stats.waiting}</strong>
              <em className="stat-delta up">{stats.inProgress} in progress</em>
            </div>
          </article>
          <article className="stat-card">
            <div>
              <span>{passLabel}</span>
              <strong>{stats.passed}</strong>
              <em className="stat-delta up">{stats.evaluated} evaluated</em>
            </div>
          </article>
          <article className="stat-card">
            <div>
              <span>{failLabel}</span>
              <strong>{stats.failed}</strong>
              <em className="stat-delta">{stats.hold} on hold</em>
            </div>
          </article>
        </section>

        <div className="dash-split">
          <section className="card live-card">
            <div className="section-head">
              <h2>Live on your desk</h2>
              <span className="ops-summary">{stats.inProgress} in progress · {stats.waiting} waiting</span>
            </div>
            {live.length === 0 ? (
              <p className="muted">No interview in progress on your desk right now.</p>
            ) : (
              <div className="table-wrap">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>Candidate</th>
                      <th>Reg</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {live.map((student) => (
                      <tr key={student.id}>
                        <td><strong>{student.fullName}</strong></td>
                        <td><code className="cand-reg">{student.regNo}</code></td>
                        <td><span className="pill hold">In progress</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="row" style={{ marginTop: 14 }}>
              <Link className="button primary" to={`/gd/${desk.token}`}>Continue evaluations</Link>
            </div>
          </section>

          <section className="card activity-card">
            <div className="section-head">
              <h2>Your recent marks</h2>
            </div>
            {(desk.recent || []).length === 0 ? (
              <p className="muted">Your decisions will appear here as you mark candidates.</p>
            ) : (
              <ul className="activity-list">
                {desk.recent.map((item) => (
                  <li key={`${item.studentId}-${item.at}`}>
                    <span className="activity-dot" aria-hidden="true" />
                    <div>
                      <p>
                        <strong>{item.name}</strong>
                        {' marked as '}
                        <span className={`pill ${decisionTone(item.decision)}`}>
                          {decisionLabel(item.decision, desk.round).toUpperCase()}
                        </span>
                      </p>
                      <span className="muted">{formatDate(String(item.at || '').slice(0, 10))}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
