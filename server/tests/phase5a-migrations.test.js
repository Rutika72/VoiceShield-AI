const assert = require('node:assert/strict');
const test = require('node:test');
const { openDatabase } = require('../src/db/connection');
const { migrateDatabase } = require('../src/db/migrate');
const { seedDatabase } = require('../src/db/seed');
const { createV2Fixture } = require('./helpers/v2Fixture');

function schemaSignature(database) {
  return database.prepare(`
    SELECT type, name, tbl_name, sql
    FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'
      AND name <> 'schema_migrations'
    ORDER BY type, name
  `).all();
}

function tableCount(database, table) {
  return database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
}

test('fresh and upgraded v2 databases reach the same final schema', () => {
  const fresh = openDatabase(':memory:');
  const upgraded = openDatabase(':memory:');
  try {
    migrateDatabase(fresh, { targetVersion: 5 });
    createV2Fixture(upgraded);

    assert.equal(
      upgraded.prepare('PRAGMA foreign_key_list(incidents)').all()
        .some((key) => key.table === 'teams'),
      false,
      'v2 fixture reproduces the missing team_id foreign key',
    );
    migrateDatabase(upgraded, { targetVersion: 5 });

    assert.deepEqual(schemaSignature(upgraded), schemaSignature(fresh));
    assert.deepEqual(fresh.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(upgraded.prepare('PRAGMA foreign_key_check').all(), []);
    assert.ok(
      upgraded.prepare('PRAGMA foreign_key_list(incidents)').all()
        .some((key) => key.table === 'teams'),
      'final schema enforces the incidents.team_id foreign key',
    );
  } finally {
    fresh.close();
    upgraded.close();
  }
});

test('v2 migration preserves incident, department, team, action, recurrence, and history data', () => {
  const database = openDatabase(':memory:');
  try {
    createV2Fixture(database);
    const sourceIncidents = database.prepare(`
      SELECT id, display_id, original_transcript, status, created_at, updated_at
      FROM incidents ORDER BY id
    `).all();
    const sourceHistory = database.prepare(`
      SELECT id, incident_id, event_type, from_value, to_value, details, actor, created_at
      FROM incident_history ORDER BY id
    `).all();
    const sourceActions = database.prepare(`
      SELECT id, incident_id, title, instructions, assigned_team_id, status, deadline,
             resolution_details, completed_at, created_at, updated_at
      FROM corrective_actions ORDER BY id
    `).all();
    const sourceRecurrence = database.prepare(`
      SELECT id, incident_id, related_incident_id, matching_reasons, created_at
      FROM recurrence_links ORDER BY id
    `).all();
    const sourceDepartments = database.prepare(`
      SELECT id, name, code, created_at FROM departments ORDER BY id
    `).all();
    const sourceTeams = database.prepare(`
      SELECT id, name, department_id, created_at FROM teams ORDER BY id
    `).all();
    const legacyMigrationTimes = database.prepare(`
      SELECT version, applied_at FROM schema_migrations
      WHERE version IN (1, 2) ORDER BY version
    `).all();

    migrateDatabase(database, { targetVersion: 5 });

    assert.deepEqual(
      database.prepare(`
        SELECT id, display_id, original_transcript, status, created_at, updated_at
        FROM incidents ORDER BY id
      `).all(),
      sourceIncidents,
    );
    assert.deepEqual(
      database.prepare(`
        SELECT id, incident_id, event_type, from_value, to_value, details, actor, created_at
        FROM incident_history ORDER BY id
      `).all(),
      sourceHistory,
    );
    assert.deepEqual(
      database.prepare(`
        SELECT id, incident_id, title, instructions, assigned_team_id, status, deadline,
               resolution_details, completed_at, created_at, updated_at
        FROM corrective_actions ORDER BY id
      `).all(),
      sourceActions,
    );
    assert.deepEqual(
      database.prepare(`
        SELECT id, incident_id, related_incident_id, matching_reasons, created_at
        FROM recurrence_links ORDER BY id
      `).all(),
      sourceRecurrence,
    );
    assert.deepEqual(
      database.prepare(`
        SELECT id, name, code, created_at FROM departments ORDER BY id
      `).all(),
      sourceDepartments,
    );
    assert.deepEqual(
      database.prepare(`
        SELECT id, name, department_id, created_at FROM teams ORDER BY id
      `).all(),
      sourceTeams,
    );
    assert.deepEqual(
      database.prepare(`
        SELECT version, applied_at FROM schema_migrations
        WHERE version IN (1, 2) ORDER BY version
      `).all(),
      legacyMigrationTimes,
    );

    assert.equal(tableCount(database, 'departments'), 3);
    assert.equal(tableCount(database, 'teams'), 5);
    assert.equal(tableCount(database, 'incidents'), 3);
    assert.equal(tableCount(database, 'incident_history'), 4);
    assert.equal(tableCount(database, 'corrective_actions'), 1);
    assert.equal(tableCount(database, 'recurrence_links'), 1);
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);

    const scopedIncident = database.prepare(`
      SELECT i.organization_id, i.worksite_id, o.code AS organizationCode,
             w.code AS worksiteCode
      FROM incidents i
      JOIN organizations o ON o.id = i.organization_id
      JOIN worksites w
        ON w.id = i.worksite_id AND w.organization_id = i.organization_id
      WHERE i.id = 1
    `).get();
    assert.equal(scopedIncident.organizationCode, 'DEMO');
    assert.equal(scopedIncident.worksiteCode, 'MAIN');
    assert.equal(scopedIncident.organization_id, 1);
    assert.equal(scopedIncident.worksite_id, 1);
  } finally {
    database.close();
  }
});

