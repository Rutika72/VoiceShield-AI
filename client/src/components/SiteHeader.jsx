import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

function SiteHeader({ activePage = 'home' }) {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="site-brand" to="/" aria-label="VoiceShield AI home">
          <span className="site-brand-mark" aria-hidden="true">
            <ShieldCheck size={23} strokeWidth={2.2} />
          </span>
          <span className="site-brand-copy">
            <strong>VoiceShield AI</strong>
            <small>Workplace safety reporting</small>
          </span>
        </Link>

        <nav className="site-nav" aria-label="Main navigation">
          <Link
            className={activePage === 'home' ? 'site-nav-link active' : 'site-nav-link'}
            to="/"
            aria-current={activePage === 'home' ? 'page' : undefined}
          >
            Home
          </Link>
          <Link
            className={activePage === 'worker' ? 'site-nav-link active' : 'site-nav-link'}
            to="/worker"
            aria-current={activePage === 'worker' ? 'page' : undefined}
          >
            Worker Portal
          </Link>
          <Link
            className="site-nav-link"
            to="/manager"
            aria-label="Manager Portal, unauthenticated demo"
            title="Authentication and role-based authorization are not implemented"
          >
            Manager Portal
            <span className="coming-soon-pill">Unauthenticated demo</span>
          </Link>
        </nav>
      </div>
    </header>
  );
}

export default SiteHeader;
