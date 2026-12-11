import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Header } from '../App';
import { api } from '../api';

export default function Status() {
  const [params] = useSearchParams();
  const [form, setForm] = useState({ regNo: params.get('reg') || '', phone: '' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function check(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await api('/api/public/status', { method: 'POST', body: form }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Header />
      <main className="wrap">
        <section className="card cover-card stack" style={{ margin: '0 auto' }}>
          <h1>Where am I in the drive?</h1>
          <p className="lede">Use the registration number from the desk and the phone number you registered with.</p>
          <form className="stack" onSubmit={check}>
            <label>
              <span>Registration number</span>
              <input value={form.regNo} onChange={(event) => setForm((current) => ({ ...current, regNo: event.target.value }))} placeholder="CD-1-001" required />
            </label>
            <label>
              <span>Phone</span>
              <input value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} inputMode="tel" required />
            </label>
            {error && <p className="banner">{error}</p>}
            <button className="primary" type="submit" disabled={busy}>Check</button>
          </form>
          {result && (
            <div className="stack">
              <p className="muted">{result.collegeName} · {result.regNo}</p>
              <h2>{result.headline}</h2>
              <p>{result.fullName}, {result.detail}</p>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
