import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import { ROLE_CATALOG } from '../roles';

const ROLE_SECTION_COPY = {
  ADMIN: 'Full company access',
  GD_MODERATOR: 'Group discussion desks',
  L1_INTERVIEWER: 'Technical round 1',
  L2_INTERVIEWER: 'Technical round 2',
  MANAGERIAL_INTERVIEWER: 'Managerial discussions',
  HR: 'Closing conversations',
  VOLUNTEER: 'One GD/L1 team — see results and tell students',
};

const emptyForm = {
  name: '',
  login: '',
  password: '',
  role: 'VOLUNTEER',
  driveId: '',
  teamGdId: '',
};

export default function Users({ mode = 'users' } = {}) {
  const { user: me, loading: authLoading, setUser } = useAuth();
  const navigate = useNavigate();
  const isSettings = mode === 'settings';
  const [roles, setRoles] = useState([]);
  const [users, setUsers] = useState([]);
  const [drives, setDrives] = useState([]);
  const [gdTeams, setGdTeams] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [password, setPassword] = useState({ current: '', next: '' });
  const [backup, setBackup] = useState({
    enabled: false,
    hasWebhook: false,
    webhookHint: '',
    intervalMinutes: 20,
    slackWebhookUrl: '',
  });
  const [backupNote, setBackupNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('ALL');

  function loadTeams(driveId) {
    if (!driveId) {
      setGdTeams([]);
      return Promise.resolve([]);
    }
    return api(`/api/drives/${driveId}/gd-teams`)
      .then((data) => {
        const teams = data.teams || [];
        setGdTeams(teams);
        return teams;
      });
  }

  function load() {
    const tasks = [
      api('/api/roles'),
      api('/api/users'),
      api('/api/drives'),
    ];
    if (isSettings) tasks.push(api('/api/settings/backup'));
    return Promise.all(tasks).then(async ([roleData, userData, driveData, backupData]) => {
      setRoles(roleData.roles || []);
      setUsers(userData.users || []);
      setDrives(driveData.drives || []);
      if (backupData) {
        setBackup((current) => ({
          ...current,
          enabled: Boolean(backupData.enabled),
          hasWebhook: Boolean(backupData.hasWebhook),
          webhookHint: backupData.webhookHint || '',
          intervalMinutes: backupData.intervalMinutes || 20,
        }));
      }
      const volunteerDriveId = (userData.users || []).find((item) => item.role === 'VOLUNTEER' && item.driveId)?.driveId
        || driveData.drives?.[0]?.id
        || null;
      if (volunteerDriveId) await loadTeams(volunteerDriveId);
    }).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (form.role !== 'VOLUNTEER' || !form.driveId) return undefined;
    let live = true;
    loadTeams(form.driveId).catch((err) => {
      if (live) setError(err.message);
    });
    return () => { live = false; };
  }, [form.role, form.driveId]);

  useEffect(() => {
    if (me?.role === 'ADMIN') load();
  }, [me?.role, isSettings]);

  if (authLoading) return <main className="dash-main"><p className="muted">Loading…</p></main>;
  if (!me || me.role !== 'ADMIN') return <Navigate to="/" replace />;

  function update(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function createUser(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await api('/api/users', {
        method: 'POST',
        body: {
          ...form,
          driveId: form.role === 'ADMIN' ? null : Number(form.driveId || 0) || null,
          teamGdId: form.role === 'VOLUNTEER' ? Number(form.teamGdId || 0) || null : null,
        },
      });
      const person = created.user || created;
      if (person?.role !== 'ADMIN' && (person?.login || form.login)) {
        const shared = person.sharedPassword || form.password || 'campus123';
        window.alert(`${person.name || form.name}\nLogin: ${person.login || form.login}\nPassword: ${shared}`);
      }
      setForm(emptyForm);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/password', { method: 'POST', body: password });
      setPassword({ current: '', next: '' });
      setUser?.(null);
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function saveBackup(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setBackupNote('');
    try {
      const data = await api('/api/settings/backup', {
        method: 'PUT',
        body: {
          enabled: backup.enabled,
          slackWebhookUrl: backup.slackWebhookUrl,
        },
      });
      setBackup((current) => ({
        ...current,
        enabled: Boolean(data.enabled),
        slackWebhookUrl: '',
        hasWebhook: Boolean(data.hasWebhook),
        webhookHint: data.webhookHint || '',
        intervalMinutes: data.intervalMinutes || 20,
      }));
      setBackupNote(
        data.enabled
          ? (data.hasWebhook
            ? 'Backups on — file + Slack every 20 minutes.'
            : 'Backups on — file snapshots every 20 minutes (add Slack webhook to also post).')
          : 'Automatic backups are stopped. Use “Run backup now” only when you need one.',
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function runBackupNow() {
    setBusy(true);
    setError('');
    setBackupNote('');
    try {
      const data = await api('/api/settings/backup/run', { method: 'POST', body: {} });
      const slack = data.summary?.slack;
      const selected = (data.summary?.drives || []).reduce((n, d) => n + (d.selected || 0), 0);
      setBackupNote(
        slack?.sent
          ? `Backup saved and Slack updated (${selected} selected).`
          : slack?.error
            ? `Backup saved (${selected} selected). Slack: ${slack.error}`
            : `Backup saved (${selected} selected). Add a Slack webhook to also post digests.`,
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeUser(user) {
    const role = ROLE_CATALOG.find((item) => item.id === user.role)?.label || user.role;
    if (!window.confirm(`Delete ${user.name} (${role})?\n\nThis removes their user access. Desk links already shared stay until you change Setup.`)) {
      return;
    }
    setError('');
    try {
      await api(`/api/users/${user.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function resetPassword(user) {
    const suggested = user.sharedPassword || user.initialPassword || 'campus123';
    const next = window.prompt(
      `Set a friendly password for ${user.name}.\n\nThis stays visible here so you can email it and reuse it later.`,
      suggested,
    );
    if (next == null) return;
    const password = String(next).trim();
    if (password.length < 6) {
      setError('Use at least 6 characters for the password');
      return;
    }
    setError('');
    try {
      const data = await api(`/api/users/${user.id}/reset-password`, {
        method: 'POST',
        body: { password },
      });
      const login = data.login || user.login || '';
      const shared = data.temporaryPassword || password;
      window.alert(`${user.name}\nLogin: ${login}\nPassword: ${shared}`);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function assignTeam(user, teamGdId) {
    setError('');
    try {
      await api(`/api/users/${user.id}`, {
        method: 'PATCH',
        body: { teamGdId: Number(teamGdId) },
      });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function copyCreds(user) {
    const login = user.login || '';
    const shared = user.sharedPassword || user.initialPassword || 'campus123';
    const text = `${user.name}\nLogin: ${login}\nPassword: ${shared}\nPortal: ${window.location.origin}`;
    try {
      await navigator.clipboard.writeText(text);
      window.alert(`Copied for ${user.name}`);
    } catch {
      window.prompt('Copy these credentials:', text);
    }
  }

  const visible = users.filter((user) => filter === 'ALL' || user.role === filter);
  const roleSections = useMemo(() => {
    return ROLE_CATALOG
      .map((role) => ({
        role,
        people: visible
          .filter((user) => user.role === role.id)
          .sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .filter((section) => section.people.length > 0);
  }, [visible]);
  const needsDrive = form.role !== 'ADMIN';
  const needsPassword = form.role === 'ADMIN' || form.role === 'HR' || form.role === 'VOLUNTEER';

  return (
    <>
      <header className="dash-top">
        <div className="dash-top-left">
          <p className="dash-kicker">Campus recruitment portal</p>
          <h1>{isSettings ? 'Settings' : 'User management'}</h1>
          <p className="dash-sub">
            Set a friendly password per person, copy it for email, and it stays visible here for later.
          </p>
        </div>
        <div className="dash-top-right">
          <Link className="button" to="/">Dashboard</Link>
        </div>
      </header>

      <main className="dash-main stack">
        {error && <p className="banner">{error}</p>}

        {isSettings && (
          <>
            <section className="card stack">
              <div className="section-head">
                <h2>Drive-day backups</h2>
              </div>
              <p className="muted">
                When enabled, every {backup.intervalMinutes || 20} minutes the server saves a SQLite + CSV snapshot under
                {' '}<code>data/backups</code> and can post selected candidates to Slack.
              </p>
              <form className="form-grid" onSubmit={saveBackup}>
                <label className="full" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(backup.enabled)}
                    onChange={(event) => setBackup((current) => ({ ...current, enabled: event.target.checked }))}
                  />
                  <span>Run automatic backups every {backup.intervalMinutes || 20} minutes</span>
                </label>
                <label className="full">
                  <span>Slack incoming webhook URL</span>
                  <input
                    type="url"
                    value={backup.slackWebhookUrl}
                    onChange={(event) => setBackup((current) => ({ ...current, slackWebhookUrl: event.target.value }))}
                    placeholder={backup.hasWebhook ? `Saved ${backup.webhookHint}` : 'https://hooks.slack.com/services/...'}
                    autoComplete="off"
                  />
                </label>
                <div className="row">
                  <button className="primary" type="submit" disabled={busy}>
                    {busy ? 'Saving…' : 'Save backup settings'}
                  </button>
                  <button className="button" type="button" disabled={busy} onClick={runBackupNow}>
                    Run backup now
                  </button>
                </div>
              </form>
              {backupNote && <p className="muted">{backupNote}</p>}
            </section>

            <section className="card stack">
              <div className="section-head">
                <h2>Admin password</h2>
              </div>
              <form className="form-grid" onSubmit={changePassword}>
                <label>
                  <span>Current password</span>
                  <input
                    type="password"
                    value={password.current}
                    onChange={(event) => setPassword((current) => ({ ...current, current: event.target.value }))}
                    required
                    autoComplete="current-password"
                  />
                </label>
                <label>
                  <span>New password</span>
                  <input
                    type="password"
                    value={password.next}
                    onChange={(event) => setPassword((current) => ({ ...current, next: event.target.value }))}
                    required
                    minLength={6}
                    autoComplete="new-password"
                  />
                </label>
                <div className="row">
                  <button className="primary" type="submit" disabled={busy}>
                    {busy ? 'Saving…' : 'Update password'}
                  </button>
                </div>
              </form>
            </section>
          </>
        )}

        <section className="card">
          <div className="section-head">
            <h2>Roles</h2>
            <span className="ops-summary">{roles.length || ROLE_CATALOG.length} defined</span>
          </div>
          <div className="role-grid">
            {(roles.length ? roles : ROLE_CATALOG).map((role) => (
              <article key={role.id} className="role-card">
                <strong>{role.label}</strong>
                <span className="muted">{role.summary}</span>
              </article>
            ))}
          </div>
        </section>

        <section className="card stack">
          <div className="section-head">
            <h2>Add a person</h2>
          </div>
          <form className="stack" onSubmit={createUser}>
            <div className="form-grid">
              <label>
                <span>Name</span>
                <input name="name" value={form.name} onChange={update} required />
              </label>
              <label>
                <span>Role</span>
                <select name="role" value={form.role} onChange={update}>
                  {ROLE_CATALOG.map((role) => (
                    <option key={role.id} value={role.id}>{role.label}</option>
                  ))}
                </select>
              </label>
              {needsDrive && (
                <label>
                  <span>Drive</span>
                  <select
                    name="driveId"
                    value={form.driveId}
                    onChange={(event) => {
                      const value = event.target.value;
                      setForm((current) => ({ ...current, driveId: value, teamGdId: '' }));
                    }}
                    required
                  >
                    <option value="">Pick a drive</option>
                    {drives.map((drive) => (
                      <option key={drive.id} value={drive.id}>{drive.collegeName}</option>
                    ))}
                  </select>
                </label>
              )}
              {form.role === 'VOLUNTEER' && (
                <label>
                  <span>GD team</span>
                  <select name="teamGdId" value={form.teamGdId} onChange={update} required>
                    <option value="">Pick GD / L1 team</option>
                    {gdTeams.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name}{team.l1Names ? ` + ${team.l1Names}` : ''} ({team.students})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                <span>Login{form.role === 'VOLUNTEER' ? '' : ' (optional)'}</span>
                <input
                  name="login"
                  value={form.login}
                  onChange={update}
                  required={form.role === 'VOLUNTEER'}
                  placeholder={form.role === 'VOLUNTEER' ? 'e.g. hero.1' : 'auto from name if blank'}
                />
              </label>
              <label>
                <span>Password{needsPassword ? '' : ' (optional — default campus123)'}</span>
                <input
                  type="text"
                  name="password"
                  value={form.password}
                  onChange={update}
                  required={needsPassword}
                  minLength={needsPassword ? 6 : undefined}
                  placeholder={needsPassword ? 'Friendly password' : 'e.g. Sohail@AITR'}
                  autoComplete="new-password"
                />
              </label>
            </div>
            <p className="muted">
              Use a password you can email and remember. It stays listed below so you can check it again later.
            </p>
            <div className="row">
              <button className="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Add user'}</button>
            </div>
          </form>
        </section>

        <section className="card live-card">
          <div className="section-head">
            <h2>People by role</h2>
            <label className="drive-pick">
              <span className="sr-only">Filter role</span>
              <select aria-label="Filter role" value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value="ALL">All roles</option>
                {ROLE_CATALOG.map((role) => (
                  <option key={role.id} value={role.id}>{role.label}</option>
                ))}
              </select>
            </label>
          </div>
          {roleSections.length === 0 ? (
            <p className="muted">No people for this filter yet.</p>
          ) : (
            <div className="user-role-sections">
              {roleSections.map(({ role, people }) => (
                <section key={role.id} className="user-role-block">
                  <header className="user-role-head">
                    <div>
                      <p className="user-role-kicker">{role.short}</p>
                      <h3>{role.label}</h3>
                      <p className="muted">{ROLE_SECTION_COPY[role.id] || role.summary}</p>
                    </div>
                    <span className="ops-summary">{people.length} {people.length === 1 ? 'person' : 'people'}</span>
                  </header>
                  <div className="table-wrap">
                    <table className="ops-table">
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th>Login</th>
                          <th>Password</th>
                          <th>Drive / Team</th>
                          <th>Status</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {people.map((user) => {
                          const drive = drives.find((item) => item.id === user.driveId);
                          return (
                            <tr key={user.id}>
                              <td>
                                <div className="ops-person">
                                  <span className="avatar" aria-hidden="true">
                                    {user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'U'}
                                  </span>
                                  <strong>{user.name}</strong>
                                </div>
                              </td>
                              <td><code className="cand-reg">{user.login || '—'}</code></td>
                              <td>
                                {user.role === 'ADMIN' ? (
                                  <span className="muted">Admin password</span>
                                ) : (
                                  <code className="cand-reg">{user.sharedPassword || user.initialPassword || 'campus123'}</code>
                                )}
                              </td>
                              <td>
                                {user.role === 'ADMIN' ? 'All drives' : (drive?.collegeName || '—')}
                                {user.role === 'VOLUNTEER' && (
                                  <div style={{ marginTop: 6 }}>
                                    <select
                                      aria-label={`GD team for ${user.name}`}
                                      value={user.teamGdId || ''}
                                      onChange={(event) => assignTeam(user, event.target.value)}
                                    >
                                      <option value="">Assign GD team</option>
                                      {gdTeams.map((team) => (
                                        <option key={team.id} value={team.id}>
                                          {team.name}{team.l1Names ? ` + ${team.l1Names}` : ''}
                                        </option>
                                      ))}
                                    </select>
                                    {!user.teamGdId && <div className="muted">No team yet</div>}
                                  </div>
                                )}
                              </td>
                              <td>
                                <span className={`pill ${user.active ? 'good' : 'hold'}`}>
                                  {user.active ? 'Active' : 'Off'}
                                </span>
                              </td>
                              <td className="user-row-actions">
                                {user.role !== 'ADMIN' && (
                                  <>
                                    <button
                                      type="button"
                                      className="button quiet-link"
                                      onClick={() => copyCreds(user)}
                                    >
                                      Copy
                                    </button>
                                    <button
                                      type="button"
                                      className="button quiet-link"
                                      onClick={() => resetPassword(user)}
                                    >
                                      Set password
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  className="icon-remove"
                                  aria-label={`Delete ${user.name}`}
                                  title="Delete user"
                                  onClick={() => removeUser(user)}
                                >
                                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                                    <path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4l1-2zm1 6h2v9h-2V9zm4 0h2v9h-2V9zM7 9h2v9H7V9zm-1 12h12a1 1 0 0 0 1-1V8H5v12a1 1 0 0 0 1 1z" />
                                  </svg>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          )}
        </section>
      </main>
    </>
  );
}
