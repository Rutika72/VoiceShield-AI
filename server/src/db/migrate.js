const fs = require('node:fs');
const path = require('node:path');
const { openDatabase } = require('./connection');
const { applyMigration3 } = require('./migrations/003_organizations_industries_worksites');
const { applyMigration4 } = require('./migrations/004_tenant_departments_teams');
const { applyMigration5 } = require('./migrations/005_tenant_incidents_and_references');
const { applyMigration6 } = require('./migrations/006_hazard_catalog_and_industry_map');
const { applyMigration7 } = require('./migrations/007_incident_hazard_category');
const { applyMigration8 } = require('./migrations/008_universal_language_metadata');
const { applyMigration9 } = require('./migrations/009_translation_summary_provenance');
const { applyMigration10 } = require('./migrations/010_genuine_ai_risk_persistence');
const { applyMigration11 } = require('./migrations/011_identity_foundation');
const { applyMigration12 } = require('./migrations/012_identity_security_corrections');
const { applyMigration13 } = require('./migrations/013_oidc_provider_configuration');
const { applyMigration14 } = require('./migrations/014_oidc_tenant_binding_and_secret_refs');

const CURRENT_MIGRATION = 14;
const schemaPath = path.join(__dirname, 'schema.sql');

function migrationApplied(database, version) {
  return Boolean(database.prepare(
    'SELECT version FROM schema_migrations WHERE version = ?',
  ).get(version));
}

function runMigration(database, version, migrate) {
  if (migrationApplied(database, version)) {
    return false;
  }

  database.exec('BEGIN IMMEDIATE');
  try {
    if (migrationApplied(database, version)) {
      database.exec('COMMIT');
      return false;
    }

    migrate();
    database.prepare(
      'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
    ).run(version, new Date().toISOString());
    database.exec('COMMIT');
    return true;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function migrateDatabase(database, { targetVersion = CURRENT_MIGRATION } = {}) {
  if (!Number.isInteger(targetVersion) || targetVersion < 1 || targetVersion > CURRENT_MIGRATION) {
    throw new RangeError(`targetVersion must be between 1 and ${CURRENT_MIGRATION}`);
  }

  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    ) STRICT
  `);
  const recordedVersion = database.prepare(
    'SELECT MAX(version) AS version FROM schema_migrations',
  ).get().version || 0;
  if (recordedVersion > targetVersion) {
    throw new RangeError(
      `Database is already at migration ${recordedVersion}, beyond targetVersion ${targetVersion}`,
    );
  }

  const schema = fs.readFileSync(schemaPath, 'utf8');
  let applied = false;
  const steps = [
    [1, () => {
      database.exec(schema);
    }],
    [2, () => {
      const incidentColumns = database.prepare('PRAGMA table_info(incidents)').all();
      if (!incidentColumns.some((column) => column.name === 'team_id')) {
        database.exec('ALTER TABLE incidents ADD COLUMN team_id INTEGER');
      }
      database.exec(`
        CREATE INDEX IF NOT EXISTS idx_incidents_team_id
          ON incidents(team_id);
      `);
    }],
    [3, () => applyMigration3(database)],
    [4, () => applyMigration4(database)],
    [5, () => applyMigration5(database)],
    [6, () => applyMigration6(database)],
    [7, () => applyMigration7(database)],
    [8, () => applyMigration8(database)],
    [9, () => applyMigration9(database)],
    [10, () => applyMigration10(database)],
    [11, () => applyMigration11(database)],
    [12, () => applyMigration12(database)],
    [13, () => applyMigration13(database)],
    [14, () => applyMigration14(database)],
  ];

  for (const [version, migrate] of steps) {
    if (version > targetVersion) break;
    if (runMigration(database, version, migrate)) {
      applied = true;
    }
  }

  const version = database.prepare(
    'SELECT MAX(version) AS version FROM schema_migrations',
  ).get().version || 0;
  return { applied, version };
}

if (require.main === module) {
  const database = openDatabase();
  try {
    const result = migrateDatabase(database);
    console.info(`Database migration ${result.applied ? 'applied' : 'already current'} (version ${result.version}).`);
  } catch (error) {
    console.error('Database migration failed:', error);
    process.exitCode = 1;
  } finally {
    database.close();
  }
}

module.exports = { migrateDatabase };
