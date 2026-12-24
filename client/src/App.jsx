import { useEffect, useState } from 'react';
import { api, can, ROLE_LABEL } from './api.js';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Patients from './pages/Patients.jsx';
import PatientDetail from './pages/PatientDetail.jsx';
import Appointments from './pages/Appointments.jsx';
import Clinical from './pages/Clinical.jsx';
import Billing from './pages/Billing.jsx';
import Inventory from './pages/Inventory.jsx';
import Audit from './pages/Audit.jsx';
import Staff from './pages/Staff.jsx';
import Hospitals from './pages/Hospitals.jsx';
import Settings from './pages/Settings.jsx';

export function parseHash(hash = window.location.hash) {
  const raw = hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  return { segments: pathPart.split('/').filter(Boolean), params: new URLSearchParams(queryPart) };
}

export function navigate(to) {
  window.location.hash = `#${to}`;
}

const NAV = [
  { key: 'dashboard', label: 'Dashboard', icon: '▦', perm: 'dashboard:read', title: 'Dashboard' },
  { key: 'patients', label: 'Patients', icon: '♥', perm: 'patients:read', title: 'Patients' },
  { key: 'appointments', label: 'Appointments', icon: '▤', perm: 'appointments:read', title: 'Appointments' },
  { key: 'clinical', label: 'Clinical records', icon: '✚', perm: 'clinical:read', title: 'Clinical records' },
  { key: 'billing', label: 'Billing', icon: '▣', perm: 'billing:read', title: 'Billing' },
  { key: 'inventory', label: 'Inventory', icon: '▧', perm: 'inventory:read', title: 'Inventory' },
  { key: 'audit', label: 'Audit trail', icon: '◈', adminOnly: true, title: 'Audit trail' },
  { key: 'staff', label: 'Staff accounts', icon: '☰', adminOnly: true, title: 'Staff accounts' },
  { key: 'hospitals', label: 'Hospitals', icon: '▥', superAdminOnly: true, title: 'Hospitals' },
  { key: 'settings', label: 'Settings', icon: '⚙', allRoles: true, title: 'Settings' },
];

export default function App() {
  const [user, setUser] = useState(undefined);
  const [hash, setHash] = useState(() => window.location.hash);

  useEffect(() => {
    api('/auth/me')
      .then((d) => setUser(d.user))
      .catch(() => setUser(null));
  }, []);

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const { segments, params } = parseHash(hash);
  const defaultSection = user?.role === 'super_admin' ? 'hospitals' : 'dashboard';
  const section = segments[0] || defaultSection;
  const visibleNav = user
    ? user.role === 'super_admin'
      ? NAV.filter((n) => n.superAdminOnly || n.allRoles)
      : NAV.filter((n) => n.allRoles || (!n.superAdminOnly && (n.adminOnly ? user.role === 'admin' : can(user, n.perm))))
    : [];
  const isAllowed = visibleNav.some((n) => n.key === section);

  useEffect(() => {
    if (user && !isAllowed) navigate(`/${defaultSection}`);
  }, [user, isAllowed, defaultSection]);

  if (user === undefined) {
    return (
      <div className="boot" role="status" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        <span>Loading CareLine…</span>
      </div>
    );
  }
  if (!user) {
    return (
      <Login
        onLogin={(u) => {
          setUser(u);
          navigate(u.role === 'super_admin' ? '/hospitals' : '/dashboard');
        }}
      />
    );
  }

  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // The session is gone either way.
    }
    setUser(null);
    window.location.hash = '';
  };

  let page = null;

  if (isAllowed) {
    if (section === 'dashboard') page = <Dashboard user={user} navigate={navigate} />;
    else if (section === 'patients') {
      if (segments[1]) {
        page = <PatientDetail id={segments[1]} user={user} navigate={navigate} />;
      } else {
        page = <Patients user={user} navigate={navigate} params={params} />;
      }
    } else if (section === 'appointments') page = <Appointments user={user} navigate={navigate} params={params} />;
    else if (section === 'clinical') page = <Clinical user={user} navigate={navigate} params={params} />;
    else if (section === 'billing') page = <Billing user={user} navigate={navigate} params={params} />;
    else if (section === 'inventory') page = <Inventory user={user} />;
    else if (section === 'audit') page = <Audit />;
    else if (section === 'staff') page = <Staff user={user} />;
    else if (section === 'hospitals') page = <Hospitals />;
    else if (section === 'settings') page = <Settings user={user} />;
  }

  const initials = user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">+</span>
          <div>
            <strong>CareLine</strong>
            <small>{user.hospital?.name || (user.role === 'super_admin' ? 'Super admin console' : 'Hospital Management')}</small>
          </div>
        </div>
        <nav className="nav">
          {visibleNav.map((n) => (
            <a key={n.key} href={`#/${n.key}`} className={`nav-link ${section === n.key ? 'active' : ''}`}>
              <span className="nav-icon">{n.icon}</span>
              {n.label}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="who">
            <div className="avatar">{initials}</div>
            <div className="who-text">
              <strong>{user.name}</strong>
              <small>{ROLE_LABEL[user.role]}{user.specialty ? ` · ${user.specialty}` : ''}</small>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-block" onClick={logout}>Sign out</button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <span className="topbar-date">
            {new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
        </header>
        <div className="content">{page}</div>
      </main>
    </div>
  );
}
