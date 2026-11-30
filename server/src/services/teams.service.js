const { AppError } = require('../utils/AppError');

class TeamsService {
  constructor(repository, departmentsRepository) {
    this.repository = repository;
    this.departmentsRepository = departmentsRepository;
  }

  list(tenant, departmentId) {
    if (
      departmentId !== undefined
      && !this.departmentsRepository.findById(departmentId, tenant.organizationId)
    ) {
      throw new AppError('Department not found', 404, 'DEPARTMENT_NOT_FOUND');
    }
    return this.repository.list(tenant.organizationId, departmentId);
  }
}

module.exports = { TeamsService };
