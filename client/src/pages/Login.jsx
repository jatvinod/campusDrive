import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';

const STEPS = [
  'Student onboarding',
  'Group discussion',
  'L1 interview',
  'L2 interview',
  'Managerial discussion',
  'HR discussion',
];

export default function Login() {
  const navigate = useNavigate();
  const { user, setUser } = useAuth();
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [hint, setHint] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/api/login-hint').then((data) => setHint(data.defaultVisible)).catch(() => {});
  }, []);

  function homeFor() {
    return '/';
  }

  useEffect(() => {
    if (user) navigate(homeFor());
  }, [user, navigate]);

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/login', { method: 'POST', body: { login: loginName, password } });
      setUser(data.user || null);
      navigate(homeFor());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <section className="login-story">
        <div className="login-brand">
          <span>CD</span>
          <div><strong>Campus Drive</strong><small>Company desk</small></div>
        </div>
        <div className="story-copy">
          <p className="story-eyebrow">Campus visit</p>
          <h1>Run the college visit in one place.</h1>
          <p>Register students, then take them through group discussion, two interviews, the managerial discussion, and HR.</p>
          <div className="story-points">
            {STEPS.map((step, index) => <span key={step}><i>{index + 1}</i>{step}</span>)}
          </div>
        </div>
      </section>
      <section className="login-panel">
        <form className="login-card stack" onSubmit={onSubmit}>
          <h2>Sign in</h2>
          <label>
            <span>Login</span>
            <input
              value={loginName}
              onChange={(event) => setLoginName(event.target.value)}
              placeholder="Leave blank for admin team password"
              autoComplete="username"
            />
          </label>
          <label>
            <span>Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {hint && !loginName && <p className="muted">Admin team password starts as <strong>campus</strong>. GD and interview desks use their login with password <strong>campus123</strong>.</p>}
          {!!loginName && <p className="muted">Desk logins (GD / L1 / L2 / HR) use password <strong>campus123</strong> unless Admin reset it.</p>}
          {error && <p className="banner">{error}</p>}
          <button className="primary" type="submit" disabled={busy}>Sign in</button>
        </form>
      </section>
    </div>
  );
}
