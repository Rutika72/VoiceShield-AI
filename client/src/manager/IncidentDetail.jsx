import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, FileText } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import {
  createCorrectiveAction,
  getDepartments,
  getIncidentById,
  getTeams,
  updateCorrectiveActionStatus,
  updateIncidentStatus,
} from '../services/api';

const incidentTransitions = {
  New: ['Pending', 'In Progress'],
  Pending: ['In Progress', 'Resolved'],
  'In Progress': ['Resolved'],
  Resolved: [],
};

const actionStatuses = ['New', 'Pending', 'In Progress', 'Resolved'];

function parseStringList(value, fieldName) {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error(`The stored ${fieldName} could not be read.`);
    }
  }
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) {
    throw new Error(`The stored ${fieldName} has an invalid format.`);
  }
  return parsed;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not recorded';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function formatDeadline(value) {
  if (!value) return 'No due date';
  const date = new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
}

function historyDescription(entry) {
  if (entry.eventType.startsWith('CORRECTIVE_ACTION_')) {
    try {
      const details = JSON.parse(entry.details);
      return details.title
        ? `Corrective action: ${details.title}`
        : 'Corrective action updated';
    } catch {
      return entry.details || 'Corrective action updated';
    }
  }
  return entry.details || entry.eventType.replaceAll('_', ' ').toLowerCase();
}

function formatRequestError(error) {
  const validationMessages = Array.isArray(error?.details)
    ? error.details.map((detail) => (
      detail.path ? `${detail.path}: ${detail.message}` : detail.message
    ))
    : [];
  return validationMessages.length > 0
    ? validationMessages.join(' ')
    : error.message;
}

function formatConfidence(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Not recorded';
  return `${Math.round(value * 100)}%`;
}

