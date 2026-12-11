import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatDate } from '../api';
import { useAuth } from '../App';

export default function VolunteerHome() {
  const { user } = useAuth();
  const [drive, setDrive] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    api('/api/drives')
      .then((data) => {
        if (!live) return;
        const list = data.drives || [];
        const mine = list.find((item) => item.id === user?.driveId) || list[0] || null;
        setDrive(mine);
      })
      .catch((err) => {
        if (live) setError(err.message);
      });
    return () => { live = false; };
  }, [user?.driveId]);

  return (
    <>
      <header className="dash-top">
        <div className="dash-top-left">
          <p className="dash-kicker">Volunteer</p>
          <h1>{user?.name || 'Volunteer'}</h1>
          <p className="dash-sub">
            Floor support for {drive?.collegeName || 'this drive'}
            {drive?.visitDate ? ` · ${formatDate(drive.visitDate)}` : ''}
          </p>
        </div>
      </header>

      <main className="dash-main stack">
        {error && <p className="banner">{error}</p>}

        <section className="card stack">
          <div className="section-head">
            <h2>Help on the floor</h2>
          </div>
          <p className="muted">
            Use these links to register students and help them check which round they are in.
            Volunteers cannot mark interview results.
          </p>
          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            {drive && (
              <Link className="button primary" to={`/join/${drive.id}`} target="_blank" rel="noreferrer">
                Student registration
              </Link>
            )}
            <Link className="button" to="/status" target="_blank" rel="noreferrer">
              Check candidate status
            </Link>
          </div>
        </section>

        {drive && (
          <section className="stat-grid">
            <article className="stat-card">
              <div>
                <span>Registered</span>
                <strong>{drive.counts?.registered || drive.dashboard?.stats?.registered || 0}</strong>
              </div>
            </article>
            <article className="stat-card">
              <div>
                <span>In process</span>
                <strong>{drive.dashboard?.stats?.pending || 0}</strong>
              </div>
            </article>
            <article className="stat-card">
              <div>
                <span>Selected</span>
                <strong>{drive.counts?.selected || drive.dashboard?.stats?.selected || 0}</strong>
              </div>
            </article>
          </section>
        )}
      </main>
    </>
  );
}
