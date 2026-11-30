import { ArrowRight, Clock3 } from 'lucide-react';
import { Link } from 'react-router-dom';

function PortalEntryCard({
  title,
  description,
  href,
  icon: Icon,
  unavailable = false,
  primary = false,
}) {
  const content = (
    <>
      <span className="portal-entry-icon" aria-hidden="true"><Icon size={22} /></span>
      <span className="portal-entry-copy">
        <span className="portal-entry-title">{title}</span>
        <span className="portal-entry-description">{description}</span>
      </span>
      {unavailable
        ? <span className="portal-entry-coming"><Clock3 size={15} /> Coming soon</span>
        : <ArrowRight className="portal-entry-arrow" size={19} aria-hidden="true" />}
    </>
  );

  if (unavailable || !href) {
    return (
      <div
        className={`portal-entry-card${primary ? ' primary' : ''} unavailable`}
        role="group"
        aria-label={`${title}. Coming soon. This portal is not available yet.`}
      >
        {content}
      </div>
    );
  }

  return (
    <Link className={`portal-entry-card${primary ? ' primary' : ''}`} to={href}>
      {content}
    </Link>
  );
}

export default PortalEntryCard;
