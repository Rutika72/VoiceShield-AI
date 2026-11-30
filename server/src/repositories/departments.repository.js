class DepartmentsRepository {
  constructor(database) {
    this.database = database;
  }

  list(organizationId) {
    return this.database.prepare(`
      SELECT id, name, code, created_at AS createdAt
      FROM departments
      WHERE organization_id = ?
      ORDER BY name ASC
    `).all(organizationId);
  }

  findById(id, organizationId) {
    return this.database.prepare(
      'SELECT id, name, code, organization_id AS organizationId FROM departments WHERE id = ? AND organization_id = ?',
    ).get(id, organizationId);
  }
}

module.exports = { DepartmentsRepository };
