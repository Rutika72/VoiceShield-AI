const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { once } = require('node:events');
const test = require('node:test');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/db/connection');
const { migrateDatabase } = require('../src/db/migrate');
const { createErrorHandler } = require('../src/middleware/errorHandler');
const { main } = require('../src/server');

const quietLogger = {
  info() {},
  error() {},
};

async function createTestServer() {
  const database = openDatabase(':memory:');
  migrateDatabase(database);
  const app = createApp({ database, corsOrigins: [], logger: quietLogger });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  return {
    app,
    database,
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
}

function closeHttpServer(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

test('health endpoint returns the application and live database status', async (t) => {
  const fixture = await createTestServer();
  t.after(() => {
    fixture.database.close();
    return closeHttpServer(fixture.server);
  });

  const response = await fetch(`${fixture.baseUrl}/api/health`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.application, 'VoiceShield AI');
  assert.equal(body.apiStatus, 'ok');
  assert.equal(body.databaseStatus, 'connected');
  assert.ok(Number.isFinite(Date.parse(body.timestamp)));
  assert.ok(body.timestamp.endsWith('Z'));
});

test('health endpoint reports a real database connectivity failure', async (t) => {
  const fixture = await createTestServer();
  t.after(() => closeHttpServer(fixture.server));
  fixture.database.close();

  const response = await fetch(`${fixture.baseUrl}/api/health`);
  const body = await response.json();

  assert.equal(response.status, 503);
  assert.equal(body.success, false);
  assert.equal(body.error.code, 'DATABASE_UNAVAILABLE');
  assert.equal(body.error.message, 'Database connectivity check failed');
  assert.equal(JSON.stringify(body).includes('stack'), false);
});

test('unknown routes use the centralized 404 response', async (t) => {
  const fixture = await createTestServer();
  t.after(() => {
    fixture.database.close();
    return closeHttpServer(fixture.server);
  });

  const response = await fetch(`${fixture.baseUrl}/api/not-a-route`);
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.deepEqual(body, {
    success: false,
    error: { code: 'NOT_FOUND', message: 'Route not found' },
  });
});

test('centralized error handling does not expose unexpected error details', () => {
  let responseBody;
  let responseStatus;
  const response = {
    headersSent: false,
    status(statusCode) {
      responseStatus = statusCode;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  createErrorHandler({ logger: quietLogger })(
    new Error('private database path'),
    {},
    response,
    () => assert.fail('Unexpected error delegation'),
  );

  assert.equal(responseStatus, 500);
  assert.deepEqual(responseBody, {
    success: false,
    error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' },
  });
  assert.equal(JSON.stringify(responseBody).includes('private database path'), false);
});

test('migrations are repeatable and foreign keys are enabled on open', () => {
  const database = openDatabase(':memory:');
  try {
    assert.equal(database.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.deepEqual(migrateDatabase(database), { applied: true, version: 14 });
    assert.deepEqual(migrateDatabase(database), { applied: false, version: 14 });
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count,
      14,
    );
  } finally {
    database.close();
  }
});

test('recurrence links enforce pair uniqueness, non-self links, and foreign keys', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const tenant = database.prepare(`
      SELECT o.id AS organizationId, w.id AS worksiteId
      FROM organizations o JOIN worksites w ON w.organization_id = o.id
      WHERE o.code = 'DEMO' AND w.code = 'MAIN'
    `).get();
    const otherCategoryId = database.prepare(
      'SELECT id FROM hazard_categories WHERE code = ?',
    ).get('OTHER').id;
    const insertIncident = database.prepare(`
      INSERT INTO incidents (
        organization_id, worksite_id,
        display_id,
        original_transcript,
        selected_language,
        hazard_category,
        hazard_category_id,
        suggested_risk
      ) VALUES (?, ?, ?, ?, 'English', 'Other', ?, 'Low')
    `);
    const firstIncident = Number(insertIncident.run(
      tenant.organizationId, tenant.worksiteId, 'VS-1', 'A test report', otherCategoryId,
    ).lastInsertRowid);
    const secondIncident = Number(insertIncident.run(
      tenant.organizationId, tenant.worksiteId, 'VS-2', 'Another test report', otherCategoryId,
    ).lastInsertRowid);
    const insertLink = database.prepare(`
      INSERT INTO recurrence_links (
        organization_id, incident_id, related_incident_id, matching_reasons
      ) VALUES (?, ?, ?, ?)
    `);

    insertLink.run(tenant.organizationId, firstIncident, secondIncident, 'Test match');
    assert.throws(
      () => insertLink.run(
        tenant.organizationId, firstIncident, secondIncident, 'Duplicate match',
      ),
      { code: 'ERR_SQLITE_ERROR' },
    );
    assert.throws(
      () => insertLink.run(
        tenant.organizationId, firstIncident, firstIncident, 'Self match',
      ),
      { code: 'ERR_SQLITE_ERROR' },
    );
    assert.throws(
      () => insertLink.run(
        tenant.organizationId, firstIncident, 99999, 'Missing incident',
      ),
      { code: 'ERR_SQLITE_ERROR' },
    );
  } finally {
    database.close();
  }
});

test('server starts, serves health, and shuts down cleanly', async () => {
  const signalSource = new EventEmitter();
  const running = await main({
    config: {
      ...require('../src/config/env').env,
      host: '127.0.0.1',
      port: 0,
      databasePath: ':memory:',
      corsOrigins: [],
    },
    logger: quietLogger,
    signalSource,
    onShutdownError(error) {
      assert.fail(`Unexpected shutdown error: ${error.message}`);
    },
  });

  try {
    const address = running.server.address();
    const response = await fetch(`http://127.0.0.1:${address.port}/api/health`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.databaseStatus, 'connected');

    signalSource.emit('SIGTERM');
    await running.shutdownHandlers.waitForShutdown();
  } finally {
    if (running.server.listening) {
      await running.shutdown();
    }
  }

  assert.equal(running.server.listening, false);
  await running.shutdown();
});
