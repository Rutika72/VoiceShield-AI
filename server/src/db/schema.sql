CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  department_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (department_id)
    REFERENCES departments(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT
) STRICT;

CREATE TABLE IF NOT EXISTS incidents (
  id INTEGER PRIMARY KEY,
  display_id TEXT NOT NULL UNIQUE,
  original_transcript TEXT NOT NULL,
  normalized_summary TEXT,
  normalized_summary_source TEXT,
  normalized_summary_provider TEXT,
  normalized_summary_generated_at TEXT,
  normalized_summary_status TEXT NOT NULL DEFAULT 'not_generated',
  selected_language TEXT NOT NULL,
  display_language TEXT,
  detected_language TEXT,
  detected_language_confidence REAL
    CHECK (detected_language_confidence IS NULL
      OR (detected_language_confidence >= 0 AND detected_language_confidence <= 1)),
  detected_language_strategy TEXT,
  language_detection_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (language_detection_status IN ('detected', 'uncertain', 'unknown')),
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
    CHECK (approved_risk IS NULL OR approved_risk IN ('Low', 'Medium', 'High', 'Critical')),
  risk_explanation TEXT,
  human_verification_status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (human_verification_status IN ('Pending', 'Approved', 'Modified', 'Rejected')),
  status TEXT NOT NULL DEFAULT 'New'
    CHECK (status IN ('New', 'Pending', 'In Progress', 'Resolved')),
  is_demo INTEGER NOT NULL DEFAULT 1 CHECK (is_demo IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (department_id)
    REFERENCES departments(id)
    ON UPDATE CASCADE
    ON DELETE SET NULL,
  FOREIGN KEY (team_id)
    REFERENCES teams(id)
    ON UPDATE CASCADE
    ON DELETE SET NULL
) STRICT;

CREATE TABLE IF NOT EXISTS corrective_actions (
  id INTEGER PRIMARY KEY,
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
  FOREIGN KEY (incident_id)
    REFERENCES incidents(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (assigned_team_id)
    REFERENCES teams(id)
    ON UPDATE CASCADE
    ON DELETE SET NULL
) STRICT;

CREATE TABLE IF NOT EXISTS incident_history (
  id INTEGER PRIMARY KEY,
  incident_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  from_value TEXT,
  to_value TEXT,
  details TEXT,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (incident_id)
    REFERENCES incidents(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS recurrence_links (
  id INTEGER PRIMARY KEY,
  incident_id INTEGER NOT NULL,
  related_incident_id INTEGER NOT NULL,
  matching_reasons TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (incident_id, related_incident_id),
  CHECK (incident_id <> related_incident_id),
  FOREIGN KEY (incident_id)
    REFERENCES incidents(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  FOREIGN KEY (related_incident_id)
    REFERENCES incidents(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS incident_translations (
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
    ON UPDATE CASCADE
    ON DELETE CASCADE
) STRICT;

CREATE INDEX IF NOT EXISTS idx_teams_department_id
  ON teams(department_id);
CREATE INDEX IF NOT EXISTS idx_incidents_status
  ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_incidents_hazard_category
  ON incidents(hazard_category);
CREATE INDEX IF NOT EXISTS idx_incidents_department_id
  ON incidents(department_id);
CREATE INDEX IF NOT EXISTS idx_incidents_team_id
  ON incidents(team_id);
CREATE INDEX IF NOT EXISTS idx_incidents_machine
  ON incidents(machine);
CREATE INDEX IF NOT EXISTS idx_incidents_created_at
  ON incidents(created_at);
CREATE INDEX IF NOT EXISTS idx_incidents_risk_status
  ON incidents(suggested_risk, status);
CREATE INDEX IF NOT EXISTS idx_actions_incident_id
  ON corrective_actions(incident_id);
CREATE INDEX IF NOT EXISTS idx_actions_status
  ON corrective_actions(status);
CREATE INDEX IF NOT EXISTS idx_actions_deadline
  ON corrective_actions(deadline);
CREATE INDEX IF NOT EXISTS idx_actions_team_id
  ON corrective_actions(assigned_team_id);
CREATE INDEX IF NOT EXISTS idx_history_incident_id
  ON incident_history(incident_id);
CREATE INDEX IF NOT EXISTS idx_history_created_at
  ON incident_history(created_at);
CREATE INDEX IF NOT EXISTS idx_recurrence_related_incident_id
  ON recurrence_links(related_incident_id);
