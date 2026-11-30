import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <Link className="site-footer-brand" to="/">
          <ShieldCheck size={19} aria-hidden="true" />
          <span>VoiceShield AI</span>
        </Link>
        <p>Every workplace voice matters.</p>
        <nav aria-label="Footer navigation">
          <Link to="/">Home</Link>
          <Link to="/worker">Worker Portal</Link>
          <Link to="/manager">Manager Portal</Link>
          <span>Unauthenticated demo · authentication and role-based authorization are not implemented</span>
        </nav>
      </div>
    </footer>
  );
}

export default SiteFooter;
