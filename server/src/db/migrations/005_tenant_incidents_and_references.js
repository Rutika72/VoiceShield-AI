function createSnapshot(database, table) {
  const snapshot = `phase5a_source_${table}`;
  database.exec(`DROP TABLE IF EXISTS temp.${snapshot}`);
  database.exec(`CREATE TEMP TABLE ${snapshot} AS SELECT * FROM main.${table}`);
  return snapshot;
}

function createTenantTables(database) {
  database.exec(`
    CREATE TABLE departments (
      id INTEGER PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (organization_id, name),
      UNIQUE (organization_id, code),
      UNIQUE (id, organization_id),
      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;

    CREATE TABLE teams (
      id INTEGER PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      department_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (organization_id, department_id, name),
      UNIQUE (id, organization_id),
      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (department_id, organization_id)
        REFERENCES departments(id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;

    CREATE TABLE incidents (
      id INTEGER PRIMARY KEY,
      display_id TEXT NOT NULL UNIQUE,
      organization_id INTEGER NOT NULL,
      worksite_id INTEGER NOT NULL,
      original_transcript TEXT NOT NULL,
      normalized_summary TEXT,
      selected_language TEXT NOT NULL
        CHECK (selected_language IN ('Hindi', 'Marathi', 'English')),
      hazard_category TEXT NOT NULL
        CHECK (hazard_category IN (
          'Electrical hazard',
          'Fire and smoke',
          'Gas or chemical leak',
          'Machine malfunction',
          'Oil leakage',
          'Slippery floor',
          'Structural damage',
          'Blocked emergency exit',
          'PPE violation',
          'Other'
        )),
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

    CREATE TABLE incident_reference_counters (
      organization_id INTEGER NOT NULL,
      worksite_id INTEGER NOT NULL,
      year INTEGER NOT NULL,
      last_value INTEGER NOT NULL CHECK (last_value >= 0),
      PRIMARY KEY (organization_id, worksite_id, year),
      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (worksite_id, organization_id)
        REFERENCES worksites(id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;
  `);
}

function copyTenantRecords(database, snapshots, organizationId, worksiteId) {
  database.exec(`
    INSERT INTO departments (id, organization_id, name, code, created_at)
    SELECT id, organization_id, name, code, created_at
    FROM ${snapshots.departments};

    INSERT INTO teams (id, organization_id, name, department_id, created_at)
    SELECT id, organization_id, name, department_id, created_at
    FROM ${snapshots.teams};
  `);

  database.prepare(`
    INSERT INTO incidents (
      id, display_id, organization_id, worksite_id, original_transcript,
      normalized_summary, selected_language, hazard_category, issue_description,
      machine, department_id, team_id, location, mentioned_time, worker_name,
      anonymous, photo_path, suggested_risk, approved_risk, risk_explanation,
      human_verification_status, status, is_demo, created_at, updated_at
    )
    SELECT
      id, display_id, ?, ?, original_transcript,
      normalized_summary, selected_language, hazard_category, issue_description,
      machine, department_id, team_id, location, mentioned_time, worker_name,
      anonymous, photo_path, suggested_risk, approved_risk, risk_explanation,
      human_verification_status, status, is_demo, created_at, updated_at
    FROM ${snapshots.incidents}
  `).run(organizationId, worksiteId);

  database.prepare(`
    INSERT INTO corrective_actions (
      id, organization_id, incident_id, title, instructions, assigned_team_id,
      status, deadline, resolution_details, completed_at, created_at, updated_at
    )
    SELECT id, ?, incident_id, title, instructions, assigned_team_id,
           status, deadline, resolution_details, completed_at, created_at, updated_at
    FROM ${snapshots.corrective_actions}
  `).run(organizationId);

  database.prepare(`
    INSERT INTO incident_history (
      id, organization_id, incident_id, event_type, from_value, to_value,
      details, actor, created_at
    )
    SELECT id, ?, incident_id, event_type, from_value, to_value,
           details, actor, created_at
    FROM ${snapshots.incident_history}
  `).run(organizationId);

  database.prepare(`
    INSERT INTO recurrence_links (
      id, organization_id, incident_id, related_incident_id,
      matching_reasons, created_at
    )
    SELECT id, ?, incident_id, related_incident_id, matching_reasons, created_at
    FROM ${snapshots.recurrence_links}
  `).run(organizationId);
}

function createIndexes(database) {
  database.exec(`
    CREATE INDEX idx_teams_department_id ON teams(department_id);
    CREATE INDEX idx_teams_organization_id ON teams(organization_id);
    CREATE INDEX idx_departments_organization_id ON departments(organization_id);
    CREATE INDEX idx_worksites_organization_industry
      ON worksites(organization_id, industry_id);
    CREATE INDEX idx_incidents_organization_created
      ON incidents(organization_id, created_at);
    CREATE INDEX idx_incidents_organization_worksite_created
      ON incidents(organization_id, worksite_id, created_at);
    CREATE INDEX idx_incidents_organization_status
      ON incidents(organization_id, status);
    CREATE INDEX idx_incidents_status ON incidents(status);
    CREATE INDEX idx_incidents_hazard_category ON incidents(hazard_category);
    CREATE INDEX idx_incidents_department_id ON incidents(department_id);
    CREATE INDEX idx_incidents_team_id ON incidents(team_id);
    CREATE INDEX idx_incidents_machine ON incidents(machine);
    CREATE INDEX idx_incidents_created_at ON incidents(created_at);
    CREATE INDEX idx_incidents_risk_status ON incidents(suggested_risk, status);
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
    CREATE INDEX idx_reference_counters_worksite_year
      ON incident_reference_counters(worksite_id, year);
  `);
}

function applyMigration5(database) {
  const organization = database.prepare(
    'SELECT id FROM organizations WHERE code = ?',
  ).get('DEMO');
  if (!organization) {
    throw new Error('Default demo organization is missing during migration 5');
  }
  const worksite = database.prepare(`
    SELECT id
    FROM worksites
    WHERE organization_id = ? AND code = ?
  `).get(organization.id, 'MAIN');
  if (!worksite) {
    throw new Error('Default demo worksite is missing during migration 5');
  }

  const snapshots = {
    departments: createSnapshot(database, 'departments'),
    teams: createSnapshot(database, 'teams'),
    incidents: createSnapshot(database, 'incidents'),
    corrective_actions: createSnapshot(database, 'corrective_actions'),
    incident_history: createSnapshot(database, 'incident_history'),
    recurrence_links: createSnapshot(database, 'recurrence_links'),
  };

  database.exec(`
    DROP TABLE recurrence_links;
    DROP TABLE corrective_actions;
    DROP TABLE incident_history;
    DROP TABLE incidents;
    DROP TABLE teams;
    DROP TABLE departments;
  `);

  createTenantTables(database);
  copyTenantRecords(database, snapshots, organization.id, worksite.id);
  createIndexes(database);

  for (const snapshot of Object.values(snapshots)) {
    database.exec(`DROP TABLE temp.${snapshot}`);
  }

  const violations = database.prepare('PRAGMA foreign_key_check').all();
  if (violations.length) {
    throw new Error('Foreign-key violations detected during migration 5');
  }
}

module.exports = { applyMigration5 };
