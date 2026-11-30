import { ArrowLeft, CircleHelp } from 'lucide-react';
import { Link } from 'react-router-dom';
import SiteFooter from '../components/SiteFooter';
import SiteHeader from '../components/SiteHeader';

function NotFoundPage() {
  return (
    <div className="site-shell">
      <SiteHeader />
      <main className="not-found-page">
        <span className="not-found-icon"><CircleHelp size={28} aria-hidden="true" /></span>
        <p className="eyebrow">Page not found</p>
        <h1>This page isn’t part of VoiceShield yet.</h1>
        <p>Check the address or return to the home page to choose an available portal.</p>
        <Link className="button button-primary" to="/">
          <ArrowLeft size={17} aria-hidden="true" />
          Back to home
        </Link>
      </main>
      <SiteFooter />
    </div>
  );
}

export default NotFoundPage;
