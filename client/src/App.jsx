import { createContext, useContext, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api';
import Login from './pages/Login';
import Drives from './pages/Drives';
import DriveDesk from './pages/DriveDesk';
import Users from './pages/Users';
import Candidates from './pages/Candidates';
import CandidateDetail from './pages/CandidateDetail';
import Reports from './pages/Reports';
import DeskHome from './pages/DeskHome';
import VolunteerHome from './pages/VolunteerHome';
import Join from './pages/Join';
import Status from './pages/Status';
import Moderator from './pages/Moderator';

const AuthContext = createContext({ user: null, loading: true });

const DESK_ROLES = new Set([
  'GD_MODERATOR',
  'L1_INTERVIEWER',
  'L2_INTERVIEWER',
  'MANAGERIAL_INTERVIEWER',
  'HR',
]);

export function useAuth() {
  return useContext(AuthContext);
}

export function isDeskRole(role) {
  return DESK_ROLES.has(role);
}

export function Header({ authed = false, action = null }) {
  if (authed) {
    return (
      <header className="topbar">
        <div className="topbar-title">
          <strong>Campus Drive</strong>
          <span>Company desk</span>
        </div>
        {action}
      </header>
    );
  }
  return (
    <header className="topbar">
      <Link to="/" className="brand"><span className="mark">CD</span> Campus Drive</Link>
      <Link to="/status">Check status</Link>
    </header>
  );
}

function CompanyShell({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, setUser } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const deskUser = isDeskRole(user?.role);
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!navOpen) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setNavOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('nav-locked');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('nav-locked');
    };
  }, [navOpen]);

  async function signOut() {
    await api('/api/logout', { method: 'POST' });
    setUser(null);
    navigate('/login');
  }

  return (
    <div className={`app-shell${navOpen ? ' nav-open' : ''}`}>
      <header className="mobile-bar">
        <button
          type="button"
          className="nav-toggle"
          aria-expanded={navOpen}
          aria-controls="app-sidebar"
          onClick={() => setNavOpen((open) => !open)}
        >
          <span className="sr-only">{navOpen ? 'Close menu' : 'Open menu'}</span>
          <span aria-hidden="true">{navOpen ? '✕' : '☰'}</span>
        </button>
        <Link to="/" className="mobile-brand" onClick={() => setNavOpen(false)}>
          <span className="mark">CD</span>
          <strong>Campus Drive</strong>
        </Link>
        <span className="mobile-role">{deskUser ? (user?.roleLabel || 'Desk') : (user?.roleLabel || 'Admin')}</span>
      </header>

      <button
        type="button"
        className="nav-backdrop"
        aria-label="Close menu"
        tabIndex={navOpen ? 0 : -1}
        onClick={() => setNavOpen(false)}
      />

      <aside id="app-sidebar" className="sidebar">
        <Link to="/" className="brand" onClick={() => setNavOpen(false)}>
          <span className="mark">CD</span>
          <span><strong>Campus Drive</strong><small>{deskUser ? (user?.roleLabel || 'Desk') : 'Recruitment'}</small></span>
        </Link>
        <nav>
          <NavLink to="/" end onClick={() => setNavOpen(false)}>
            <span className="nav-ico" aria-hidden="true">▣</span>
            Dashboard
          </NavLink>
          {deskUser && user?.deskToken && (
            <NavLink to={`/gd/${user.deskToken}`} onClick={() => setNavOpen(false)}>
              <span className="nav-ico" aria-hidden="true">◇</span>
              My queue
            </NavLink>
          )}
          {isAdmin && (
            <>
              <NavLink to="/candidates" onClick={() => setNavOpen(false)}>
                <span className="nav-ico" aria-hidden="true">◎</span>
                Candidates
              </NavLink>
              <span className="nav-quiet"><span className="nav-ico" aria-hidden="true">◇</span>Interview Rounds</span>
              <NavLink to="/reports" onClick={() => setNavOpen(false)}>
                <span className="nav-ico" aria-hidden="true">▤</span>
                Reports & Analytics
              </NavLink>
              <NavLink to="/users" onClick={() => setNavOpen(false)}>
                <span className="nav-ico" aria-hidden="true">◉</span>
                User Management
              </NavLink>
              <NavLink to="/settings" onClick={() => setNavOpen(false)}>
                <span className="nav-ico" aria-hidden="true">⚙</span>
                Settings
              </NavLink>
            </>
          )}
        </nav>
        <button type="button" className="sign-out" onClick={signOut}>
          <span className="nav-ico" aria-hidden="true">↩</span>
          Logout
        </button>
      </aside>
      <div className="main">{children}</div>
    </div>
  );
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <main className="wrap"><p className="muted">Loading…</p></main>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function RequireAdmin({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <main className="wrap"><p className="muted">Loading…</p></main>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'ADMIN') return <Navigate to="/" replace />;
  return children;
}

function HomeRoute() {
  const { user } = useAuth();
  if (isDeskRole(user?.role)) return <DeskHome />;
  if (user?.role === 'VOLUNTEER') return <VolunteerHome />;
  return <Drives />;
}

function ModeratorRoute() {
  const { user, loading } = useAuth();
  if (loading) return <main className="wrap"><p className="muted">Loading…</p></main>;
  if (user) {
    return (
      <CompanyShell>
        <Moderator embedded />
      </CompanyShell>
    );
  }
  return <Moderator />;
}

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    api('/api/me')
      .then((data) => {
        if (live) {
          setUser(data.user || null);
          setLoading(false);
        }
      })
      .catch(() => {
        if (live) {
          setUser(null);
          setLoading(false);
        }
      });
    return () => { live = false; };
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, setUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/join/:driveId" element={<Join />} />
        <Route path="/gd/:token" element={<ModeratorRoute />} />
        <Route path="/status" element={<Status />} />
        <Route path="/" element={<RequireAuth><CompanyShell><HomeRoute /></CompanyShell></RequireAuth>} />
        <Route path="/candidates" element={<RequireAdmin><CompanyShell><Candidates /></CompanyShell></RequireAdmin>} />
        <Route path="/candidates/:studentId" element={<RequireAdmin><CompanyShell><CandidateDetail /></CompanyShell></RequireAdmin>} />
        <Route path="/reports" element={<RequireAdmin><CompanyShell><Reports /></CompanyShell></RequireAdmin>} />
        <Route path="/users" element={<RequireAdmin><CompanyShell><Users /></CompanyShell></RequireAdmin>} />
        <Route path="/settings" element={<RequireAdmin><CompanyShell><Users mode="settings" /></CompanyShell></RequireAdmin>} />
        <Route path="/drives/:driveId" element={<RequireAdmin><CompanyShell><DriveDesk /></CompanyShell></RequireAdmin>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
