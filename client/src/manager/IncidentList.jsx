import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getDepartments, getIncidentPage, getTeams } from '../services/api';

const emptyFilters = {
  search: '',
  status: '',
  riskLevel: '',
  departmentId: '',
  teamId: '',
};

const statusOptions = ['New', 'Pending', 'In Progress', 'Resolved'];
const riskOptions = ['Unassessed', 'Low', 'Medium', 'High', 'Critical'];

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function IncidentList({ compact = false, pageSize = 10 }) {
  const [page, setPage] = useState(1);
  const [incidents, setIncidents] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);
  const [appliedFilters, setAppliedFilters] = useState(emptyFilters);
  const [departments, setDepartments] = useState([]);
  const [departmentLoading, setDepartmentLoading] = useState(!compact);
  const [departmentError, setDepartmentError] = useState('');
  const [teams, setTeams] = useState([]);
  const [teamLoading, setTeamLoading] = useState(!compact);
  const [teamError, setTeamError] = useState('');
  const [filterReloadKey, setFilterReloadKey] = useState(0);

  useEffect(() => {
    if (compact) return undefined;
    let active = true;

    getDepartments()
      .then((data) => {
        if (!Array.isArray(data)) {
          throw new Error('The server returned an invalid department list.');
        }
        if (active) setDepartments(data);
      })
      .catch((requestError) => {
        if (active) setDepartmentError(requestError.message);
      })
      .finally(() => {
        if (active) setDepartmentLoading(false);
      });

    return () => {
      active = false;
    };
  }, [compact, filterReloadKey]);

  useEffect(() => {
    if (compact) return undefined;
    let active = true;

    getTeams(filters.departmentId || undefined)
      .then((data) => {
        if (!Array.isArray(data)) {
          throw new Error('The server returned an invalid team list.');
        }
        if (active) setTeams(data);
      })
      .catch((requestError) => {
        if (active) setTeamError(requestError.message);
      })
      .finally(() => {
        if (active) setTeamLoading(false);
      });

    return () => {
      active = false;
    };
  }, [compact, filters.departmentId, filterReloadKey]);

  useEffect(() => {
    let active = true;

    getIncidentPage({
      page,
      limit: pageSize,
      ...appliedFilters,
    })
      .then((response) => {
        if (!Array.isArray(response.data) || !response.pagination) {
          throw new Error('The server returned an invalid incident list.');
        }
        if (active) {
          setIncidents(response.data);
          setPagination(response.pagination);
        }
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
  }, [page, pageSize, reloadKey, appliedFilters]);

  function applyFilters(event) {
    event.preventDefault();
    setError('');
    setLoading(true);
    setPage(1);
    setAppliedFilters({ ...filters });
    setReloadKey((key) => key + 1);
  }

  function resetFilters() {
    setFilters({ ...emptyFilters });
    setTeams([]);
    setTeamError('');
    setTeamLoading(true);
    setError('');
    setLoading(true);
    setPage(1);
    setAppliedFilters({ ...emptyFilters });
    setReloadKey((key) => key + 1);
  }

  function refresh() {
    setError('');
    setLoading(true);
    setReloadKey((key) => key + 1);
  }

  function retryFilterOptions() {
    setDepartmentError('');
    setTeamError('');
    setDepartmentLoading(true);
    setTeamLoading(true);
    setFilterReloadKey((key) => key + 1);
  }

  function changePage(nextPage) {
    setError('');
    setLoading(true);
    setPage(nextPage);
  }

  function changeDepartment(departmentId) {
    setFilters((current) => ({ ...current, departmentId, teamId: '' }));
    setTeams([]);
    setTeamError('');
    setTeamLoading(true);
  }

  const heading = compact ? 'Recent incidents' : 'Incidents';

  return (
    <div className="manager-incident-page">
      {!compact && (
        <>
          <div className="manager-page-heading">
            <div>
              <p className="manager-eyebrow">RECORDS</p>
              <h1>Incidents</h1>
              <p className="manager-page-description">
                Search reports and narrow the list by status, suggested risk, department, or team.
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

          <form className="manager-filters" onSubmit={applyFilters}>
            <label className="manager-filter-search">
              <span>Search incidents</span>
              <input
                type="search"
                value={filters.search}
                onChange={(event) => setFilters((current) => ({
                  ...current,
                  search: event.target.value,
                }))}
                placeholder="Reference, transcript, hazard, equipment..."
                maxLength={200}
              />
            </label>
            <label>
              <span>Status</span>
              <select
                value={filters.status}
                onChange={(event) => setFilters((current) => ({
                  ...current,
                  status: event.target.value,
                }))}
              >
                <option value="">All statuses</option>
                {statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </label>
            <label>
              <span>Suggested risk</span>
              <select
                value={filters.riskLevel}
                onChange={(event) => setFilters((current) => ({
                  ...current,
                  riskLevel: event.target.value,
                }))}
              >
                <option value="">All risk levels</option>
                {riskOptions.map((risk) => <option key={risk} value={risk}>{risk}</option>)}
              </select>
            </label>
            <label>
              <span>Department</span>
              <select
                value={filters.departmentId}
                onChange={(event) => changeDepartment(event.target.value)}
                disabled={departmentLoading || Boolean(departmentError)}
              >
                <option value="">All departments</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>{department.name}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Team</span>
              <select
                value={filters.teamId}
                onChange={(event) => setFilters((current) => ({
                  ...current,
                  teamId: event.target.value,
                }))}
                disabled={teamLoading || Boolean(teamError)}
              >
                <option value="">All teams</option>
                {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
              </select>
            </label>
            <div className="manager-filter-actions">
              <button className="manager-button manager-button-primary" type="submit" disabled={loading}>
                Apply filters
              </button>
              <button className="manager-button manager-button-secondary" type="button" onClick={resetFilters}>
                Reset
              </button>
            </div>
          </form>

          {(departmentError || teamError) && (
            <div className="manager-error" role="alert">
              {departmentError || teamError}
              <button type="button" onClick={retryFilterOptions}>Retry filter options</button>
            </div>
          )}
        </>
      )}

      <section className="manager-panel" aria-busy={loading}>
        <div className="manager-panel-heading">
          <div>
            <p className="manager-eyebrow">{compact ? 'LATEST REPORTS' : 'MATCHING RECORDS'}</p>
            <h2>{heading}</h2>
          </div>
          {compact && (
            <Link className="manager-text-link" to="/manager/incidents">
              View all incidents
            </Link>
          )}
        </div>

        {error && (
          <div className="manager-error manager-list-error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={refresh}>
              Try again
            </button>
          </div>
        )}

        <div className="manager-table-scroll">
          <table className="manager-table">
            <thead>
              <tr>
                <th scope="col">Incident</th>
                <th scope="col">Hazard</th>
                <th scope="col">Status</th>
                <th scope="col">Suggested risk</th>
                <th scope="col">Department / team</th>
                <th scope="col">Reported</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td className="manager-table-message" colSpan="6">Loading incidents…</td>
                </tr>
              )}
              {!loading && !error && incidents.length === 0 && (
                <tr>
                  <td className="manager-table-message" colSpan="6">
                    No incident records match these filters.
                  </td>
                </tr>
              )}
              {!loading && !error && incidents.map((incident) => (
                <tr key={incident.id}>
                  <td>
                    <Link
                      className="manager-incident-link"
                      to={`/manager/incidents/${encodeURIComponent(incident.display_id)}`}
                    >
                      {incident.display_id}
                    </Link>
                    <span className="manager-transcript">
                      {incident.original_transcript || 'Transcript unavailable'}
                    </span>
                  </td>
                  <td>{incident.hazard_category_label || incident.hazard_category || '—'}</td>
                  <td>
                    <span className={`manager-badge status-${String(incident.status).toLowerCase().replaceAll(' ', '-')}`}>
                      {incident.status}
                    </span>
                  </td>
                  <td>
                    <span className={`manager-risk risk-${String(incident.suggested_risk).toLowerCase()}`}>
                      {incident.suggested_risk}
                    </span>
                  </td>
                  <td>
                    {incident.departmentName || 'Unassigned'}
                    {incident.teamName ? <span className="manager-team-name">{incident.teamName}</span> : null}
                  </td>
                  <td>{formatDate(incident.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!compact && !error && pagination && (
          <div className="manager-pagination">
            <span>
              {pagination.total.toLocaleString()} {pagination.total === 1 ? 'incident' : 'incidents'}
              {' · '}Page {pagination.totalPages === 0 ? 0 : page} of {pagination.totalPages}
            </span>
            <div className="manager-pagination-controls">
              <button
                className="manager-button manager-button-secondary"
                type="button"
                onClick={() => changePage(Math.max(1, page - 1))}
                disabled={loading || page <= 1}
              >
                Previous
              </button>
              <button
                className="manager-button manager-button-secondary"
                type="button"
                onClick={() => changePage(page + 1)}
                disabled={loading || page >= pagination.totalPages}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default IncidentList;
