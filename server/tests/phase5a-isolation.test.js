const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/db/connection');
const { migrateDatabase } = require('../src/db/migrate');
const { createV2Fixture } = require('./helpers/v2Fixture');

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
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}/api`;
}

async function postIncident(baseUrl, body) {
  return fetch(`${baseUrl}/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('all tenant APIs and dependent database relationships isolate organizations', async (t) => {
  const database = openDatabase(':memory:');
  migrateDatabase(database);
  const organizationA = database.prepare(`
    SELECT id FROM organizations WHERE code = 'DEMO'
  `).get().id;
  const industryOther = database.prepare(`
    SELECT id FROM industries WHERE code = 'OTHER'
  `).get().id;
  const organizationB = Number(database.prepare(`
    INSERT INTO organizations (code, name, default_industry_id)
    VALUES ('ORG2', 'Second Organization', ?)
  `).run(industryOther).lastInsertRowid);
  const worksiteB = Number(database.prepare(`
    INSERT INTO worksites (organization_id, industry_id, code, name)
    VALUES (?, ?, 'SITE2', 'Second Site')
  `).run(organizationB, industryOther).lastInsertRowid);
  const departmentA = Number(database.prepare(`
    INSERT INTO departments (organization_id, name, code)
    VALUES (?, 'Operations', 'OPS')
  `).run(organizationA).lastInsertRowid);
  const teamA = Number(database.prepare(`
    INSERT INTO teams (organization_id, name, department_id)
    VALUES (?, 'Operations Team', ?)
  `).run(organizationA, departmentA).lastInsertRowid);
  const departmentB = Number(database.prepare(`
    INSERT INTO departments (organization_id, name, code)
    VALUES (?, 'Operations', 'OPS')
  `).run(organizationB).lastInsertRowid);
  const teamB = Number(database.prepare(`
    INSERT INTO teams (organization_id, name, department_id)
    VALUES (?, 'Operations Team', ?)
  `).run(organizationB, departmentB).lastInsertRowid);

  const baseA = await listen(t, database, {
    organizationCode: 'DEMO',
    worksiteCode: 'MAIN',
  });
  const baseB = await listen(t, database, {
    organizationCode: 'ORG2',
    worksiteCode: 'SITE2',
  });
  t.after(() => database.close());

  const departmentsA = await (await fetch(`${baseA}/departments`)).json();
  const departmentsB = await (await fetch(`${baseB}/departments`)).json();
  assert.deepEqual(departmentsA.data.map((item) => item.id), [departmentA]);
  assert.deepEqual(departmentsB.data.map((item) => item.id), [departmentB]);

  const teamsA = await (await fetch(`${baseA}/teams`)).json();
  const teamsB = await (await fetch(`${baseB}/teams`)).json();
  assert.deepEqual(teamsA.data.map((item) => item.id), [teamA]);
  assert.deepEqual(teamsB.data.map((item) => item.id), [teamB]);

  const incidentResponseA = await postIncident(baseA, {
    originalTranscript: 'Organization A safety report',
    departmentId: departmentA,
    teamId: teamA,
  });
  const incidentA = (await incidentResponseA.json()).data;
  assert.equal(incidentResponseA.status, 201);

  const incidentResponseB = await postIncident(baseB, {
    originalTranscript: 'Organization B safety report',
    departmentId: departmentB,
    teamId: teamB,
  });
  const incidentB = (await incidentResponseB.json()).data;
  assert.equal(incidentResponseB.status, 201);
  assert.notEqual(incidentA.display_id, incidentB.display_id);

  for (const [baseUrl, expectedId] of [[baseA, incidentA.id], [baseB, incidentB.id]]) {
    const listResponse = await fetch(`${baseUrl}/incidents?page=1&limit=1`);
    const list = await listResponse.json();
    assert.equal(listResponse.status, 200);
    assert.equal(list.pagination.total, 1);
    assert.equal(list.data.length, 1);
    assert.equal(list.data[0].id, expectedId);
  }

  const actionId = Number(database.prepare(`
    INSERT INTO corrective_actions (
      organization_id, incident_id, title, instructions, assigned_team_id
    ) VALUES (?, ?, 'A scoped action', 'Only visible to its organization', ?)
  `).run(organizationA, incidentA.id, teamA).lastInsertRowid);
  const detailAResponse = await fetch(`${baseA}/incidents/${incidentA.display_id}`);
  const detailA = await detailAResponse.json();
  assert.equal(detailAResponse.status, 200);
  assert.equal(detailA.data.correctiveActions.length, 1);
  assert.equal(detailA.data.history.length, 1);

  let response = await fetch(`${baseA}/incidents?organizationId=${organizationB}`);
  assert.equal(response.status, 400, 'client organization IDs are rejected, not trusted');
  response = await fetch(`${baseA}/departments?organizationId=${organizationB}`);
  assert.equal(response.status, 400);
  response = await postIncident(baseA, {
    originalTranscript: 'Client cannot select a tenant',
    organizationId: organizationB,
  });
  assert.equal(response.status, 400);

  response = await fetch(`${baseA}/incidents/${incidentB.display_id}`);
  assert.equal(response.status, 404);
  response = await fetch(`${baseA}/incidents/${incidentB.display_id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'In Progress' }),
  });
  assert.equal(response.status, 404);
  response = await fetch(`${baseA}/incidents/${incidentB.display_id}/actions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Cross-organization', instructions: 'Must fail' }),
  });
  assert.equal(response.status, 404);
  response = await fetch(`${baseA}/incidents/${incidentA.display_id}/actions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Cross-organization team',
      instructions: 'Must fail',
      assignedTeamId: teamB,
    }),
  });
  assert.equal(response.status, 404);
  response = await fetch(
    `${baseB}/incidents/${incidentA.display_id}/actions/${actionId}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'In Progress' }),
    },
  );
  assert.equal(response.status, 404);

  response = await fetch(`${baseA}/teams?departmentId=${departmentB}`);
  assert.equal(response.status, 404);
  response = await fetch(
    `${baseA}/incidents?departmentId=${departmentB}`,
  );
  assert.equal(response.status, 404);
  response = await fetch(`${baseA}/incidents?teamId=${teamB}`);
  assert.equal(response.status, 404);
  response = await fetch(`${baseA}/incidents?worksiteId=${worksiteB}`);
  assert.equal(response.status, 400, 'client-supplied worksite IDs are rejected');

  response = await postIncident(baseA, {
    originalTranscript: 'Cross-organization team must be rejected',
    departmentId: departmentA,
    teamId: teamB,
  });
  assert.equal(response.status, 404);

  assert.throws(() => database.prepare(`
    INSERT INTO corrective_actions (
      organization_id, incident_id, title, instructions, assigned_team_id
    ) VALUES (?, ?, 'Wrong tenant action', 'Must fail', ?)
  `).run(organizationA, incidentA.id, teamB), { code: 'ERR_SQLITE_ERROR' });

  assert.throws(() => database.prepare(`
    INSERT INTO incident_history (
      organization_id, incident_id, event_type, actor
    ) VALUES (?, ?, 'CROSS_TENANT_TEST', 'test')
  `).run(organizationB, incidentA.id), { code: 'ERR_SQLITE_ERROR' });

  assert.throws(() => database.prepare(`
    INSERT INTO recurrence_links (
      organization_id, incident_id, related_incident_id, matching_reasons
    ) VALUES (?, ?, ?, 'Cross-organization link')
  `).run(organizationA, incidentA.id, incidentB.id), { code: 'ERR_SQLITE_ERROR' });

  assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
});

test('Phase 4 display references still resolve after upgrading a v2 database', async (t) => {
  const database = openDatabase(':memory:');
  createV2Fixture(database);
  migrateDatabase(database);
  const baseUrl = await listen(t, database, {
    organizationCode: 'DEMO',
    worksiteCode: 'MAIN',
  });
  t.after(() => database.close());

  const response = await fetch(`${baseUrl}/incidents/VS-2026-E5BA2AB3`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.display_id, 'VS-2026-E5BA2AB3');
  assert.equal(body.data.original_transcript, 'Machine 5 oil leakage verification incident 1');
  assert.equal(body.data.status, 'In Progress');
  assert.equal(body.data.history.length, 2);
  assert.equal(body.data.correctiveActions.length, 1);
});
