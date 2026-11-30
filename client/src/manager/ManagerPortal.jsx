import { Activity, ClipboardList, Globe, Home, Mic, ShieldCheck } from 'lucide-react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import './manager.css';

function ManagerPortal() {
  return (
    <div className="manager-shell">
      <aside className="manager-sidebar">
        <Link className="manager-brand" to="/">
          <span className="manager-brand-mark" aria-hidden="true">
            <ShieldCheck size={23} />
          </span>
          <span>
            <strong>VoiceShield AI</strong>
            <small>Safety intelligence</small>
          </span>
        </Link>

        <div className="manager-nav-label">WORKSPACE</div>
        <nav className="manager-nav" aria-label="Manager navigation">
          <NavLink to="/manager" end className={({ isActive }) => (
            isActive ? 'manager-nav-link active' : 'manager-nav-link'
          )}>
            <Home size={18} aria-hidden="true" />
            Overview
          </NavLink>
          <NavLink to="/manager/incidents" className={({ isActive }) => (
            isActive ? 'manager-nav-link active' : 'manager-nav-link'
          )}>
            <ClipboardList size={18} aria-hidden="true" />
            Incidents
          </NavLink>
        </nav>

        <div className="manager-nav-label">PORTALS</div>
        <nav className="manager-nav" aria-label="Site navigation">
          <Link to="/" className="manager-nav-link">
            <Globe size={18} aria-hidden="true" />
            Home
          </Link>
          <Link to="/worker" className="manager-nav-link">
            <Mic size={18} aria-hidden="true" />
            Worker Portal
          </Link>
        </nav>

        <div className="manager-sidebar-footer">
          <Activity size={17} aria-hidden="true" />
          <span>Live records from the configured demo workspace</span>
        </div>
      </aside>

      <div className="manager-main">
        <header className="manager-topbar">
          <div>
            <span className="manager-topbar-kicker">OPERATIONS</span>
            <strong>Safety management</strong>
          </div>
          <div className="manager-demo-notice">
            <span className="coming-soon-pill">Unauthenticated demo</span>
            <p>Authentication and role-based authorization are not implemented</p>
          </div>
        </header>
        <main className="manager-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default ManagerPortal;
