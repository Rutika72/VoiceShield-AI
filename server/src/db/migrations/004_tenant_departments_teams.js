function applyMigration4(database) {
  const organization = database.prepare(
    'SELECT id FROM organizations WHERE code = ?',
  ).get('DEMO');
  if (!organization) {
    throw new Error('Default demo organization is missing during migration 4');
  }

  const departmentColumns = database.prepare('PRAGMA table_info(departments)').all();
  if (!departmentColumns.some((column) => column.name === 'organization_id')) {
    database.exec(`
      ALTER TABLE departments
      ADD COLUMN organization_id INTEGER
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    `);
  }

  const teamColumns = database.prepare('PRAGMA table_info(teams)').all();
  if (!teamColumns.some((column) => column.name === 'organization_id')) {
    database.exec(`
      ALTER TABLE teams
      ADD COLUMN organization_id INTEGER
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    `);
  }

  database.prepare(`
    UPDATE departments
    SET organization_id = ?
    WHERE organization_id IS NULL
  `).run(organization.id);
  database.prepare(`
    UPDATE teams
    SET organization_id = ?
    WHERE organization_id IS NULL
  `).run(organization.id);

  database.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_id_organization
      ON departments(id, organization_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_organization_name
      ON departments(organization_id, name);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_organization_code
      ON departments(organization_id, code);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_id_organization
      ON teams(id, organization_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_organization_department_name
      ON teams(organization_id, department_id, name);
    CREATE INDEX IF NOT EXISTS idx_departments_organization_id
      ON departments(organization_id);
    CREATE INDEX IF NOT EXISTS idx_teams_organization_id
      ON teams(organization_id);

    CREATE TRIGGER IF NOT EXISTS departments_require_organization_insert
    BEFORE INSERT ON departments
    WHEN NEW.organization_id IS NULL
    BEGIN
      SELECT RAISE(ABORT, 'department organization is required');
    END;

    CREATE TRIGGER IF NOT EXISTS departments_require_organization_update
    BEFORE UPDATE OF organization_id ON departments
    WHEN NEW.organization_id IS NULL
    BEGIN
      SELECT RAISE(ABORT, 'department organization is required');
    END;

    CREATE TRIGGER IF NOT EXISTS teams_require_matching_organization_insert
    BEFORE INSERT ON teams
    WHEN NEW.organization_id IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM departments d
        WHERE d.id = NEW.department_id
          AND d.organization_id = NEW.organization_id
      )
    BEGIN
      SELECT RAISE(ABORT, 'team department must belong to its organization');
    END;

    CREATE TRIGGER IF NOT EXISTS teams_require_matching_organization_update
    BEFORE UPDATE OF organization_id, department_id ON teams
    WHEN NEW.organization_id IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM departments d
        WHERE d.id = NEW.department_id
          AND d.organization_id = NEW.organization_id
      )
    BEGIN
      SELECT RAISE(ABORT, 'team department must belong to its organization');
    END;
  `);
}

module.exports = { applyMigration4 };
