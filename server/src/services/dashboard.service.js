class DashboardService {
  constructor(repository) {
    this.repository = repository;
  }

  summary(tenant) {
    return this.repository.summary(tenant.organizationId, tenant.worksiteId);
  }
}

module.exports = { DashboardService };
