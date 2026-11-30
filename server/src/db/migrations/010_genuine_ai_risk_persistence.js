function snapshot(database, table) {
  const name = `phase10_source_${table}`;
  database.exec(`DROP TABLE IF EXISTS temp.${name}`);
  database.exec(`CREATE TEMP TABLE ${name} AS SELECT * FROM main.${table}`);
  return name;
}

function applyMigration10(database) {
  const snapshots = {
    incidents: snapshot(database, 'incidents'),
    corrective_actions: snapshot(database, 'corrective_actions'),
    incident_history: snapshot(database, 'incident_history'),
    recurrence_links: snapshot(database, 'recurrence_links'),
  };
  const hasTranslations = Boolean(database.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name = 'incident_translations'
  `).get());
  if (hasTranslations) {
    snapshots.incident_translations = snapshot(database, 'incident_translations');
  }

  database.exec(`
    ${hasTranslations ? 'DROP TABLE incident_translations;' : ''}
    DROP TABLE recurrence_links;
    DROP TABLE corrective_actions;
    DROP TABLE incident_history;
    DROP TABLE incidents;

    CREATE TABLE incidents (
      id INTEGER PRIMARY KEY,
      display_id TEXT NOT NULL UNIQUE,
      organization_id INTEGER NOT NULL,
      worksite_id INTEGER NOT NULL,
      original_transcript TEXT NOT NULL,
      normalized_summary TEXT,
      selected_language TEXT NOT NULL,
      display_language TEXT,
      detected_language TEXT,
      detected_language_confidence REAL
        CHECK (detected_language_confidence IS NULL
          OR (detected_language_confidence >= 0
              AND detected_language_confidence <= 1)),
      detected_language_strategy TEXT,
      language_detection_status TEXT NOT NULL DEFAULT 'unknown'
        CHECK (language_detection_status IN ('detected', 'uncertain', 'unknown')),
      hazard_category TEXT NOT NULL,
      hazard_category_id INTEGER NOT NULL,
      issue_description TEXT,
      machine TEXT,
      department_id INTEGER,
      team_id INTEGER,
      location TEXT,
      mentioned_time TEXT,
      worker_name TEXT,
      anonymous INTEGER NOT NULL DEFAULT 1 CHECK (anonymous IN (0, 1)),
      photo_path TEXT,
      suggested_risk TEXT NOT NULL
        CHECK (suggested_risk IN ('Unassessed', 'Low', 'Medium', 'High', 'Critical')),
      suggested_likelihood TEXT
        CHECK (suggested_likelihood IS NULL
          OR suggested_likelihood IN ('Unknown', 'Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain')),
      suggested_risk_confidence REAL
        CHECK (suggested_risk_confidence IS NULL
          OR (suggested_risk_confidence >= 0
              AND suggested_risk_confidence <= 1)),
      suggested_risk_evidence TEXT NOT NULL DEFAULT '[]',
      suggested_risk_uncertainty TEXT NOT NULL DEFAULT '[]',
      approved_risk TEXT
        CHECK (approved_risk IS NULL
          OR approved_risk IN ('Low', 'Medium', 'High', 'Critical')),
      risk_explanation TEXT,
      human_verification_status TEXT NOT NULL DEFAULT 'Pending'
        CHECK (human_verification_status IN ('Pending', 'Approved', 'Modified', 'Rejected')),
      status TEXT NOT NULL DEFAULT 'New'
        CHECK (status IN ('New', 'Pending', 'In Progress', 'Resolved')),
      is_demo INTEGER NOT NULL DEFAULT 1 CHECK (is_demo IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      normalized_summary_source TEXT,
      normalized_summary_provider TEXT,
      normalized_summary_generated_at TEXT,
      normalized_summary_status TEXT NOT NULL DEFAULT 'not_generated',
      UNIQUE (id, organization_id),
      UNIQUE (organization_id, worksite_id, display_id),
      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (worksite_id, organization_id)
        REFERENCES worksites(id, organization_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (department_id, organization_id)
        REFERENCES departments(id, organization_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (team_id, organization_id)
        REFERENCES teams(id, organization_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (hazard_category_id)
        REFERENCES hazard_categories(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
    ) STRICT;

    CREATE TABLE corrective_actions (
      id INTEGER PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      incident_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      instructions TEXT NOT NULL,
      assigned_team_id INTEGER,
      status TEXT NOT NULL DEFAULT 'New'
        CHECK (status IN ('New', 'Pending', 'In Progress', 'Resolved')),
      deadline TEXT,
      resolution_details TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      FOREIGN KEY (incident_id, organization_id)
        REFERENCES incidents(id, organization_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
      FOREIGN KEY (assigned_team_id, organization_id)
        REFERENCES teams(id, organization_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
    ) STRICT;

    CREATE TABLE incident_history (
      id INTEGER PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      incident_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      from_value TEXT,
      to_value TEXT,
      details TEXT,
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      FOREIGN KEY (incident_id, organization_id)
        REFERENCES incidents(id, organization_id)
        ON UPDATE CASCADE ON DELETE CASCADE
    ) STRICT;

    CREATE TABLE recurrence_links (
      id INTEGER PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      incident_id INTEGER NOT NULL,
      related_incident_id INTEGER NOT NULL,
      matching_reasons TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (incident_id, related_incident_id),
      CHECK (incident_id <> related_incident_id),
      FOREIGN KEY (incident_id, organization_id)
        REFERENCES incidents(id, organization_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
      FOREIGN KEY (related_incident_id, organization_id)
        REFERENCES incidents(id, organization_id)
        ON UPDATE CASCADE ON DELETE CASCADE
    ) STRICT;

    ${hasTranslations ? `
    CREATE TABLE incident_translations (
      incident_id INTEGER NOT NULL,
      organization_id INTEGER NOT NULL,
      language_code TEXT NOT NULL,
      translated_text TEXT NOT NULL,
      provider TEXT,
      strategy TEXT,
      source_language TEXT,
      target_language TEXT,
      status TEXT NOT NULL DEFAULT 'unverified',
      generation_timestamp TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (incident_id, organization_id, language_code),
      FOREIGN KEY (incident_id, organization_id)
        REFERENCES incidents(id, organization_id)
        ON UPDATE CASCADE ON DELETE CASCADE
    ) STRICT;
    ` : ''}
  `);

  database.prepare(`
    INSERT INTO incidents (
      id, display_id, organization_id, worksite_id, original_transcript,
      normalized_summary, selected_language, display_language,
      detected_language, detected_language_confidence, detected_language_strategy,
      language_detection_status, hazard_category, hazard_category_id,
      issue_description, machine, department_id, team_id, location,
      mentioned_time, worker_name, anonymous, photo_path, suggested_risk,
      suggested_likelihood, suggested_risk_confidence, suggested_risk_evidence,
      suggested_risk_uncertainty, approved_risk, risk_explanation,
      human_verification_status, status, is_demo, created_at, updated_at,
      normalized_summary_source, normalized_summary_provider,
      normalized_summary_generated_at, normalized_summary_status
    )
    SELECT
      id, display_id, organization_id, worksite_id, original_transcript,
      normalized_summary, selected_language, display_language,
      detected_language, detected_language_confidence, detected_language_strategy,
      language_detection_status, hazard_category, hazard_category_id,
      issue_description, machine, department_id, team_id, location,
      mentioned_time, worker_name, anonymous, photo_path, suggested_risk,
      'Unknown', 0, '[]', '[]', approved_risk, risk_explanation,
      human_verification_status, status, is_demo, created_at, updated_at,
      normalized_summary_source, normalized_summary_provider,
      normalized_summary_generated_at, normalized_summary_status
    FROM ${snapshots.incidents}
  `).run();

  database.exec(`
    INSERT INTO corrective_actions (
      id, organization_id, incident_id, title, instructions, assigned_team_id,
      status, deadline, resolution_details, completed_at, created_at, updated_at
    )
    SELECT id, organization_id, incident_id, title, instructions, assigned_team_id,
      status, deadline, resolution_details, completed_at, created_at, updated_at
    FROM ${snapshots.corrective_actions};

    INSERT INTO incident_history (
      id, organization_id, incident_id, event_type, from_value, to_value,
      details, actor, created_at
    )
    SELECT id, organization_id, incident_id, event_type, from_value, to_value,
      details, actor, created_at
    FROM ${snapshots.incident_history};

    INSERT INTO recurrence_links (
      id, organization_id, incident_id, related_incident_id,
      matching_reasons, created_at
    )
    SELECT id, organization_id, incident_id, related_incident_id,
      matching_reasons, created_at
    FROM ${snapshots.recurrence_links};
  `);

  if (hasTranslations) {
    database.exec(`
      INSERT INTO incident_translations (
        incident_id, organization_id, language_code, translated_text,
        provider, strategy, source_language, target_language,
        status, generation_timestamp, created_at
      )
      SELECT incident_id, organization_id, language_code, translated_text,
        provider, strategy, source_language, target_language,
        status, generation_timestamp, created_at
      FROM ${snapshots.incident_translations};
    `);
  }

  database.exec(`
    CREATE INDEX idx_incidents_organization_created
      ON incidents(organization_id, created_at);
    CREATE INDEX idx_incidents_organization_worksite_created
      ON incidents(organization_id, worksite_id, created_at);
    CREATE INDEX idx_incidents_organization_status
      ON incidents(organization_id, status);
    CREATE INDEX idx_incidents_status ON incidents(status);
    CREATE INDEX idx_incidents_hazard_category ON incidents(hazard_category);
    CREATE INDEX idx_incidents_hazard_category_id ON incidents(hazard_category_id);
    CREATE INDEX idx_incidents_department_id ON incidents(department_id);
    CREATE INDEX idx_incidents_team_id ON incidents(team_id);
    CREATE INDEX idx_incidents_machine ON incidents(machine);
    CREATE INDEX idx_incidents_created_at ON incidents(created_at);
    CREATE INDEX idx_incidents_risk_status ON incidents(suggested_risk, status);
    CREATE INDEX idx_incidents_detected_language ON incidents(detected_language);
    CREATE INDEX idx_actions_incident_id ON corrective_actions(incident_id);
    CREATE INDEX idx_actions_organization_incident
      ON corrective_actions(organization_id, incident_id);
    CREATE INDEX idx_actions_status ON corrective_actions(status);
    CREATE INDEX idx_actions_deadline ON corrective_actions(deadline);
    CREATE INDEX idx_actions_team_id ON corrective_actions(assigned_team_id);
    CREATE INDEX idx_history_incident_id ON incident_history(incident_id);
    CREATE INDEX idx_history_organization_incident
      ON incident_history(organization_id, incident_id);
    CREATE INDEX idx_history_created_at ON incident_history(created_at);
    CREATE INDEX idx_recurrence_related_incident_id
      ON recurrence_links(related_incident_id);
    CREATE INDEX idx_recurrence_organization_incident
      ON recurrence_links(organization_id, incident_id);
  `);

  for (const name of Object.values(snapshots)) {
    database.exec(`DROP TABLE temp.${name}`);
  }
  if (database.prepare('PRAGMA foreign_key_check').all().length) {
    throw new Error('Migration 10 foreign key validation failed');
  }
}

module.exports = { applyMigration10 };