test('default department and team seeding remains idempotent and organization-scoped', () => {
  const database = openDatabase(':memory:');
  try {
    seedDatabase(database);
    seedDatabase(database);
    const organizationId = database.prepare(
      'SELECT id FROM organizations WHERE code = ?',
    ).get('DEMO').id;
    assert.equal(
      database.prepare(
        'SELECT COUNT(*) AS count FROM departments WHERE organization_id = ?',
      ).get(organizationId).count,
      3,
    );
    assert.equal(
      database.prepare(
        'SELECT COUNT(*) AS count FROM teams WHERE organization_id = ?',
      ).get(organizationId).count,
      5,
    );
  } finally {
    database.close();
  }
});

test('migration reruns are idempotent and do not rewrite migration metadata', () => {
  const database = openDatabase(':memory:');
  try {
    createV2Fixture(database);
    migrateDatabase(database, { targetVersion: 5 });
    const before = database.prepare(`
      SELECT version, applied_at FROM schema_migrations ORDER BY version
    `).all();
    assert.deepEqual(
      migrateDatabase(database, { targetVersion: 5 }),
      { applied: false, version: 5 },
    );
    assert.deepEqual(
      database.prepare(`
        SELECT version, applied_at FROM schema_migrations ORDER BY version
      `).all(),
      before,
    );
    assert.equal(tableCount(database, 'incidents'), 3);
    assert.equal(tableCount(database, 'incident_history'), 4);
  } finally {
    database.close();
  }
});

test('migration 10 preserves historical incidents and approved risk values', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database, { targetVersion: 9 });
    const organization = database.prepare(
      'SELECT id FROM organizations WHERE code = ?',
    ).get('DEMO');
    const worksite = database.prepare(
      'SELECT id FROM worksites WHERE organization_id = ? AND code = ?',
    ).get(organization.id, 'MAIN');
    const category = database.prepare(
      'SELECT id, legacy_label FROM hazard_categories WHERE code = ?',
    ).get('OIL_LEAKAGE');
    database.prepare(`
      INSERT INTO incidents (
        display_id, organization_id, worksite_id, original_transcript,
        selected_language, hazard_category, hazard_category_id,
        anonymous, suggested_risk, approved_risk, risk_explanation,
        human_verification_status, status, is_demo
      ) VALUES (?, ?, ?, ?, 'English', ?, ?, 1, 'Low', 'High',
        'Historical risk explanation', 'Pending', 'New', 1)
    `).run(
      'VS-DEMO-MAIN-2026-000001',
      organization.id,
      worksite.id,
      '  Historical transcript preserved  ',
      category.legacy_label,
      category.id,
    );

    const before = database.prepare(`
      SELECT original_transcript, suggested_risk, approved_risk,
             risk_explanation, human_verification_status, status
      FROM incidents WHERE id = 1
    `).get();

    migrateDatabase(database, { targetVersion: 10 });

    const after = database.prepare(`
      SELECT original_transcript, suggested_risk, suggested_likelihood,
             suggested_risk_confidence, suggested_risk_evidence,
             suggested_risk_uncertainty, approved_risk,
             risk_explanation, human_verification_status, status
      FROM incidents WHERE id = 1
    `).get();
    assert.equal(after.original_transcript, before.original_transcript);
    assert.equal(after.suggested_risk, before.suggested_risk);
    assert.equal(after.approved_risk, before.approved_risk);
    assert.equal(after.risk_explanation, before.risk_explanation);
    assert.equal(after.human_verification_status, before.human_verification_status);
    assert.equal(after.status, before.status);
    assert.equal(after.suggested_likelihood, 'Unknown');
    assert.equal(after.suggested_risk_confidence, 0);
    assert.equal(after.suggested_risk_evidence, '[]');
    assert.equal(after.suggested_risk_uncertainty, '[]');
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('failed table rebuild rolls back and can be safely retried', () => {
  const database = openDatabase(':memory:');
  try {
    createV2Fixture(database);
    database.prepare('UPDATE incidents SET team_id = ? WHERE id = ?').run(9999, 1);

    assert.throws(() => migrateDatabase(database, { targetVersion: 5 }));
    assert.equal(
      database.prepare('SELECT team_id FROM incidents WHERE id = 1').get().team_id,
      9999,
    );
    assert.equal(
      database.prepare('PRAGMA table_info(incidents)').all()
        .some((column) => column.name === 'organization_id'),
      false,
      'failed migration 5 leaves the old incidents table intact',
    );
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 5').get().count,
      0,
    );
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 4').get().count,
      1,
      'earlier committed migrations remain recorded',
    );
    assert.deepEqual(
      database.prepare(`
        SELECT name FROM sqlite_temp_master
        WHERE name LIKE 'phase5a_source_%'
      `).all(),
      [],
    );

    database.prepare('UPDATE incidents SET team_id = ? WHERE id = ?').run(1, 1);
    migrateDatabase(database, { targetVersion: 5 });
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 5').get().count,
      1,
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});
