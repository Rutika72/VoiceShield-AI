const fs = require('node:fs');
const path = require('node:path');

function createV2Fixture(database) {
  const schemaPath = path.join(__dirname, '../../src/db/schema.sql');
  let version1Schema = fs.readFileSync(schemaPath, 'utf8');
  version1Schema = version1Schema
    .replace(/  team_id INTEGER,\r?\n/, '')
    .replace(/,\r?\n  FOREIGN KEY \(team_id\)[\s\S]*?\r?\n    ON DELETE SET NULL\r?\n/, '\n')
    .replace(
      /CREATE INDEX IF NOT EXISTS idx_incidents_team_id[\s\S]*?ON incidents\(team_id\);\r?\n/,
      '',
    );
  database.exec(version1Schema);
  database.exec(`
    CREATE TABLE schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    ) STRICT;
    INSERT INTO schema_migrations (version, applied_at)
    VALUES (1, '2026-11-27T18:35:04.996Z');
    ALTER TABLE incidents ADD COLUMN team_id INTEGER;
    CREATE INDEX idx_incidents_team_id ON incidents(team_id);
    INSERT INTO schema_migrations (version, applied_at)
    VALUES (2, '2026-11-28T03:19:10.906Z');
  `);

  const insertDepartment = database.prepare(`
    INSERT INTO departments (id, name, code, created_at)
    VALUES (?, ?, ?, ?)
  `);
  [
    [1, 'Production', 'PROD'],
    [2, 'Maintenance', 'MAINT'],
    [3, 'Warehouse', 'WH'],
  ].forEach(([id, name, code], index) => {
    insertDepartment.run(id, name, code, `2026-11-27T18:40:0${index}.000Z`);
  });

  const insertTeam = database.prepare(`
    INSERT INTO teams (id, name, department_id, created_at)
    VALUES (?, ?, ?, ?)
  `);
  [
    [1, 'Production Line A', 1],
    [2, 'Production Line B', 1],
    [3, 'Mechanical Maintenance', 2],
    [4, 'Electrical Maintenance', 2],
    [5, 'Warehouse Operations', 3],
  ].forEach(([id, name, departmentId], index) => {
    insertTeam.run(id, name, departmentId, `2026-11-27T18:41:0${index}.000Z`);
  });

  const insertIncident = database.prepare(`
    INSERT INTO incidents (
      id, display_id, original_transcript, normalized_summary,
      selected_language, hazard_category, issue_description, machine,
      department_id, team_id, location, anonymous, suggested_risk,
      risk_explanation, status, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'English', 'Oil leakage', ?, 'Machine 5',
      1, 1, 'Production floor', 1, 'Low', ?, ?, 1, ?, ?)
  `);
  const incidents = [
    [
      1, 'VS-2026-E5BA2AB3',
      'Machine 5 oil leakage verification incident 1',
      'Oil leakage verification incident',
      'Oil leakage verification incident',
      'No automated risk prediction was performed in Phase 4.',
      'In Progress',
      '2026-11-28T03:22:57.790Z',
      '2026-11-28T03:25:00.000Z',
    ],
    [
      2, 'VS-2026-1F1F1FAF',
      'Machine 5 oil leakage verification incident 2',
      'Oil leakage verification incident',
      'Oil leakage verification incident',
      'No automated risk prediction was performed in Phase 4.',
      'New',
      '2026-11-28T03:22:57.821Z',
      '2026-11-28T03:22:57.821Z',
    ],
    [
      3, 'VS-2026-F8BAE95C',
      'Machine 5 oil leakage verification incident 3',
      'Oil leakage verification incident',
      'Oil leakage verification incident',
      'No automated risk prediction was performed in Phase 4.',
      'New',
      '2026-11-28T03:22:57.831Z',
      '2026-11-28T03:22:57.831Z',
    ],
  ];
  incidents.forEach((incident) => insertIncident.run(...incident));

  database.prepare(`
    INSERT INTO incident_history (
      id, incident_id, event_type, from_value, to_value, details, actor, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    1, 1, 'CREATED', null, 'New', 'Initial incident record created',
    'system', '2026-11-28T03:22:57.790Z',
  );
  database.prepare(`
    INSERT INTO incident_history (
      id, incident_id, event_type, from_value, to_value, details, actor, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    2, 1, 'STATUS_CHANGED', 'New', 'In Progress', 'Investigation started',
    'Demo Manager', '2026-11-28T03:25:00.000Z',
  );
  database.prepare(`
    INSERT INTO incident_history (
      id, incident_id, event_type, from_value, to_value, details, actor, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    3, 2, 'CREATED', null, 'New', 'Initial incident record created',
    'system', '2026-11-28T03:22:57.821Z',
  );
  database.prepare(`
    INSERT INTO incident_history (
      id, incident_id, event_type, from_value, to_value, details, actor, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    4, 3, 'CREATED', null, 'New', 'Initial incident record created',
    'system', '2026-11-28T03:22:57.831Z',
  );

  database.prepare(`
    INSERT INTO corrective_actions (
      id, incident_id, title, instructions, assigned_team_id, status,
      deadline, created_at, updated_at
    ) VALUES (1, 1, 'Inspect Machine 5', 'Check and repair the leak', 1,
      'In Progress', '2026-11-30T00:00:00.000Z',
      '2026-11-28T03:26:00.000Z', '2026-11-28T03:26:00.000Z')
  `).run();
  database.prepare(`
    INSERT INTO recurrence_links (
      id, incident_id, related_incident_id, matching_reasons, created_at
    ) VALUES (1, 1, 2, 'Machine and hazard category match',
      '2026-11-28T03:26:30.000Z')
  `).run();
}

module.exports = { createV2Fixture };
