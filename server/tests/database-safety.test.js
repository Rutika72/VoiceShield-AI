const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const {
  resolveDatabasePath,
  protectedRealDatabasePath,
  developmentDatabasePath,
} = require('../src/config/env');

test('unset database paths use isolated development and test defaults', () => {
  assert.equal(resolveDatabasePath(undefined, 'development'), developmentDatabasePath);
  assert.equal(resolveDatabasePath(undefined, 'test'), ':memory:');
});

test('explicit protected real demo database is rejected', () => {
  assert.throws(
    () => resolveDatabasePath(protectedRealDatabasePath, 'development'),
    /protected real demo database/,
  );
  assert.throws(
    () => resolveDatabasePath(
      path.resolve(protectedRealDatabasePath),
      'development',
    ),
    /protected real demo database/,
  );
});

test('explicit isolated database paths remain supported', () => {
  assert.equal(
    resolveDatabasePath('C:\\tmp\\voiceshield-isolated.sqlite', 'development'),
    path.resolve('C:\\tmp\\voiceshield-isolated.sqlite'),
  );
  assert.equal(resolveDatabasePath(':memory:', 'test'), ':memory:');
});

test('production refuses an unset database path', () => {
  assert.throws(
    () => resolveDatabasePath(undefined, 'production'),
    /DATABASE_PATH is required/,
  );
});
