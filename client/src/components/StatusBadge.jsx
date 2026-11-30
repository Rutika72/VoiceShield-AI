const allowedTones = new Set(['neutral', 'review', 'critical', 'high', 'medium', 'low']);

function StatusBadge({ children, tone = 'neutral' }) {
  const safeTone = allowedTones.has(tone) ? tone : 'neutral';
  return <span className={`status-badge ${safeTone}`}>{children}</span>;
}

export default StatusBadge;
