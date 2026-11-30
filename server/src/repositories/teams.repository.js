class TeamsRepository {
  constructor(database) {
    this.database = database;
  }

  list(organizationId, departmentId) {
    if (departmentId !== undefined) {
      return this.database.prepare(`
        SELECT id, name, department_id AS departmentId, created_at AS createdAt
        FROM teams
        WHERE organization_id = ? AND department_id = ?
        ORDER BY name ASC
      `).all(organizationId, departmentId);
    }

    return this.database.prepare(`
      SELECT id, name, department_id AS departmentId, created_at AS createdAt
      FROM teams
      WHERE organization_id = ?
      ORDER BY name ASC
    `).all(organizationId);
  }

  findById(id, organizationId) {
    return this.database.prepare(
      'SELECT id, name, department_id AS departmentId, organization_id AS organizationId FROM teams WHERE id = ? AND organization_id = ?',
    ).get(id, organizationId);
  }
}

module.exports = { TeamsRepository };
