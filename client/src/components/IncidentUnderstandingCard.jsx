import { AlertTriangle, BrainCircuit } from 'lucide-react';
import StatusBadge from './StatusBadge';

function IncidentUnderstandingCard({ understanding, categoryMap }) {
  const severity = understanding.suggestedRisk?.severity;

  return (
    <section className="understanding-card" aria-labelledby="understanding-title">
      <div className="understanding-heading">
        <div className="understanding-title-group">
          <span className="understanding-icon" aria-hidden="true"><BrainCircuit size={20} /></span>
          <div>
            <p className="eyebrow">AI-assisted review</p>
            <h2 id="understanding-title">Incident understanding</h2>
          </div>
        </div>
        <StatusBadge tone="review">Human review required</StatusBadge>
      </div>

      {understanding.provider === 'deterministic' && (
        <p className="fallback-notice" role="note">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>AI unavailable. These suggestions are rule-based and require human review.</span>
        </p>
      )}

      <div className="understanding-summary-grid">
        <article className="understanding-detail">
          <h3>Summary</h3>
          <p>{understanding.incidentSummary}</p>
        </article>
        <article className="understanding-detail">
          <h3>Suggested category</h3>
          <p>
            {understanding.categorySuggestions?.length
              ? understanding.categorySuggestions.map((suggestion) =>
                categoryMap.get(suggestion.code) || suggestion.code
              ).join(', ')
              : 'No category suggestion'}
          </p>
        </article>
      </div>

      <div className="risk-summary">
        <div className="risk-summary-copy">
          <span className="detail-label">Suggested risk level</span>
          <StatusBadge tone={severity?.toLowerCase() || 'neutral'}>
            {severity || 'Unassessed'}
          </StatusBadge>
        </div>
        <div className="confidence-block">
          <span className="detail-label">Confidence</span>
          <strong>{Math.round((understanding.suggestedRisk?.confidence || 0) * 100)}%</strong>
        </div>
      </div>

      {understanding.hazardEvidence?.length > 0 && (
        <div className="evidence-block">
          <h3>Supporting evidence</h3>
          <ul>
            {understanding.hazardEvidence.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      )}

      {understanding.suggestedRisk?.uncertainty?.length > 0 && (
        <div className="uncertainty" role="note">
          <AlertTriangle size={17} aria-hidden="true" />
          <div>
            <strong>Uncertainty to review</strong>
            <p>{understanding.suggestedRisk.uncertainty.join(' ')}</p>
          </div>
        </div>
      )}

      {understanding.clarificationQuestions?.length > 0 && (
        <div className="questions">
          <h3>Clarification questions</h3>
          <ol>
            {understanding.clarificationQuestions.map((question) => <li key={question}>{question}</li>)}
          </ol>
        </div>
      )}

      <p className="safety-notice">{understanding.safetyNotice}</p>
    </section>
  );
}

export default IncidentUnderstandingCard;
