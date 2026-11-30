const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/db/connection');
const { migrateDatabase } = require('../src/db/migrate');

const quietLogger = { info() {}, warn() {}, error() {} };
const jsonHeaders = { 'Content-Type': 'application/json' };

test('worker-to-manager incident workflow works end to end on :memory:', async (t) => {
  const database = openDatabase(':memory:');
  migrateDatabase(database);
  const organization = database.prepare(
    "SELECT id FROM organizations WHERE code = 'DEMO'",
  ).get();
  const departmentId = Number(database.prepare(
    'INSERT INTO departments (organization_id, name, code) VALUES (?, ?, ?)',
  ).run(organization.id, 'Production', 'PROD').lastInsertRowid);
  const teamId = Number(database.prepare(
    'INSERT INTO teams (organization_id, name, department_id) VALUES (?, ?, ?)',
  ).run(organization.id, 'Line A', departmentId).lastInsertRowid);

  // No Gemini provider is configured, so this app never calls an external service.
  const app = createApp({ database, corsOrigins: [], logger: quietLogger });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const api = `http://127.0.0.1:${server.address().port}/api`;
  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    database.close();
  });

  const transcript = 'Oil leakage near Machine 5 on the production floor';
  const createResponse = await fetch(`${api}/incidents`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      originalTranscript: transcript,
      language: 'English',
      departmentId,
      teamId,
      machine: 'Machine 5',
      anonymous: true,
    }),
  });
  const created = (await createResponse.json()).data;
  assert.equal(createResponse.status, 201);
  assert.match(created.display_id, /^VS-DEMO-MAIN-\d{4}-\d{6}$/);
  assert.equal(created.original_transcript, transcript);
  const incidentId = created.display_id;

  const listResponse = await fetch(`${api}/incidents`);
  const list = await listResponse.json();
  assert.equal(listResponse.status, 200);
  assert.equal(list.pagination.total, 1);
  assert.equal(list.data[0].display_id ?? list.data[0].displayId, incidentId);

  const detailResponse = await fetch(`${api}/incidents/${incidentId}`);
  const detail = (await detailResponse.json()).data;
  assert.equal(detailResponse.status, 200);
  assert.equal(detail.original_transcript, transcript);
  assert.equal(detail.status, 'New');
  assert.equal(detail.history[0].eventType, 'CREATED');

  const statusResponse = await fetch(`${api}/incidents/${incidentId}/status`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ status: 'In Progress', reason: 'Investigating' }),
  });
  assert.equal(statusResponse.status, 200);
  assert.equal((await statusResponse.json()).data.status, 'In Progress');

  const invalidStatus = await fetch(`${api}/incidents/${incidentId}/status`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ status: 'New' }),
  });
  assert.ok(invalidStatus.status >= 400 && invalidStatus.status < 500);

  const actionResponse = await fetch(`${api}/incidents/${incidentId}/actions`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      title: 'Clean spill and repair seal',
      instructions: 'Isolate Machine 5, clean the oil and replace the seal.',
      assignedTeamId: teamId,
      deadline: '2030-12-31',
    }),
  });
  const action = (await actionResponse.json()).data;
  assert.equal(actionResponse.status, 201);
  assert.equal(action.status, 'New');

  for (const status of ['In Progress', 'Resolved']) {
    const response = await fetch(
      `${api}/incidents/${incidentId}/actions/${action.id}/status`,
      { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ status }) },
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.status, status);
  }

  const finalDetail = (await (await fetch(`${api}/incidents/${incidentId}`)).json()).data;
  assert.equal(finalDetail.correctiveActions.length, 1);
  assert.equal(finalDetail.correctiveActions[0].status, 'Resolved');
  assert.equal(finalDetail.status, 'In Progress', 'resolving an action must not resolve the incident');
  const events = finalDetail.history.map((entry) => entry.eventType);
  for (const expected of [
    'CREATED',
    'STATUS_CHANGED',
    'CORRECTIVE_ACTION_CREATED',
    'CORRECTIVE_ACTION_STATUS_CHANGED',
  ]) {
    assert.ok(events.includes(expected), `history should include ${expected}`);
  }
});
