const { AppError } = require('../utils/AppError');

class IncidentsService {
  constructor(
    repository,
    departmentsRepository,
    teamsRepository,
    hazardCategoriesService,
  ) {
    this.repository = repository;
    this.departmentsRepository = departmentsRepository;
    this.teamsRepository = teamsRepository;
    this.hazardCategoriesService = hazardCategoriesService;
  }

  create(values, tenant) {
    if (
      values.departmentId
      && !this.departmentsRepository.findById(values.departmentId, tenant.organizationId)
    ) {
      throw new AppError('Department not found', 404, 'DEPARTMENT_NOT_FOUND');
    }
    if (values.teamId) {
      const team = this.teamsRepository.findById(values.teamId, tenant.organizationId);
      if (!team) {
        throw new AppError('Team not found', 404, 'TEAM_NOT_FOUND');
      }
      if (values.departmentId && team.departmentId !== values.departmentId) {
        throw new AppError(
          'Team does not belong to the selected department',
          422,
          'TEAM_DEPARTMENT_MISMATCH',
        );
      }
    }
    const category = this.hazardCategoriesService.resolveSelection(values, tenant);
    return this.repository.create({
      ...values,
      hazardCategory: category.compatibilityLabel,
      hazardCategoryId: category.id,
    }, tenant);
  }

  list(filters, tenant) {
    if (
      filters.departmentId
      && !this.departmentsRepository.findById(filters.departmentId, tenant.organizationId)
    ) {
      throw new AppError('Department not found', 404, 'DEPARTMENT_NOT_FOUND');
    }
    if (filters.teamId) {
      const team = this.teamsRepository.findById(filters.teamId, tenant.organizationId);
      if (!team) {
        throw new AppError('Team not found', 404, 'TEAM_NOT_FOUND');
      }
      if (filters.departmentId && team.departmentId !== filters.departmentId) {
        throw new AppError(
          'Team does not belong to the selected department',
          422,
          'TEAM_DEPARTMENT_MISMATCH',
        );
      }
    }
    const scopedFilters = this.hazardCategoriesService.resolveFilter(filters, tenant);
    return this.repository.list(scopedFilters, tenant);
  }

  getById(id, tenant, locale = 'en') {
    const incident = this.repository.findById(id, tenant, locale);
    if (!incident) {
      throw new AppError('Incident not found', 404, 'INCIDENT_NOT_FOUND');
    }
    return incident;
  }

  updateStatus(id, values, tenant) {
    const incident = this.repository.updateStatus(
      id,
      values.status,
      values.reason,
      tenant,
    );
    if (!incident) {
      throw new AppError('Incident not found', 404, 'INCIDENT_NOT_FOUND');
    }
    return incident;
  }

  createCorrectiveAction(id, values, tenant) {
    const incident = this.repository.findById(id, tenant);
    if (!incident) {
      throw new AppError('Incident not found', 404, 'INCIDENT_NOT_FOUND');
    }
    if (values.assignedTeamId) {
      const team = this.teamsRepository.findById(
        values.assignedTeamId,
        tenant.organizationId,
      );
      if (!team) {
        throw new AppError('Team not found', 404, 'TEAM_NOT_FOUND');
      }
    }
    const action = this.repository.createCorrectiveAction(
      incident.id,
      values,
      tenant,
    );
    if (!action) {
      throw new AppError('Incident not found', 404, 'INCIDENT_NOT_FOUND');
    }
    return action;
  }

  updateCorrectiveActionStatus(id, actionId, status, tenant) {
    const incident = this.repository.findById(id, tenant);
    if (!incident) {
      throw new AppError('Incident not found', 404, 'INCIDENT_NOT_FOUND');
    }
    const action = this.repository.updateCorrectiveActionStatus(
      incident.id,
      actionId,
      status,
      tenant,
    );
    if (!action) {
      throw new AppError('Corrective action not found', 404, 'CORRECTIVE_ACTION_NOT_FOUND');
    }
    return action;
  }
}

module.exports = { IncidentsService };
