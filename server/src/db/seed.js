const { openDatabase } = require('./connection');
const { migrateDatabase } = require('./migrate');

const departments = [
  ['Production', 'PROD'],
  ['Maintenance', 'MAINT'],
  ['Warehouse', 'WH'],
];

const teams = [
  ['Production Line A', 'PROD'],
  ['Production Line B', 'PROD'],
  ['Mechanical Maintenance', 'MAINT'],
  ['Electrical Maintenance', 'MAINT'],
  ['Warehouse Operations', 'WH'],
];

function seedDatabase(database) {
  migrateDatabase(database);
  const organization = database.prepare(
    'SELECT id FROM organizations WHERE code = ?',
  ).get('DEMO');
  if (!organization) {
    throw new Error('Default demo organization is unavailable for seeding');
  }

  const insertDepartment = database.prepare(`
    INSERT INTO departments (organization_id, name, code) VALUES (?, ?, ?)
    ON CONFLICT(organization_id, name) DO NOTHING
  `);
  const findDepartment = database.prepare(
    'SELECT id FROM departments WHERE organization_id = ? AND code = ?',
  );

  database.exec('BEGIN IMMEDIATE');
  try {
    for (const [name, code] of departments) {
      insertDepartment.run(organization.id, name, code);
    }
    const insertTeam = database.prepare(`
      INSERT INTO teams (organization_id, name, department_id)
      VALUES (?, ?, ?)
      ON CONFLICT(organization_id, department_id, name) DO NOTHING
    `);
    for (const [name, departmentCode] of teams) {
      const department = findDepartment.get(organization.id, departmentCode);
      if (department) insertTeam.run(organization.id, name, department.id);
    }
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

if (require.main === module) {
  const database = openDatabase();
  try {
    seedDatabase(database);
    console.info('Database seed completed; existing records were preserved.');
  } catch (error) {
    console.error('Database seed failed:', error);
    process.exitCode = 1;
  } finally {
    database.close();
  }
}

module.exports = { seedDatabase };
