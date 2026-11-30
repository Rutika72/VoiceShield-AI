class DepartmentsService {
  constructor(repository) {
    this.repository = repository;
  }

  list(tenant) {
    return this.repository.list(tenant.organizationId);
  }
}

module.exports = { DepartmentsService };
