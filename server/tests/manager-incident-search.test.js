const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const test = require('node:test');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/db/connection');

const databasePath = path.resolve(process.env.DATABASE_PATH || '');
const quietLogger = { info() {}, error() {} };

async function fixture(t) {
  assert.ok(process.env.DATABASE_PATH, 'DATABASE_PATH must be explicitly set for isolated E2E tests');
  assert.equal(path.basename(databasePath), 'voiceshield-e2e.sqlite');
  assert.notEqual(databasePath, path.resolve(__dirname, '../data/voiceshield.sqlite'));
  assert.ok(fs.existsSync(databasePath), 'isolated E2E database must exist');
  const database = openDatabase(databasePath);
  const tenant = database.prepare(`
    SELECT id AS organizationId
    FROM organizations
    WHERE code = 'DEMO'
  `).get();
  assert.ok(tenant, 'E2E database must contain the configured demo organization');

  const app = createApp({
    database,
    corsOrigins: [],
    logger: quietLogger,
    tenantContext: { organizationCode: 'DEMO', worksiteCode: 'MAIN' },
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    database.close();
  });

  return { database, baseUrl, organizationId: tenant.organizationId };
}

test('incident search matches stored display IDs and transcript text', async (t) => {
  const { database, baseUrl, organizationId } = await fixture(t);
  const incident = database.prepare(`
    SELECT display_id AS displayId, original_transcript AS transcript
    FROM incidents
    WHERE organization_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `).get(organizationId);
  assert.ok(incident, 'E2E database must contain an incident for read-only search checks');

  const idResponse = await fetch(
    `${baseUrl}/api/incidents?search=${encodeURIComponent(incident.displayId)}`,
  );
  const idBody = await idResponse.json();
  assert.equal(idResponse.status, 200);
  assert.equal(idBody.pagination.total, 1);
  assert.equal(idBody.data[0].display_id, incident.displayId);

  const transcriptTerm = incident.transcript.trim().split(/\s+/)[0];
  const transcriptResponse = await fetch(
    `${baseUrl}/api/incidents?search=${encodeURIComponent(transcriptTerm)}`,
  );
  const transcriptBody = await transcriptResponse.json();
  assert.equal(transcriptResponse.status, 200);
  assert.ok(transcriptBody.data.some((row) => row.display_id === incident.displayId));
});

test('incident filters accept Unassessed risk and reject blank searches', async (t) => {
  const { baseUrl } = await fixture(t);
  const riskResponse = await fetch(`${baseUrl}/api/incidents?riskLevel=Unassessed`);
  assert.equal(riskResponse.status, 200);

  const invalidResponse = await fetch(`${baseUrl}/api/incidents?search=%20%20`);
  assert.equal(invalidResponse.status, 400);
});
