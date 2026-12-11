import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, formatDate } from '../api';
import { YEARS } from '../stages';
import Brand from '../components/Brand';

export default function Join() {
  const { driveId } = useParams();
  const [drive, setDrive] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ fullName: '', phone: '', email: '', branch: '', year: '', roleApplied: '' });
  const [otherRole, setOtherRole] = useState('');
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/api/public/drives/${driveId}`)
      .then((data) => setDrive(data.drive))
      .catch((err) => setError(err.message));
  }, [driveId]);

  function update(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function register(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const roleApplied = form.roleApplied === 'Other' ? otherRole : form.roleApplied;
    try {
      const result = await api(`/api/public/drives/${driveId}/register`, {
        method: 'POST',
        body: { ...form, roleApplied },
      });
      setDone(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!drive && !error) return <main className="wrap"><p className="muted">Loading…</p></main>;

  return (
    <main className="wrap">
      <section className="card cover-card stack" style={{ margin: '0 auto' }}>
        <Brand to={null} as="div" variant="full" />
        {drive && (
          <>
            <h1>{drive.collegeName}</h1>
            <p className="muted">{formatDate(drive.visitDate)}{drive.venue ? ` · ${drive.venue}` : ''}</p>
          </>
        )}
        {done ? (
          <div className="stack">
            <p className="ok">You are registered, {done.fullName}.</p>
            <div>
              <p className="muted">Keep this registration number.</p>
              <p className="reg-number">{done.regNo}</p>
            </div>
            <Link className="button primary" to={`/status?reg=${encodeURIComponent(done.regNo)}`}>Check your round later</Link>
          </div>
        ) : (
          <form className="stack" onSubmit={register}>
            <p className="lede">Register for this campus drive. You will start with the group discussion.</p>
            <label>
              <span>Full name</span>
              <input name="fullName" value={form.fullName} onChange={update} required />
            </label>
            <label>
              <span>Phone</span>
              <input name="phone" value={form.phone} onChange={update} required inputMode="tel" />
            </label>
            <label>
              <span>Email</span>
              <input name="email" value={form.email} onChange={update} />
            </label>
            <label>
              <span>Branch</span>
              <input name="branch" value={form.branch} onChange={update} />
            </label>
            <label>
              <span>Year</span>
              <select name="year" value={form.year} onChange={update}>
                <option value="">Year</option>
                {YEARS.map((year) => <option key={year}>{year}</option>)}
              </select>
            </label>
            {drive?.roles?.length ? (
              <>
                <label>
                  <span>Role</span>
                  <select name="roleApplied" value={form.roleApplied} onChange={update}>
                    <option value="">Role</option>
                    {drive.roles.map((role) => <option key={role}>{role}</option>)}
                    <option>Other</option>
                  </select>
                </label>
                {form.roleApplied === 'Other' && (
                  <label>
                    <span>Other role</span>
                    <input value={otherRole} onChange={(event) => setOtherRole(event.target.value)} />
                  </label>
                )}
              </>
            ) : (
              <label>
                <span>Role</span>
                <input name="roleApplied" value={form.roleApplied} onChange={update} />
              </label>
            )}
            {error && <p className="banner">{error}</p>}
            <button className="primary" type="submit" disabled={busy}>Register</button>
          </form>
        )}
      </section>
    </main>
  );
}
