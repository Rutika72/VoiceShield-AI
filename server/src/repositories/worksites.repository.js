class WorksitesRepository {
  constructor(database) {
    this.database = database;
  }

  findById(id, organizationId) {
    return this.database.prepare(`
      SELECT id, organization_id AS organizationId, code, name
      FROM worksites
      WHERE id = ? AND organization_id = ?
    `).get(id, organizationId);
  }
}

module.exports = { WorksitesRepository };
