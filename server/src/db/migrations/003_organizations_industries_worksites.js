const INDUSTRIES = [
  ['MANUFACTURING', 'Manufacturing'],
  ['CONSTRUCTION', 'Construction'],
  ['HEALTHCARE', 'Healthcare'],
  ['IT_CORPORATE', 'IT and Corporate Offices'],
  ['WAREHOUSING_LOGISTICS', 'Warehousing and Logistics'],
  ['MINING', 'Mining'],
  ['HOSPITALITY', 'Hospitality'],
  ['TRANSPORTATION', 'Transportation'],
  ['OTHER', 'Other'],
];

function applyMigration3(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS industries (
      id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ) STRICT;

    CREATE TABLE IF NOT EXISTS organizations (
      id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      default_industry_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (id, default_industry_id),
      FOREIGN KEY (default_industry_id)
        REFERENCES industries(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;

    CREATE TABLE IF NOT EXISTS worksites (
      id INTEGER PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      industry_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      location TEXT,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (organization_id, code),
      UNIQUE (id, organization_id),
      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (industry_id)
        REFERENCES industries(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_worksites_organization_id
      ON worksites(organization_id);
    CREATE INDEX IF NOT EXISTS idx_worksites_industry_id
      ON worksites(industry_id);
  `);

  const insertIndustry = database.prepare(`
    INSERT INTO industries (code, name)
    VALUES (?, ?)
    ON CONFLICT(code) DO NOTHING
  `);
  for (const industry of INDUSTRIES) {
    insertIndustry.run(...industry);
  }

  const manufacturing = database.prepare(
    'SELECT id FROM industries WHERE code = ?',
  ).get('MANUFACTURING');

  database.prepare(`
    INSERT INTO organizations (code, name, default_industry_id)
    VALUES (?, ?, ?)
    ON CONFLICT(code) DO NOTHING
  `).run('DEMO', 'VoiceShield Demo Organization', manufacturing.id);

  const organization = database.prepare(
    'SELECT id FROM organizations WHERE code = ?',
  ).get('DEMO');

  database.prepare(`
    INSERT INTO worksites (organization_id, industry_id, code, name)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(organization_id, code) DO NOTHING
  `).run(organization.id, manufacturing.id, 'MAIN', 'Main Demo Site');
}

module.exports = { applyMigration3 };
