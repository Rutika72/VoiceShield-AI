const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/db/connection');
const { migrateDatabase } = require('../src/db/migrate');
const { createV2Fixture } = require('./helpers/v2Fixture');

const quietLogger = { info() {}, error() {} };

function schemaSignature(database) {
  return database.prepare(`
    SELECT type, name, tbl_name, sql
    FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'
      AND name <> 'schema_migrations'
    ORDER BY type, name
  `).all();
}

async function createApi(t, database, tenantContext) {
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

test('fresh, v2-upgraded, and v5-upgraded databases have equivalent final schemas', () => {
  const fresh = openDatabase(':memory:');
  const fromV2 = openDatabase(':memory:');
  const fromV5 = openDatabase(':memory:');
  try {
    migrateDatabase(fresh);
    createV2Fixture(fromV2);
    const originalIncidents = fromV2.prepare(`
      SELECT id, display_id, original_transcript, normalized_summary,
             selected_language, hazard_category, issue_description, machine,
             department_id, team_id, location, mentioned_time, worker_name,
             anonymous, suggested_risk, approved_risk, risk_explanation,
             human_verification_status, status, created_at, updated_at
      FROM incidents ORDER BY id
    `).all();
    const originalMigrationMetadata = fromV2.prepare(`
      SELECT version, applied_at FROM schema_migrations
      WHERE version IN (1, 2) ORDER BY version
    `).all();
    migrateDatabase(fromV2);
    createV2Fixture(fromV5);
    migrateDatabase(fromV5, { targetVersion: 5 });
    migrateDatabase(fromV5);

    assert.deepEqual(schemaSignature(fromV2), schemaSignature(fresh));
    assert.deepEqual(schemaSignature(fromV5), schemaSignature(fresh));
    for (const database of [fresh, fromV2, fromV5]) {
      assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
      assert.equal(
        database.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count,
        14,
      );
    }

    assert.deepEqual(
      fromV2.prepare(`
        SELECT id, display_id, original_transcript, selected_language,
               hazard_category, status, created_at, updated_at
        FROM incidents ORDER BY id
      `).all(),
      fromV5.prepare(`
        SELECT id, display_id, original_transcript, selected_language,
               hazard_category, status, created_at, updated_at
        FROM incidents ORDER BY id
      `).all(),
    );
    assert.equal(fromV2.prepare('SELECT COUNT(*) AS count FROM incidents').get().count, 3);
    assert.equal(fromV2.prepare('SELECT COUNT(*) AS count FROM incident_history').get().count, 4);
    assert.equal(fromV2.prepare('SELECT COUNT(*) AS count FROM corrective_actions').get().count, 1);
    assert.equal(fromV2.prepare('SELECT COUNT(*) AS count FROM recurrence_links').get().count, 1);
    assert.deepEqual(
      fromV2.prepare(`
        SELECT id, display_id, original_transcript, normalized_summary,
               selected_language, hazard_category, issue_description, machine,
               department_id, team_id, location, mentioned_time, worker_name,
               anonymous, suggested_risk, approved_risk, risk_explanation,
               human_verification_status, status, created_at, updated_at
        FROM incidents ORDER BY id
      `).all(),
      originalIncidents,
    );
    assert.deepEqual(
      fromV2.prepare(`
        SELECT version, applied_at FROM schema_migrations
        WHERE version IN (1, 2) ORDER BY version
      `).all(),
      originalMigrationMetadata,
    );
  } finally {
    fresh.close();
    fromV2.close();
    fromV5.close();
  }
});

test('unknown legacy categories retain their text and safely link to OTHER', () => {
  const database = openDatabase(':memory:');
  try {
    createV2Fixture(database);
    migrateDatabase(database, { targetVersion: 5 });
    database.exec('PRAGMA ignore_check_constraints = ON');
    database.prepare('UPDATE incidents SET hazard_category = ? WHERE id = 1')
      .run('Legacy category from an older client');
    database.exec('PRAGMA ignore_check_constraints = OFF');

    migrateDatabase(database);

    const incident = database.prepare(`
      SELECT i.hazard_category, category.code
      FROM incidents i
      JOIN hazard_categories category ON category.id = i.hazard_category_id
      WHERE i.id = 1
    `).get();
    assert.equal(incident.hazard_category, 'Legacy category from an older client');
    assert.equal(incident.code, 'OTHER');
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('failed migration 7 rolls back completely and can be retried', () => {
  const database = openDatabase(':memory:');
  try {
    createV2Fixture(database);
    migrateDatabase(database, { targetVersion: 5 });
    migrateDatabase(database, { targetVersion: 6 });
    database.exec(`
      CREATE TRIGGER fail_migration_7_metadata
      BEFORE INSERT ON schema_migrations
      WHEN NEW.version = 7
      BEGIN
        SELECT RAISE(ABORT, 'forced migration metadata failure');
      END
    `);

    assert.throws(() => migrateDatabase(database));
    assert.equal(
      database.prepare('PRAGMA table_info(incidents)').all()
        .some((column) => column.name === 'hazard_category_id'),
      false,
    );
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 7')
        .get().count,
      0,
    );
    assert.deepEqual(database.prepare(`
      SELECT name FROM sqlite_temp_master WHERE name LIKE 'phase5b_source_%'
    `).all(), []);
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);

    database.exec('DROP TRIGGER fail_migration_7_metadata');
    migrateDatabase(database);
    assert.equal(
      database.prepare('PRAGMA table_info(incidents)').all()
        .some((column) => column.name === 'hazard_category_id'),
      true,
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('migration 9 adds provenance fields without changing existing records', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database, { targetVersion: 8 });
    const sourceIncident = database.prepare(`
      SELECT id, display_id, original_transcript
      FROM incidents LIMIT 1
    `).get();
    migrateDatabase(database);

    const incidentColumns = database.prepare('PRAGMA table_info(incidents)').all();
    assert.equal(
      incidentColumns.some((column) => column.name === 'normalized_summary_status'),
      true,
    );
    const translationColumns = database.prepare(
      'PRAGMA table_info(incident_translations)',
    ).all();
    assert.equal(
      translationColumns.some((column) => column.name === 'source_language'),
      true,
    );
    assert.equal(
      translationColumns.some((column) => column.name === 'generation_timestamp'),
      true,
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
    if (sourceIncident) {
      const incident = database.prepare(`
        SELECT original_transcript
        FROM incidents WHERE id = ?
      `).get(sourceIncident.id);
      assert.equal(incident.original_transcript, sourceIncident.original_transcript);
    }
  } finally {
    database.close();
  }
});

test('migration 8 rolls back language metadata rebuild and is retryable', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database, { targetVersion: 7 });
    database.exec(`
      CREATE TRIGGER fail_migration_8_metadata
      BEFORE INSERT ON schema_migrations
      WHEN NEW.version = 8
      BEGIN
        SELECT RAISE(ABORT, 'forced migration 8 metadata failure');
      END
    `);

    assert.throws(() => migrateDatabase(database));
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 8')
        .get().count,
      0,
    );
    assert.equal(
      database.prepare('PRAGMA table_info(incidents)').all()
        .some((column) => column.name === 'detected_language'),
      false,
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);

    database.exec('DROP TRIGGER fail_migration_8_metadata');
    migrateDatabase(database);
    assert.equal(
      database.prepare('PRAGMA table_info(incidents)').all()
        .some((column) => column.name === 'detected_language'),
      true,
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('hazard categories are localized, industry-scoped, and compatible with incident APIs', async (t) => {
  const database = openDatabase(':memory:');
  migrateDatabase(database);
  const industryId = database.prepare(
    'SELECT id FROM industries WHERE code = ?',
  ).get('IT_CORPORATE').id;
  const organizationId = Number(database.prepare(`
    INSERT INTO organizations (code, name, default_industry_id)
    VALUES ('OFFICE', 'Office Demo', ?)
  `).run(industryId).lastInsertRowid);
  database.prepare(`
    INSERT INTO worksites (organization_id, industry_id, code, name)
    VALUES (?, ?, 'OFFICE', 'Office Worksite')
  `).run(organizationId, industryId);

  const manufacturingApi = await createApi(t, database);
  const officeApi = await createApi(t, database, {
    organizationCode: 'OFFICE',
    worksiteCode: 'OFFICE',
  });
  t.after(() => database.close());

  let response = await fetch(`${manufacturingApi}/hazard-categories?locale=hi`);
  let body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(
    body.data.find((category) => category.code === 'OTHER').label,
    'अन्य खतरा',
  );
  assert.ok(body.data.some((category) => category.code === 'MACHINE_MALFUNCTION'));
  assert.ok(!body.data.some((category) => category.code === 'HAZARDOUS_DRUGS'));

  response = await fetch(`${officeApi}/hazard-categories`);
  body = await response.json();
  assert.equal(response.status, 200);
  assert.ok(!body.data.some((category) => category.code === 'MACHINE_MALFUNCTION'));
  assert.ok(body.data.some((category) => category.code === 'OTHER'));

  response = await fetch(`${officeApi}/hazard-categories?industryId=1`);
  assert.equal(response.status, 400, 'client industry IDs are rejected');

  response = await postIncident(officeApi, {
    originalTranscript: 'Office incident with a machine-specific category',
    hazardCategoryCode: 'MACHINE_MALFUNCTION',
  });
  assert.equal(response.status, 422);

  response = await postIncident(manufacturingApi, {
    originalTranscript: 'Unknown category must not be accepted',
    hazardCategoryCode: 'NOT_A_CATEGORY',
  });
  assert.equal(response.status, 422);

  const inactiveCategoryId = database.prepare(
    'SELECT id FROM hazard_categories WHERE code = ?',
  ).get('ERGONOMIC_STRAIN').id;
  database.prepare('UPDATE hazard_categories SET is_active = 0 WHERE id = ?')
    .run(inactiveCategoryId);
  response = await postIncident(manufacturingApi, {
    originalTranscript: 'Inactive category must not be accepted',
    hazardCategoryCode: 'ERGONOMIC_STRAIN',
  });
  assert.equal(response.status, 422);
  database.prepare('UPDATE hazard_categories SET is_active = 1 WHERE id = ?')
    .run(inactiveCategoryId);

  response = await postIncident(manufacturingApi, {
    originalTranscript: 'A new machine hazard report',
    hazardCategoryCode: 'MACHINE_MALFUNCTION',
    language: 'Hindi',
  });
  body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(body.data.hazard_category, 'Machine malfunction');
  assert.equal(body.data.hazard_category_code, 'MACHINE_MALFUNCTION');
  assert.equal(body.data.hazard_category_label, 'Machine malfunction');
  assert.equal(body.data.selected_language, 'Hindi');
  const machineDisplayId = body.data.display_id;
  const stored = database.prepare(`
    SELECT i.hazard_category, category.code, i.suggested_risk,
           i.approved_risk, i.human_verification_status, i.original_transcript,
           i.selected_language
    FROM incidents i
    JOIN hazard_categories category ON category.id = i.hazard_category_id
    WHERE i.id = ?
  `).get(body.data.id);
  assert.equal(stored.hazard_category, 'Machine malfunction');
  assert.equal(stored.code, 'MACHINE_MALFUNCTION');
  assert.equal(stored.suggested_risk, 'Unassessed');
  assert.equal(stored.approved_risk, null);
  assert.equal(stored.human_verification_status, 'Pending');
  assert.equal(stored.original_transcript, 'A new machine hazard report');
  assert.equal(stored.selected_language, 'Hindi');

  response = await postIncident(manufacturingApi, {
    originalTranscript: 'Phase 4 client legacy category',
    hazardCategory: 'Oil leakage',
  });
  body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(body.data.hazard_category, 'Oil leakage');
  assert.equal(body.data.hazard_category_code, 'OIL_LEAKAGE');

  response = await postIncident(manufacturingApi, {
    originalTranscript: 'Mismatched compatibility label',
    hazardCategoryCode: 'MACHINE_MALFUNCTION',
    hazardCategory: 'Fire and smoke',
  });
  assert.equal(response.status, 422);

  response = await fetch(
    `${manufacturingApi}/incidents?hazardCategoryCode=MACHINE_MALFUNCTION`,
  );
  body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.pagination.total, 1);
  assert.equal(body.data[0].hazard_category_code, 'MACHINE_MALFUNCTION');

  response = await fetch(`${manufacturingApi}/incidents/${machineDisplayId}?locale=mr`);
  body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.hazard_category_label, 'यंत्रातील बिघाड');
  assert.equal(body.data.selected_language, 'Hindi');

  response = await fetch(`${manufacturingApi}/hazard-categories?locale=fr`);
  body = await response.json();
  assert.equal(
    body.data.find((category) => category.code === 'OTHER').label,
    'Other hazard',
    'missing locale falls back to English',
  );

  const fallbackCategoryId = database.prepare(
    'SELECT id FROM hazard_categories WHERE code = ?',
  ).get('ERGONOMIC_STRAIN').id;
  database.prepare(
    'DELETE FROM hazard_category_localizations WHERE hazard_category_id = ?',
  ).run(fallbackCategoryId);
  response = await fetch(`${manufacturingApi}/hazard-categories?locale=hi`);
  body = await response.json();
  assert.equal(
    body.data.find((category) => category.code === 'ERGONOMIC_STRAIN').label,
    'ERGONOMIC_STRAIN',
    'missing locale and English labels fall back to category code',
  );
  assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
});
