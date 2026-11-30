class DashboardRepository {
  constructor(database) {
    this.database = database;
  }

  summary(organizationId, worksiteId) {
    const incidents = this.database.prepare(`
      SELECT COUNT(*) AS totalIncidents,
             COALESCE(SUM(CASE WHEN status != 'Resolved' THEN 1 ELSE 0 END), 0)
               AS openIncidents,
             COALESCE(SUM(CASE WHEN suggested_risk = 'Critical' THEN 1 ELSE 0 END), 0)
               AS criticalSuggestedRisk
      FROM incidents
      WHERE organization_id = ? AND worksite_id = ?
    `).get(organizationId, worksiteId);

    const actions = this.database.prepare(`
      SELECT COUNT(*) AS openCorrectiveActions
      FROM corrective_actions action
      JOIN incidents incident
        ON incident.id = action.incident_id
        AND incident.organization_id = action.organization_id
      WHERE action.organization_id = ?
        AND incident.worksite_id = ?
        AND action.status != 'Resolved'
    `).get(organizationId, worksiteId);

    return {
      totalIncidents: Number(incidents.totalIncidents),
      openIncidents: Number(incidents.openIncidents),
      criticalSuggestedRisk: Number(incidents.criticalSuggestedRisk),
      openCorrectiveActions: Number(actions.openCorrectiveActions),
    };
  }
}

module.exports = { DashboardRepository };
