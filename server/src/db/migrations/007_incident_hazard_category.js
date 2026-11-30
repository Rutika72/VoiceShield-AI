function snapshot(database, table) {
  const name = `phase5b_source_${table}`;
  database.exec(`DROP TABLE IF EXISTS temp.${name}`);
  database.exec(`CREATE TEMP TABLE ${name} AS SELECT * FROM main.${table}`);
  return name;
}

function createIncidentTables(database) {
  database.exec(`
    CREATE TABLE incidents (
      id INTEGER PRIMARY KEY,
      display_id TEXT NOT NULL UNIQUE,
      organization_id INTEGER NOT NULL,
      worksite_id INTEGER NOT NULL,
      original_transcript TEXT NOT NULL,
      normalized_summary TEXT,
      selected_language TEXT NOT NULL
        CHECK (selected_language IN ('Hindi', 'Marathi', 'English')),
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
        CHECK (suggested_risk IN ('Low', 'Medium', 'High', 'Critical')),
      approved_risk TEXT
        CHECK (approved_risk IS NULL OR approved_risk IN ('Low', 'Medium', 'High', 'Critical')),
      risk_explanation TEXT,
      human_verification_status TEXT NOT NULL DEFAULT 'Pending'
        CHECK (human_verification_status IN ('Pending', 'Approved', 'Modified', 'Rejected')),
      status TEXT NOT NULL DEFAULT 'New'
        CHECK (status IN ('New', 'Pending', 'In Progress', 'Resolved')),
      is_demo INTEGER NOT NULL DEFAULT 1 CHECK (is_demo IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (id, organization_id),
      UNIQUE (organization_id, worksite_id, display_id),
      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (worksite_id, organization_id)
        REFERENCES worksites(id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (department_id, organization_id)
        REFERENCES departments(id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (team_id, organization_id)
        REFERENCES teams(id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (hazard_category_id)
        REFERENCES hazard_categories(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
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
        ON UPDATE CASCADE
        ON DELETE CASCADE,
      FOREIGN KEY (assigned_team_id, organization_id)
        REFERENCES teams(id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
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
        ON UPDATE CASCADE
        ON DELETE CASCADE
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
        ON UPDATE CASCADE
        ON DELETE CASCADE,
      FOREIGN KEY (related_incident_id, organization_id)
        REFERENCES incidents(id, organization_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE
    ) STRICT;
  `);
}

function copyIncidentGraph(database, snapshots, otherCategoryId) {
  database.prepare(`
    INSERT INTO incidents (
      id, display_id, organization_id, worksite_id, original_transcript,
      normalized_summary, selected_language, hazard_category, hazard_category_id,
      issue_description, machine, department_id, team_id, location, mentioned_time,
      worker_name, anonymous, photo_path, suggested_risk, approved_risk,
      risk_explanation, human_verification_status, status, is_demo, created_at, updated_at
    )
    SELECT
      source.id, source.display_id, source.organization_id, source.worksite_id,
      source.original_transcript, source.normalized_summary, source.selected_language,
      source.hazard_category,
      COALESCE(
        (SELECT category.id
         FROM hazard_categories category
         WHERE category.legacy_label = source.hazard_category),
        ?
      ),
      source.issue_description, source.machine, source.department_id, source.team_id,
      source.location, source.mentioned_time, source.worker_name, source.anonymous,
      source.photo_path, source.suggested_risk, source.approved_risk,
      source.risk_explanation, source.human_verification_status, source.status,
      source.is_demo, source.created_at, source.updated_at
    FROM ${snapshots.incidents} source
  `).run(otherCategoryId);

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
}

function applyMigration7(database) {
  const otherCategory = database.prepare(
    'SELECT id FROM hazard_categories WHERE code = ?',
  ).get('OTHER');
  if (!otherCategory) {
    throw new Error('OTHER hazard category is missing during migration 7');
  }

  const hasTranslations = Boolean(database.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name = 'incident_translations'
  `).get());
  const snapshots = {
    incidents: snapshot(database, 'incidents'),
    corrective_actions: snapshot(database, 'corrective_actions'),
    incident_history: snapshot(database, 'incident_history'),
    recurrence_links: snapshot(database, 'recurrence_links'),
  };
  if (hasTranslations) {
    snapshots.incident_translations = snapshot(database, 'incident_translations');
  }

  database.exec(`
    ${hasTranslations ? 'DROP TABLE incident_translations;' : ''}
    DROP TABLE recurrence_links;
    DROP TABLE corrective_actions;
    DROP TABLE incident_history;
    DROP TABLE incidents;
  `);

  createIncidentTables(database);
  copyIncidentGraph(database, snapshots, otherCategory.id);
  database.exec(`
    CREATE INDEX idx_incidents_organization_created
      ON incidents(organization_id, created_at);
    CREATE INDEX idx_incidents_organization_worksite_created
      ON incidents(organization_id, worksite_id, created_at);
    CREATE INDEX idx_incidents_organization_status
      ON incidents(organization_id, status);
    CREATE INDEX idx_incidents_status ON incidents(status);
    CREATE INDEX idx_incidents_hazard_category
      ON incidents(hazard_category);
    CREATE INDEX idx_incidents_hazard_category_id
      ON incidents(hazard_category_id);
    CREATE INDEX idx_incidents_department_id ON incidents(department_id);
    CREATE INDEX idx_incidents_team_id ON incidents(team_id);
    CREATE INDEX idx_incidents_machine ON incidents(machine);
    CREATE INDEX idx_incidents_created_at ON incidents(created_at);
    CREATE INDEX idx_incidents_risk_status ON incidents(suggested_risk, status);
    CREATE INDEX idx_actions_incident_id
      ON corrective_actions(incident_id);
    CREATE INDEX idx_actions_organization_incident
      ON corrective_actions(organization_id, incident_id);
    CREATE INDEX idx_actions_status ON corrective_actions(status);
    CREATE INDEX idx_actions_deadline ON corrective_actions(deadline);
    CREATE INDEX idx_actions_team_id ON corrective_actions(assigned_team_id);
    CREATE INDEX idx_history_incident_id
      ON incident_history(incident_id);
    CREATE INDEX idx_history_organization_incident
      ON incident_history(organization_id, incident_id);
    CREATE INDEX idx_history_created_at ON incident_history(created_at);
    CREATE INDEX idx_recurrence_related_incident_id
      ON recurrence_links(related_incident_id);
    CREATE INDEX idx_recurrence_organization_incident
      ON recurrence_links(organization_id, incident_id);
  `);
  database.exec(`
    CREATE TABLE IF NOT EXISTS incident_translations (
      incident_id INTEGER NOT NULL,
      organization_id INTEGER NOT NULL,
      language_code TEXT NOT NULL,
      translated_text TEXT NOT NULL,
      provider TEXT,
      strategy TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (incident_id, organization_id, language_code),
      FOREIGN KEY (incident_id, organization_id)
        REFERENCES incidents(id, organization_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE
    ) STRICT;
  `);
  if (hasTranslations) {
    database.exec(`
      INSERT INTO incident_translations (
        incident_id, organization_id, language_code, translated_text,
        provider, strategy, created_at
      )
      SELECT incident_id, organization_id, language_code, translated_text,
             provider, strategy, created_at
      FROM ${snapshots.incident_translations};
    `);
  }

  for (const name of Object.values(snapshots)) {
    database.exec(`DROP TABLE temp.${name}`);
  }

  const violations = database.prepare('PRAGMA foreign_key_check').all();
  if (violations.length) {
    throw new Error('Foreign-key violations detected during migration 7');
  }
}

module.exports = { applyMigration7 };