function IncidentDetailContent({ incidentId }) {
  const [incident, setIncident] = useState(null);
  const [loadedRequestId, setLoadedRequestId] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [teamOptions, setTeamOptions] = useState([]);
  const [assignmentLoading, setAssignmentLoading] = useState(true);
  const [assignmentError, setAssignmentError] = useState('');
  const [actionDraft, setActionDraft] = useState({
    title: '',
    instructions: '',
    assignedTeamId: '',
    deadline: '',
  });
  const [actionCreating, setActionCreating] = useState(false);
  const [actionFormError, setActionFormError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [actionStatusSelections, setActionStatusSelections] = useState({});
  const [actionStatusSavingId, setActionStatusSavingId] = useState(null);
  const [actionStatusError, setActionStatusError] = useState('');
  const [actionStatusSuccess, setActionStatusSuccess] = useState('');
  const [nextIncidentStatus, setNextIncidentStatus] = useState('');
  const [incidentStatusSaving, setIncidentStatusSaving] = useState(false);
  const [incidentStatusError, setIncidentStatusError] = useState('');
  const [incidentStatusSuccess, setIncidentStatusSuccess] = useState('');

  useEffect(() => {
    let active = true;

    getIncidentById(incidentId)
      .then((data) => {
        const riskEvidence = parseStringList(data.suggested_risk_evidence, 'risk evidence');
        const riskUncertainty = parseStringList(data.suggested_risk_uncertainty, 'risk uncertainty');
        if (active) {
          setError(null);
          setIncident({ ...data, riskEvidence, riskUncertainty });
          setLoadedRequestId(incidentId);
        }
      })
      .catch((requestError) => {
        if (active) setError({ incidentId, message: requestError.message });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [incidentId, reloadKey]);

  useEffect(() => {
    let active = true;
    Promise.all([getTeams(), getDepartments()])
      .then(([teams, departments]) => {
        if (!active) return;
        const departmentNames = new Map(
          departments.map((department) => [department.id, department.name]),
        );
        setTeamOptions(teams.map((team) => ({
          ...team,
          departmentName: departmentNames.get(team.departmentId) || 'Department not recorded',
        })));
        setAssignmentError('');
      })
      .catch((requestError) => {
        if (active) setAssignmentError(requestError.message);
      })
      .finally(() => {
        if (active) setAssignmentLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  function retry() {
    setError(null);
    setLoading(true);
    setReloadKey((key) => key + 1);
  }

  function reloadIncident() {
    setLoading(true);
    setError(null);
    setReloadKey((key) => key + 1);
  }

  async function submitCorrectiveAction(event) {
    event.preventDefault();
    setActionFormError('');
    setActionSuccess('');
    const title = actionDraft.title.trim();
    const instructions = actionDraft.instructions.trim();
    if (!title || !instructions) {
      setActionFormError('Enter an action title and instructions.');
      return;
    }

    setActionCreating(true);
    try {
      await createCorrectiveAction(incidentId, {
        title,
        instructions,
        assignedTeamId: actionDraft.assignedTeamId
          ? Number(actionDraft.assignedTeamId)
          : null,
        deadline: actionDraft.deadline || null,
      });
      setActionDraft({
        title: '',
        instructions: '',
        assignedTeamId: '',
        deadline: '',
      });
      setActionSuccess('Corrective action created and added to incident history.');
      reloadIncident();
    } catch (requestError) {
      setActionFormError(formatRequestError(requestError));
    } finally {
      setActionCreating(false);
    }
  }

  async function saveActionStatus(action) {
    const status = actionStatusSelections[action.id] || action.status;
    setActionStatusError('');
    setActionStatusSuccess('');
    if (status === action.status) return;

    setActionStatusSavingId(action.id);
    try {
      await updateCorrectiveActionStatus(incidentId, action.id, { status });
      setActionStatusSuccess(`Corrective action status updated to ${status}.`);
      reloadIncident();
    } catch (requestError) {
      setActionStatusError(formatRequestError(requestError));
    } finally {
      setActionStatusSavingId(null);
    }
  }

  async function saveIncidentStatus(event) {
    event.preventDefault();
    setIncidentStatusError('');
    setIncidentStatusSuccess('');
    if (!nextIncidentStatus) return;

    setIncidentStatusSaving(true);
    try {
      await updateIncidentStatus(incidentId, { status: nextIncidentStatus });
      setIncidentStatusSuccess(`Incident status updated to ${nextIncidentStatus}.`);
      setNextIncidentStatus('');
      reloadIncident();
    } catch (requestError) {
      setIncidentStatusError(formatRequestError(requestError));
    } finally {
      setIncidentStatusSaving(false);
    }
  }

  const requestError = error?.incidentId === incidentId ? error.message : '';
  const waitingForIncident = loading || loadedRequestId !== incidentId;
  const nextStatuses = incidentTransitions[incident?.status] || [];

  return (
    <div className="manager-detail-page" aria-busy={waitingForIncident}>
      <Link className="manager-back-link" to="/manager/incidents">
        <ArrowLeft size={16} aria-hidden="true" />
        Back to incidents
      </Link>

      {waitingForIncident && !requestError && (
        <section className="manager-panel manager-detail-state" role="status">
          Loading incident details…
        </section>
      )}

      {requestError && (
        <div className="manager-error manager-detail-error" role="alert">
          <span>{requestError}</span>
          <button type="button" onClick={retry}>Try again</button>
        </div>
      )}

      {!waitingForIncident && !requestError && !incident && (
        <section className="manager-panel manager-detail-state">
          No incident details were returned.
        </section>
      )}

      {!waitingForIncident && !requestError && incident && (
        <>
          <header className="manager-detail-heading">
            <div>
              <p className="manager-eyebrow">INCIDENT RECORD</p>
              <h1>{incident.display_id}</h1>
              <p className="manager-page-description">
                {incident.hazard_category_label || incident.hazard_category || 'Hazard not recorded'}
                {' · '}Reported {formatDate(incident.created_at)}
              </p>
            </div>
            <div className="manager-detail-badges">
              <span className={`manager-badge status-${String(incident.status).toLowerCase().replaceAll(' ', '-')}`}>
                {incident.status}
              </span>
              <span className={`manager-risk risk-${String(incident.suggested_risk).toLowerCase()}`}>
                Suggested: {incident.suggested_risk}
              </span>
            </div>
          </header>

          <div className="manager-detail-grid">
            <section className="manager-panel manager-detail-card">
              <div className="manager-detail-section-heading">
                <span className="manager-detail-icon">
                  <FileText size={18} aria-hidden="true" />
                </span>
                <div>
                  <p className="manager-eyebrow">WORKER REPORT</p>
                  <h2>Original transcript</h2>
                </div>
              </div>
              <blockquote className="manager-original-transcript">
                {incident.original_transcript}
              </blockquote>
              <dl className="manager-detail-meta">
                <div>
                  <dt>Department</dt>
                  <dd>{incident.departmentName || 'Not assigned'}</dd>
                </div>
                <div>
                  <dt>Team</dt>
                  <dd>{incident.teamName || 'Not assigned'}</dd>
                </div>
                <div>
                  <dt>Location</dt>
                  <dd>{incident.location || 'Not recorded'}</dd>
                </div>
                <div>
                  <dt>Equipment / asset</dt>
                  <dd>{incident.machine || 'Not recorded'}</dd>
                </div>
                <div>
                  <dt>Detected language</dt>
                  <dd>{incident.detected_language || 'Not detected'}</dd>
                </div>
              </dl>
            </section>

            <section className="manager-panel manager-detail-card">
              <div className="manager-detail-section-heading">
                <span className="manager-detail-icon risk">
                  <AlertTriangle size={18} aria-hidden="true" />
                </span>
                <div>
                  <p className="manager-eyebrow">ADVISORY ASSESSMENT</p>
                  <h2>Risk assessment</h2>
                </div>
              </div>
              <p className="manager-advisory-note">
                Suggested risk is advisory and does not represent manager approval.
              </p>
              <dl className="manager-risk-facts">
                <div>
                  <dt>Suggested risk</dt>
                  <dd>{incident.suggested_risk || 'Not assessed'}</dd>
                </div>
                <div>
                  <dt>Likelihood</dt>
                  <dd>{incident.suggested_likelihood || 'Not recorded'}</dd>
                </div>
                <div>
                  <dt>Confidence</dt>
                  <dd>{formatConfidence(incident.suggested_risk_confidence)}</dd>
                </div>
                <div>
                  <dt>Approved risk</dt>
                  <dd>{incident.approved_risk || 'Not approved'}</dd>
                </div>
                <div>
                  <dt>Human verification</dt>
                  <dd>{incident.human_verification_status || 'Not recorded'}</dd>
                </div>
              </dl>
              <div className="manager-evidence-section">
                <h3>Evidence</h3>
                {incident.riskEvidence.length > 0 ? (
                  <ul>
                    {incident.riskEvidence.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}
                  </ul>
                ) : <p>No evidence was recorded for this assessment.</p>}
              </div>
              <div className="manager-evidence-section uncertainty">
                <h3>Uncertainty</h3>
                {incident.riskUncertainty.length > 0 ? (
                  <ul>
                    {incident.riskUncertainty.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}
                  </ul>
                ) : <p>No uncertainty notes were recorded.</p>}
              </div>
              <p className="manager-risk-explanation">
                {incident.risk_explanation || 'No risk explanation was recorded.'}
              </p>
            </section>
          </div>

          <div className="manager-workflow-grid">
            <section className="manager-panel manager-workflow-card">
              <p className="manager-eyebrow">INCIDENT WORKFLOW</p>
              <h2>Update incident status</h2>
              <p className="manager-workflow-note">
                Only the existing forward transitions are available. Resolving is a manual action.
              </p>
              {nextStatuses.length > 0 ? (
                <form className="manager-action-form" onSubmit={saveIncidentStatus}>
                  <label>
                    <span>Next status</span>
                    <select
                      value={nextIncidentStatus}
                      onChange={(event) => setNextIncidentStatus(event.target.value)}
                      required
                    >
                      <option value="">Select a status</option>
                      {nextStatuses.map((status) => (
                        <option key={status} value={status}>{status}</option>
                      ))}
                    </select>
                  </label>
                  {incidentStatusError && (
                    <p className="manager-inline-error" role="alert">{incidentStatusError}</p>
                  )}
                  {incidentStatusSuccess && (
                    <p className="manager-inline-success" role="status">{incidentStatusSuccess}</p>
                  )}
                  <button
                    className="manager-button manager-button-primary"
                    type="submit"
                    disabled={incidentStatusSaving || !nextIncidentStatus}
                  >
                    {incidentStatusSaving ? 'Updating…' : 'Update status'}
                  </button>
                </form>
              ) : (
                <p className="manager-empty-note">This incident has no further status transitions.</p>
              )}
            </section>

            <section className="manager-panel manager-workflow-card">
              <p className="manager-eyebrow">CORRECTIVE ACTIONS</p>
              <h2>Assigned actions</h2>
              <p className="manager-workflow-note">
                Teams are assigned through the existing team relationship; individual assignees are not supported.
              </p>

              {actionFormError && (
                <p className="manager-inline-error" role="alert">{actionFormError}</p>
              )}
              {actionSuccess && (
                <p className="manager-inline-success" role="status">{actionSuccess}</p>
              )}
              {assignmentError && (
                <p className="manager-inline-error" role="alert">
                  Assignment options could not be loaded: {assignmentError}
                </p>
              )}

              <form className="manager-action-form" onSubmit={submitCorrectiveAction}>
                <label>
                  <span>Action title</span>
                  <input
                    type="text"
                    maxLength={200}
                    value={actionDraft.title}
                    onChange={(event) => setActionDraft({
                      ...actionDraft,
                      title: event.target.value,
                    })}
                    required
                  />
                </label>
                <label>
                  <span>Instructions / description</span>
                  <textarea
                    rows={3}
                    maxLength={5000}
                    value={actionDraft.instructions}
                    onChange={(event) => setActionDraft({
                      ...actionDraft,
                      instructions: event.target.value,
                    })}
                    required
                  />
                </label>
                <div className="manager-action-form-row">
                  <label>
                    <span>Assigned team (department shown)</span>
                    <select
                      value={actionDraft.assignedTeamId}
                      onChange={(event) => setActionDraft({
                        ...actionDraft,
                        assignedTeamId: event.target.value,
                      })}
                      disabled={assignmentLoading || Boolean(assignmentError)}
                    >
                      <option value="">Unassigned</option>
                      {teamOptions.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name} — {team.departmentName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Due date</span>
                    <input
                      type="date"
                      value={actionDraft.deadline}
                      onChange={(event) => setActionDraft({
                        ...actionDraft,
                        deadline: event.target.value,
                      })}
                    />
                  </label>
                </div>
                <button
                  className="manager-button manager-button-primary"
                  type="submit"
                  disabled={actionCreating || assignmentLoading}
                >
                  {actionCreating ? 'Creating…' : 'Create corrective action'}
                </button>
              </form>

              {actionStatusError && (
                <p className="manager-inline-error" role="alert">{actionStatusError}</p>
              )}
              {actionStatusSuccess && (
                <p className="manager-inline-success" role="status">{actionStatusSuccess}</p>
              )}

              {incident.correctiveActions.length === 0 ? (
                <p className="manager-empty-note">No corrective actions are recorded for this incident.</p>
              ) : (
                <ul className="manager-action-list">
                  {incident.correctiveActions.map((action) => {
                    const selectedStatus = actionStatusSelections[action.id] || action.status;
                    return (
                      <li className="manager-action-item" key={action.id}>
                        <div className="manager-action-item-heading">
                          <div>
                            <h3>{action.title}</h3>
                            <p>{action.instructions || 'No instructions recorded.'}</p>
                          </div>
                          <span className={`manager-badge status-${String(action.status).toLowerCase().replaceAll(' ', '-')}`}>
                            {action.status}
                          </span>
                        </div>
                        <dl className="manager-action-meta">
                          <div>
                            <dt>Department</dt>
                            <dd>{action.assignedDepartmentName || 'Not assigned'}</dd>
                          </div>
                          <div>
                            <dt>Team</dt>
                            <dd>{action.assignedTeamName || 'Not assigned'}</dd>
                          </div>
                          <div>
                            <dt>Due date</dt>
                            <dd>{formatDeadline(action.deadline)}</dd>
                          </div>
                        </dl>
                        <div className="manager-action-status-control">
                          <label>
                            <span className="manager-sr-only">Status for {action.title}</span>
                            <select
                              value={selectedStatus}
                              onChange={(event) => setActionStatusSelections({
                                ...actionStatusSelections,
                                [action.id]: event.target.value,
                              })}
                            >
                              {actionStatuses.map((status) => (
                                <option key={status} value={status}>{status}</option>
                              ))}
                            </select>
                          </label>
                          <button
                            className="manager-button manager-button-secondary"
                            type="button"
                            disabled={
                              actionStatusSavingId === action.id
                              || selectedStatus === action.status
                            }
                            onClick={() => saveActionStatus(action)}
                          >
                            {actionStatusSavingId === action.id ? 'Saving…' : 'Save status'}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <section className="manager-panel manager-workflow-card">
            <p className="manager-eyebrow">AUDIT TRAIL</p>
            <h2>Incident history</h2>
            {incident.history.length === 0 ? (
              <p className="manager-empty-note">No incident history is recorded.</p>
            ) : (
              <ol className="manager-history-list">
                {incident.history.map((entry) => (
                  <li key={entry.id}>
                    <div className="manager-history-marker" aria-hidden="true" />
                    <div className="manager-history-entry">
                      <div className="manager-history-heading">
                        <strong>{historyDescription(entry)}</strong>
                        <time dateTime={entry.createdAt}>{formatDate(entry.createdAt)}</time>
                      </div>
                      {(entry.fromValue || entry.toValue) && (
                        <p>
                          {entry.fromValue || '—'} <span aria-hidden="true">→</span> {entry.toValue || '—'}
                        </p>
                      )}
                      <small>
                        {entry.eventType.replaceAll('_', ' ')} · Actor: {entry.actor}
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function IncidentDetail() {
  const { incidentId } = useParams();
  return <IncidentDetailContent key={incidentId} incidentId={incidentId} />;
}

export default IncidentDetail;
