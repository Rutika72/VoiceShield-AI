const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status, code, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function apiResponse(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError(
      'The server could not be reached. Check the connection and try again.',
      0,
      'NETWORK_ERROR',
    );
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw new ApiError('The server returned an invalid response.', response.status, 'INVALID_RESPONSE');
  }

  if (!response.ok) {
    throw new ApiError(
      body?.error?.message || 'The request could not be completed.',
      response.status,
      body?.error?.code,
      body?.error?.details,
    );
  }

  return body;
}

export async function apiRequest(path, options = {}) {
  const body = await apiResponse(path, options);
  return body.data;
}

export function getIncidentPage({
  page = 1,
  limit = 10,
  search,
  status,
  riskLevel,
  departmentId,
  teamId,
} = {}) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    sortBy: 'createdAt',
    sortOrder: 'desc',
  });
  if (search?.trim()) query.set('search', search.trim());
  if (status) query.set('status', status);
  if (riskLevel) query.set('riskLevel', riskLevel);
  if (departmentId) query.set('departmentId', departmentId);
  if (teamId) query.set('teamId', teamId);
  return apiResponse(`/incidents?${query}`);
}

export function getIncidentById(id) {
  return apiRequest(`/incidents/${encodeURIComponent(id)}`);
}

export function updateIncidentStatus(id, payload) {
  return apiRequest(`/incidents/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function createCorrectiveAction(id, payload) {
  return apiRequest(`/incidents/${encodeURIComponent(id)}/actions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateCorrectiveActionStatus(id, actionId, payload) {
  return apiRequest(
    `/incidents/${encodeURIComponent(id)}/actions/${encodeURIComponent(actionId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}

export function getManagerDashboardSummary() {
  return apiRequest('/dashboard/summary');
}

export function getDepartments() {
  return apiRequest('/departments');
}

export function getTeams(departmentId) {
  const query = departmentId ? `?departmentId=${encodeURIComponent(departmentId)}` : '';
  return apiRequest(`/teams${query}`);
}

export function getHazardCategories(locale = 'en') {
  return apiRequest(`/hazard-categories?locale=${encodeURIComponent(locale)}`);
}

export function understandIncident(payload) {
  return apiRequest('/intelligence/incident-understanding', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function submitIncident(payload) {
  return apiRequest('/incidents', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
