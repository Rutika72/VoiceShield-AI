const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { env } = require('../config/env');

function openDatabase(databasePath = env.databasePath) {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
  }

  const database = new DatabaseSync(databasePath);

  try {
    database.exec('PRAGMA foreign_keys = ON');
    database.exec('PRAGMA busy_timeout = 5000');

    if (databasePath !== ':memory:') {
      database.exec('PRAGMA journal_mode = WAL');
    }

    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

module.exports = { openDatabase };
