const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/db/connection');
const { migrateDatabase } = require('../src/db/migrate');

const quietLogger = { info() {}, error() {} };

async function listen(t, database, tenantContext) {
  const app = createApp({
    database,
    corsOrigins: [],
    logger: quietLogger,
    tenantContext,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));
  return `http://127.0.0.1:${server.address().port}/api`;
}

async function postIncident(baseUrl, transcript) {
  return fetch(`${baseUrl}/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ originalTranscript: transcript }),
  });
}

test('manager operations are restricted to the configured worksite', async (t) => {
  const database = openDatabase(':memory:');
  migrateDatabase(database);
  t.after(() => database.close());

  const mainTenant = database.prepare(`
    SELECT o.id AS organizationId, w.id AS worksiteId, w.industry_id AS industryId
    FROM organizations o
    JOIN worksites w ON w.organization_id = o.id
    WHERE o.code = 'DEMO' AND w.code = 'MAIN'
  `).get();
  assert.ok(mainTenant, 'the seeded DEMO/MAIN tenant must resolve');

  const alternateWorksiteId = Number(database.prepare(`
    INSERT INTO worksites (organization_id, industry_id, code, name)
    VALUES (?, ?, 'ALT', 'Alternate Demo Site')
  `).run(
    mainTenant.organizationId,
    mainTenant.industryId,
  ).lastInsertRowid);

  const mainApi = await listen(t, database, {
    organizationCode: 'DEMO',
    worksiteCode: 'MAIN',
  });
  const alternateApi = await listen(t, database, {
    organizationCode: 'DEMO',
    worksiteCode: 'ALT',
  });
  const unavailableApi = await listen(t, database, {
    organizationCode: 'DEMO',
    worksiteCode: 'MISSING',
  });

  const mainCreate = await postIncident(mainApi, 'Main-site report');
  const mainIncident = (await mainCreate.json()).data;
  assert.equal(mainCreate.status, 201);

  const alternateCreate = await postIncident(alternateApi, 'Alternate-site report');
  const alternateIncident = (await alternateCreate.json()).data;
  assert.equal(alternateCreate.status, 201);

  const alternateActionResponse = await fetch(
    `${alternateApi}/incidents/${alternateIncident.display_id}/actions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Alternate-site action',
        instructions: 'Must remain isolated from MAIN',
      }),
    },
  );
  const alternateAction = (await alternateActionResponse.json()).data;
  assert.equal(alternateActionResponse.status, 201);

  const alternateActionStatus = await fetch(
    `${alternateApi}/incidents/${alternateIncident.display_id}/actions/${alternateAction.id}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'In Progress' }),
    },
  );
  assert.equal(alternateActionStatus.status, 200);

  const mainListResponse = await fetch(`${mainApi}/incidents`);
  const mainList = await mainListResponse.json();
  assert.equal(mainListResponse.status, 200);
  assert.equal(mainList.pagination.total, 1);
  assert.equal(mainList.data[0].display_id, mainIncident.display_id);

  const clientSelectedWorksiteResponse = await fetch(
    `${mainApi}/incidents?worksiteId=${alternateWorksiteId}`,
  );
  assert.equal(clientSelectedWorksiteResponse.status, 400);

  const mainSummary = await (await fetch(`${mainApi}/dashboard/summary`)).json();
  assert.equal(mainSummary.data.totalIncidents, 1);
  assert.equal(mainSummary.data.openCorrectiveActions, 0);
  const alternateSummary = await (await fetch(`${alternateApi}/dashboard/summary`)).json();
  assert.equal(alternateSummary.data.totalIncidents, 1);
  assert.equal(alternateSummary.data.openCorrectiveActions, 1);

  const crossSiteDetail = await fetch(
    `${mainApi}/incidents/${alternateIncident.display_id}`,
  );
  assert.equal(crossSiteDetail.status, 404);

  const crossSiteIncidentStatus = await fetch(
    `${mainApi}/incidents/${alternateIncident.display_id}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'In Progress' }),
    },
  );
  assert.equal(crossSiteIncidentStatus.status, 404);

  const crossSiteActionCreate = await fetch(
    `${mainApi}/incidents/${alternateIncident.display_id}/actions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Unauthorized action',
        instructions: 'Must not be created',
      }),
    },
  );
  assert.equal(crossSiteActionCreate.status, 404);

  const crossSiteActionUpdate = await fetch(
    `${mainApi}/incidents/${alternateIncident.display_id}/actions/${alternateAction.id}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Resolved' }),
    },
  );
  assert.equal(crossSiteActionUpdate.status, 404);

  const spoofedActorResponse = await fetch(
    `${mainApi}/incidents/${mainIncident.display_id}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Pending', changedBy: 'Authenticated Admin' }),
    },
  );
  assert.equal(spoofedActorResponse.status, 400);

  const mainStatusResponse = await fetch(
    `${mainApi}/incidents/${mainIncident.display_id}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Pending' }),
    },
  );
  const updatedMainIncident = (await mainStatusResponse.json()).data;
  assert.equal(mainStatusResponse.status, 200);
  assert.equal(updatedMainIncident.history.at(-1).actor, 'Unauthenticated Demo Manager');

  const unavailableResponse = await fetch(`${unavailableApi}/incidents`);
  assert.equal(unavailableResponse.status, 503);

  assert.equal(
    database.prepare('SELECT status FROM incidents WHERE id = ?').get(alternateIncident.id).status,
    'New',
  );
  assert.equal(
    database.prepare('SELECT status FROM corrective_actions WHERE id = ?')
      .get(alternateAction.id).status,
    'In Progress',
  );
  assert.equal(
    database.prepare(`
      SELECT COUNT(*) AS count FROM corrective_actions
      WHERE incident_id = ? AND title = 'Unauthorized action'
    `).get(alternateIncident.id).count,
    0,
  );
  const alternateHistoryActors = database.prepare(`
    SELECT actor FROM incident_history WHERE incident_id = ?
  `).all(alternateIncident.id).map((row) => row.actor);
  assert.ok(alternateHistoryActors.includes('Unauthenticated Demo Manager'));
  assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
});
