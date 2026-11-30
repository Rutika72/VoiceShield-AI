function applyMigration9(database) {
  const incidentColumns = database.prepare('PRAGMA table_info(incidents)').all();
  const incidentColumnNames = new Set(incidentColumns.map((column) => column.name));
  if (!incidentColumnNames.has('normalized_summary_source')) {
    database.exec('ALTER TABLE incidents ADD COLUMN normalized_summary_source TEXT');
  }
  if (!incidentColumnNames.has('normalized_summary_provider')) {
    database.exec('ALTER TABLE incidents ADD COLUMN normalized_summary_provider TEXT');
  }
  if (!incidentColumnNames.has('normalized_summary_generated_at')) {
    database.exec('ALTER TABLE incidents ADD COLUMN normalized_summary_generated_at TEXT');
  }
  if (!incidentColumnNames.has('normalized_summary_status')) {
    database.exec(`
      ALTER TABLE incidents ADD COLUMN normalized_summary_status TEXT
      DEFAULT 'not_generated'
    `);
  }

  const translationColumns = database.prepare(
    'PRAGMA table_info(incident_translations)',
  ).all();
  const translationColumnNames = new Set(
    translationColumns.map((column) => column.name),
  );
  if (!translationColumnNames.has('source_language')) {
    database.exec('ALTER TABLE incident_translations ADD COLUMN source_language TEXT');
  }
  if (!translationColumnNames.has('target_language')) {
    database.exec('ALTER TABLE incident_translations ADD COLUMN target_language TEXT');
  }
  if (!translationColumnNames.has('status')) {
    database.exec(`
      ALTER TABLE incident_translations ADD COLUMN status TEXT
      DEFAULT 'unverified'
    `);
  }
  if (!translationColumnNames.has('generation_timestamp')) {
    database.exec(
      'ALTER TABLE incident_translations ADD COLUMN generation_timestamp TEXT',
    );
  }
}

module.exports = { applyMigration9 };
