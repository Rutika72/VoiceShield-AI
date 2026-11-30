const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/db/connection');
const { migrateDatabase } = require('../src/db/migrate');

const quietLogger = { info() {}, error() {} };

async function fixture(t) {
  const database = openDatabase(':memory:');
  migrateDatabase(database);
  const tenant = database.prepare(`
    SELECT o.id AS organizationId, w.id AS worksiteId
    FROM organizations o
    JOIN worksites w ON w.organization_id = o.id
    WHERE o.code = 'DEMO' AND w.code = 'MAIN'
  `).get();
  const category = database.prepare(
    'SELECT id, code FROM hazard_categories ORDER BY id LIMIT 1',
  ).get();
  const app = createApp({ database, corsOrigins: [], logger: quietLogger });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    database.close();
  });

  return { database, baseUrl, category, ...tenant };
}

function insertIncident(database, tenant, category, values) {
  return database.prepare(`
    INSERT INTO incidents (
      display_id, organization_id, worksite_id, original_transcript,
      selected_language, hazard_category, hazard_category_id,
      suggested_risk, status, is_demo
    ) VALUES (?, ?, ?, ?, 'en', ?, ?, ?, ?, 1)
  `).run(
    values.displayId,
    tenant.organizationId,
    tenant.worksiteId,
    values.transcript,
    category.code,
    category.id,
    values.risk,
    values.status,
  ).lastInsertRowid;
}

test('manager summary reports zero counts for an empty organization', async (t) => {
  const fixtureValues = await fixture(t);
  const response = await fetch(`${fixtureValues.baseUrl}/api/dashboard/summary`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.data, {
    totalIncidents: 0,
    openIncidents: 0,
    criticalSuggestedRisk: 0,
    openCorrectiveActions: 0,
  });
});

test('manager summary counts persisted incidents and unresolved actions', async (t) => {
  const fixtureValues = await fixture(t);
  const openIncidentId = insertIncident(fixtureValues.database, fixtureValues, fixtureValues.category, {
    displayId: 'VS-DASHBOARD-OPEN',
    transcript: 'Open critical report',
    risk: 'Critical',
    status: 'In Progress',
  });
  const resolvedIncidentId = insertIncident(fixtureValues.database, fixtureValues, fixtureValues.category, {
    displayId: 'VS-DASHBOARD-RESOLVED',
    transcript: 'Resolved low-risk report',
    risk: 'Low',
    status: 'Resolved',
  });

  const insertAction = fixtureValues.database.prepare(`
    INSERT INTO corrective_actions (
      organization_id, incident_id, title, instructions, status
    ) VALUES (?, ?, ?, ?, ?)
  `);
  insertAction.run(
    fixtureValues.organizationId,
    openIncidentId,
    'Inspect hazard',
    'Inspect the reported area',
    'In Progress',
  );
  insertAction.run(
    fixtureValues.organizationId,
    resolvedIncidentId,
    'Confirm repair',
    'Confirm the completed repair',
    'Resolved',
  );

  const industryId = fixtureValues.database.prepare(
    "SELECT id FROM industries WHERE code = 'MANUFACTURING'",
  ).get().id;
  const otherOrganizationId = Number(fixtureValues.database.prepare(`
    INSERT INTO organizations (code, name, default_industry_id)
    VALUES ('OTHER', 'Other Organization', ?)
  `).run(industryId).lastInsertRowid);
  const otherWorksiteId = Number(fixtureValues.database.prepare(`
    INSERT INTO worksites (organization_id, industry_id, code, name)
    VALUES (?, ?, 'OTHER-SITE', 'Other Site')
  `).run(otherOrganizationId, industryId).lastInsertRowid);
  const otherIncidentId = insertIncident(
    fixtureValues.database,
    { organizationId: otherOrganizationId, worksiteId: otherWorksiteId },
    fixtureValues.category,
    {
      displayId: 'VS-OTHER-CRITICAL',
      transcript: 'Other organization incident',
      risk: 'Critical',
      status: 'In Progress',
    },
  );
  insertAction.run(
    otherOrganizationId,
    otherIncidentId,
    'Other organization action',
    'This action must not appear in the demo summary',
    'New',
  );

  const response = await fetch(`${fixtureValues.baseUrl}/api/dashboard/summary`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.data, {
    totalIncidents: 2,
    openIncidents: 1,
    criticalSuggestedRisk: 1,
    openCorrectiveActions: 1,
  });
});
