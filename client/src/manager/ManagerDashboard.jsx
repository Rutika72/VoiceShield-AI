import { useEffect, useState } from 'react';
import { AlertTriangle, ClipboardCheck, FileText, ListTodo } from 'lucide-react';
import { getManagerDashboardSummary } from '../services/api';
import IncidentList from './IncidentList';

const dashboardMetrics = [
  {
    key: 'totalIncidents',
    label: 'Total incidents',
    description: 'All reports in the configured worksite',
    Icon: FileText,
    tone: 'navy',
  },
  {
    key: 'openIncidents',
    label: 'Open incidents',
    description: 'New, pending, or in progress',
    Icon: ClipboardCheck,
    tone: 'teal',
  },
  {
    key: 'criticalSuggestedRisk',
    label: 'Critical suggested risk',
    description: 'AI suggestion · not manager-approved',
    Icon: AlertTriangle,
    tone: 'amber',
  },
  {
    key: 'openCorrectiveActions',
    label: 'Open corrective actions',
    description: 'Actions not marked resolved',
    Icon: ListTodo,
    tone: 'blue',
  },
];

function ManagerDashboard() {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    getManagerDashboardSummary()
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  function refresh() {
    setError('');
    setLoading(true);
    setReloadKey((key) => key + 1);
  }

  return (
    <div className="manager-dashboard" aria-busy={loading}>
      <div className="manager-page-heading">
        <div>
          <p className="manager-eyebrow">WORKPLACE SAFETY</p>
          <h1>Overview</h1>
          <p className="manager-page-description">
            Current incident and corrective-action records for the configured worksite.
          </p>
        </div>
        <button
          className="manager-button manager-button-secondary"
          type="button"
          onClick={refresh}
          disabled={loading}
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="manager-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={refresh}>
            Try again
          </button>
        </div>
      )}

      <section className="manager-metrics" aria-label="Incident statistics">
        {dashboardMetrics.map(({ key, label, description, Icon, tone }) => (
          <article className={`manager-metric-card ${tone}`} key={key}>
            <div className="manager-metric-top">
              <span>{label}</span>
              <span className="manager-metric-icon">
                <Icon size={19} aria-hidden="true" />
              </span>
            </div>
            <strong className="manager-metric-value">
              {loading ? '—' : (summary ? summary[key].toLocaleString() : '—')}
            </strong>
            <span className="manager-metric-description">{description}</span>
          </article>
        ))}
      </section>

      <IncidentList compact pageSize={5} />
    </div>
  );
}

export default ManagerDashboard;
