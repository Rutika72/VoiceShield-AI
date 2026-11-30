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
    FROM organizations o JOIN worksites w ON w.organization_id = o.id
    WHERE o.code = 'DEMO' AND w.code = 'MAIN'
  `).get();
  const departmentInsert = database.prepare(
    'INSERT INTO departments (organization_id, name, code) VALUES (?, ?, ?)',
  );
  const departmentId = Number(
    departmentInsert.run(tenant.organizationId, 'Production', 'PROD').lastInsertRowid,
  );
  const teamId = Number(database.prepare(
    'INSERT INTO teams (organization_id, name, department_id) VALUES (?, ?, ?)',
  ).run(tenant.organizationId, 'Line A', departmentId).lastInsertRowid);

  const app = createApp({ database, corsOrigins: [], logger: quietLogger });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    database.close();
  });

  return { database, baseUrl, departmentId, teamId, ...tenant };
}

test('departments and teams are retrieved from SQLite with filtering', async (t) => {
  const f = await fixture(t);
  let response = await fetch(`${f.baseUrl}/api/departments`);
  let body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data[0].name, 'Production');

  response = await fetch(`${f.baseUrl}/api/teams?departmentId=${f.departmentId}`);
  body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data[0].name, 'Line A');

  response = await fetch(`${f.baseUrl}/api/teams?departmentId=999999`);
  body = await response.json();
  assert.equal(response.status, 404);
  assert.equal(body.success, false);
});

test('empty department and incident states are genuine', async (t) => {
  const database = openDatabase(':memory:');
  migrateDatabase(database);
  const app = createApp({ database, corsOrigins: [], logger: quietLogger });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    database.close();
  });

  const departments = await fetch(`${baseUrl}/api/departments`);
  assert.deepEqual((await departments.json()).data, []);
  const incidents = await fetch(`${baseUrl}/api/incidents`);
  const body = await incidents.json();
  assert.equal(body.pagination.total, 0);
  assert.equal(body.pagination.totalPages, 0);
  assert.deepEqual(body.data, []);
});

test('incident creation preserves transcript and creates initial history', async (t) => {
  const f = await fixture(t);
  const transcript = '  Machine 5 oil leakage  ';
  const response = await fetch(`${f.baseUrl}/api/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      originalTranscript: transcript,
      language: 'Hindi',
      departmentId: f.departmentId,
      teamId: f.teamId,
      machine: 'Machine 5',
      description: 'Oil leakage near Machine 5',
      anonymous: true,
    }),
  });
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(body.data.original_transcript, transcript);
  assert.match(body.data.display_id, /^VS-DEMO-MAIN-\d{4}-\d{6}$/);
  assert.equal(body.data.history[0].eventType, 'CREATED');

  const detail = await fetch(`${f.baseUrl}/api/incidents/${body.data.display_id}`);
  assert.equal(detail.status, 200);
  assert.equal((await detail.json()).data.history.length, 1);
});

test('incident creation rejects invalid references and status is transactional', async (t) => {
  const f = await fixture(t);
  let response = await fetch(`${f.baseUrl}/api/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      originalTranscript: 'A valid report',
      departmentId: 999999,
    }),
  });
  assert.equal(response.status, 404);

  response = await fetch(`${f.baseUrl}/api/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ originalTranscript: 'A valid report' }),
  });
  const created = await response.json();
  assert.equal(response.status, 201);

  response = await fetch(`${f.baseUrl}/api/incidents/${created.data.display_id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'In Progress', changedBy: 'Demo Manager', reason: 'Investigation started' }),
  });
  assert.equal(response.status, 400, 'client-provided identity is rejected');

  response = await fetch(`${f.baseUrl}/api/incidents/${created.data.display_id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'In Progress', reason: 'Investigation started' }),
  });
  const updated = await response.json();
  assert.equal(response.status, 200);
  assert.equal(updated.data.status, 'In Progress');
  assert.equal(updated.data.history.length, 2);
  assert.equal(updated.data.history[1].actor, 'Unauthenticated Demo Manager');

  response = await fetch(`${f.baseUrl}/api/incidents/${created.data.display_id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'Pending' }),
  });
  assert.equal(response.status, 409);
});

test('incident list supports real pagination, filters, sorting, and rejects injection', async (t) => {
  const f = await fixture(t);
  const references = [];
  for (let index = 0; index < 3; index += 1) {
    const response = await fetch(`${f.baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        originalTranscript: `Test incident ${index}`,
        departmentId: f.departmentId,
        teamId: f.teamId,
        language: 'English',
      }),
    });
    const created = await response.json();
    assert.equal(response.status, 201);
    references.push(created.data.display_id);
  }
  assert.equal(new Set(references).size, 3);
  assert.ok(references.every((reference) => /^VS-DEMO-MAIN-\d{4}-\d{6}$/.test(reference)));
  assert.deepEqual(
    references.map((reference) => reference.slice(-6)),
    ['000001', '000002', '000003'],
  );

  let response = await fetch(
    `${f.baseUrl}/api/incidents?page=1&limit=2&departmentId=${f.departmentId}&teamId=${f.teamId}&language=English&sortBy=createdAt&sortOrder=asc`,
  );
  let body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.length, 2);
  assert.equal(body.pagination.total, 3);
  assert.equal(body.pagination.totalPages, 2);

  response = await fetch(`${f.baseUrl}/api/incidents?sortBy=DROP_TABLE`);
  body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.success, false);
  assert.equal(body.error.code, 'VALIDATION_ERROR');
});

test('incident details and status rollback on history insertion failure', async (t) => {
  const f = await fixture(t);
  let response = await fetch(`${f.baseUrl}/api/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ originalTranscript: 'Rollback test' }),
  });
  const created = await response.json();

  f.database.exec(`
    CREATE TRIGGER fail_status_history
    BEFORE INSERT ON incident_history
    WHEN NEW.event_type = 'STATUS_CHANGED'
    BEGIN
      SELECT RAISE(ABORT, 'forced history failure');
    END
  `);

  response = await fetch(`${f.baseUrl}/api/incidents/${created.data.display_id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'Pending' }),
  });
  assert.equal(response.status, 409);
  const stored = f.database.prepare(
    'SELECT status FROM incidents WHERE display_id = ?',
  ).get(created.data.display_id);
  assert.equal(stored.status, 'New');
  assert.equal(created.data.history.length, 1);
});

test('incident reference counter and incident roll back when initial history fails', async (t) => {
  const f = await fixture(t);
  f.database.exec(`
    CREATE TRIGGER fail_initial_history
    BEFORE INSERT ON incident_history
    WHEN NEW.event_type = 'CREATED'
    BEGIN
      SELECT RAISE(ABORT, 'forced initial history failure');
    END
  `);

  let response = await fetch(`${f.baseUrl}/api/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ originalTranscript: 'Atomic reference test' }),
  });
  assert.equal(response.status, 409);
  assert.equal(f.database.prepare('SELECT COUNT(*) AS count FROM incidents').get().count, 0);
  assert.equal(
    f.database.prepare('SELECT COUNT(*) AS count FROM incident_reference_counters').get().count,
    0,
  );

  f.database.exec('DROP TRIGGER fail_initial_history');
  response = await fetch(`${f.baseUrl}/api/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ originalTranscript: 'Atomic reference test' }),
  });
  const created = await response.json();
  assert.equal(response.status, 201);
  assert.match(created.data.display_id, /^VS-DEMO-MAIN-\d{4}-000001$/);
});
