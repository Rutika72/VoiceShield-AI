const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const test = require('node:test');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/db/connection');

const databasePath = path.resolve(process.env.DATABASE_PATH || '');
const quietLogger = { info() {}, error() {} };
const allowedIncidentTransitions = {
  New: ['Pending', 'In Progress'],
  Pending: ['In Progress', 'Resolved'],
  'In Progress': ['Resolved'],
  Resolved: [],
};

test('corrective actions and incident workflow persist history on an isolated E2E database', async (t) => {
  assert.ok(process.env.DATABASE_PATH, 'DATABASE_PATH must be explicitly set for isolated E2E tests');
  assert.equal(
    path.basename(databasePath),
    'voiceshield-e2e.sqlite',
    'integration tests must use an E2E database or its isolated copy',
  );
  assert.notEqual(
    databasePath,
    path.resolve(__dirname, '../data/voiceshield.sqlite'),
    'integration tests must not use the protected original database',
  );
  assert.ok(fs.existsSync(databasePath), 'isolated E2E database must exist');

  const database = openDatabase(databasePath);
  const tenant = database.prepare(`
    SELECT o.id AS organizationId, w.id AS worksiteId
    FROM organizations o
    JOIN worksites w ON w.organization_id = o.id
    WHERE o.code = 'DEMO' AND w.code = 'MAIN'
  `).get();
  assert.ok(tenant, 'E2E database must contain the configured demo tenant');

  const incident = database.prepare(`
    SELECT id, display_id AS displayId, status, updated_at AS updatedAt
    FROM incidents
    WHERE organization_id = ? AND worksite_id = ?
      AND status IN ('New', 'Pending', 'In Progress')
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `).get(tenant.organizationId, tenant.worksiteId);
  assert.ok(incident, 'E2E database needs an incident with a valid next status');

  const team = database.prepare(`
    SELECT id FROM teams WHERE organization_id = ? ORDER BY id ASC LIMIT 1
  `).get(tenant.organizationId);
  const token = `STEP3-${randomUUID()}`;
  const app = createApp({
    database,
    corsOrigins: [],
    logger: quietLogger,
    tenantContext: { organizationCode: 'DEMO', worksiteCode: 'MAIN' },
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    database.close();
  });

  try {
    const createResponse = await fetch(`${baseUrl}/incidents/${incident.displayId}/actions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: token,
        instructions: 'Temporary integration-test action; removed after verification.',
        assignedTeamId: team?.id || null,
        deadline: '2030-12-31',
      }),
    });
    const createdBody = await createResponse.json();
    assert.equal(createResponse.status, 201);
    assert.equal(createdBody.data.status, 'New');
    assert.equal(createdBody.data.deadline, '2030-12-31');
    const actionId = createdBody.data.id;

    const invalidCreateResponse = await fetch(
      `${baseUrl}/incidents/${incident.displayId}/actions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '   ', instructions: 'Missing a valid title' }),
      },
    );
    assert.equal(invalidCreateResponse.status, 400);

    const inProgressResponse = await fetch(
      `${baseUrl}/incidents/${incident.displayId}/actions/${actionId}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'In Progress' }),
      },
    );
    const inProgressBody = await inProgressResponse.json();
    assert.equal(inProgressResponse.status, 200);
    assert.equal(inProgressBody.data.status, 'In Progress');

    const resolvedResponse = await fetch(
      `${baseUrl}/incidents/${incident.displayId}/actions/${actionId}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Resolved' }),
      },
    );
    const resolvedBody = await resolvedResponse.json();
    assert.equal(resolvedResponse.status, 200);
    assert.equal(resolvedBody.data.status, 'Resolved');
    assert.ok(resolvedBody.data.completedAt);

    const nextIncidentStatus = allowedIncidentTransitions[incident.status][0];
    const incidentStatusResponse = await fetch(
      `${baseUrl}/incidents/${incident.displayId}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: nextIncidentStatus,
          reason: token,
        }),
      },
    );
    const incidentStatusBody = await incidentStatusResponse.json();
    assert.equal(incidentStatusResponse.status, 200);
    assert.equal(incidentStatusBody.data.status, nextIncidentStatus);

    const detailResponse = await fetch(`${baseUrl}/incidents/${incident.displayId}`);
    const detailBody = await detailResponse.json();
    assert.equal(detailResponse.status, 200);
    assert.equal(
      detailBody.data.correctiveActions.find((action) => action.id === actionId).status,
      'Resolved',
    );
    assert.ok(detailBody.data.history.some(
      (entry) => entry.eventType === 'CORRECTIVE_ACTION_CREATED'
        && entry.details.includes(token),
    ));
    assert.ok(detailBody.data.history.some(
      (entry) => entry.eventType === 'CORRECTIVE_ACTION_STATUS_CHANGED'
        && entry.details.includes(token),
    ));
    assert.ok(detailBody.data.history.some(
      (entry) => entry.eventType === 'STATUS_CHANGED' && entry.details === token,
    ));
    assert.ok(detailBody.data.history
      .filter((entry) => entry.details.includes(token))
      .every((entry) => entry.actor === 'Unauthenticated Demo Manager'));
    assert.equal(
      detailBody.data.status,
      nextIncidentStatus,
      'resolving an action must not automatically resolve the incident',
    );
  } finally {
    database.exec('BEGIN IMMEDIATE');
    try {
      database.prepare(`
        DELETE FROM incident_history
        WHERE organization_id = ? AND incident_id = ?
          AND instr(COALESCE(details, ''), ?) > 0
      `).run(tenant.organizationId, incident.id, token);
      database.prepare(`
        DELETE FROM corrective_actions
        WHERE organization_id = ? AND incident_id = ? AND title = ?
      `).run(tenant.organizationId, incident.id, token);
      database.prepare(`
        UPDATE incidents SET status = ?, updated_at = ?
        WHERE id = ? AND organization_id = ?
      `).run(incident.status, incident.updatedAt, incident.id, tenant.organizationId);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
});
