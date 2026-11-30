const assert = require('node:assert/strict');
const test = require('node:test');
const { openDatabase } = require('../src/db/connection');
const { migrateDatabase } = require('../src/db/migrate');
const { seedAuthorizationCatalog } = require('../src/db/migrations/011_identity_foundation');

function createVersion10Database() {
  const database = openDatabase(':memory:');
  migrateDatabase(database, { targetVersion: 10 });
  return database;
}

function getDemoScope(database) {
  const scope = database.prepare(`
    SELECT organization.id AS organizationId,
           worksite.id AS worksiteId,
           worksite.industry_id AS industryId
    FROM organizations organization
    JOIN worksites worksite
      ON worksite.organization_id = organization.id
    WHERE organization.code = 'DEMO' AND worksite.code = 'MAIN'
  `).get();
  assert.ok(scope);
  return scope;
}

function insertUser(database, suffix = 'one') {
  const result = database.prepare(`
    INSERT INTO users (display_name, normalized_email, status, activated_at)
    VALUES (?, ?, 'active', '2026-11-30T00:00:00.000Z')
  `).run(`Test User ${suffix}`, `user.${suffix}@example.test`);
  return Number(result.lastInsertRowid);
}

function insertBusinessRecords(database) {
  const scope = getDemoScope(database);
  const category = database.prepare(`
    SELECT id, legacy_label FROM hazard_categories WHERE code = 'OTHER'
  `).get();
  const incidentResult = database.prepare(`
    INSERT INTO incidents (
      display_id, organization_id, worksite_id, original_transcript,
      selected_language, hazard_category, hazard_category_id, suggested_risk,
      status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'en', ?, ?, 'High', 'In Progress', ?, ?)
  `).run(
    'VS-DEMO-MAIN-2026-000001',
    scope.organizationId,
    scope.worksiteId,
    'Legacy incident transcript',
    category.legacy_label,
    category.id,
    '2026-11-29T10:00:00.000Z',
    '2026-11-29T11:00:00.000Z',
  );
  const incidentId = Number(incidentResult.lastInsertRowid);

  database.prepare(`
    INSERT INTO corrective_actions (
      organization_id, incident_id, title, instructions, status, deadline,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'In Progress', ?, ?, ?)
  `).run(
    scope.organizationId,
    incidentId,
    'Inspect legacy equipment',
    'Verify the reported condition',
    '2026-12-05',
    '2026-11-29T12:00:00.000Z',
    '2026-11-29T12:00:00.000Z',
  );

  database.prepare(`
    INSERT INTO incident_history (
      organization_id, incident_id, event_type, from_value, to_value,
      details, actor, created_at
    ) VALUES (?, ?, 'STATUS_CHANGED', 'New', 'In Progress', ?, ?, ?)
  `).run(
    scope.organizationId,
    incidentId,
    'Legacy history entry',
    'Legacy Demo Manager',
    '2026-11-29T11:00:00.000Z',
  );

  database.prepare(`
    INSERT INTO incident_translations (
      incident_id, organization_id, language_code, translated_text,
      provider, strategy, source_language, target_language, status,
      generation_timestamp, created_at
    ) VALUES (?, ?, 'hi', ?, 'gemini', 'legacy', 'en', 'hi',
      'generated', ?, ?)
  `).run(
    incidentId,
    scope.organizationId,
    'Legacy translated transcript',
    '2026-11-29T10:30:00.000Z',
    '2026-11-29T10:30:00.000Z',
  );
}

function businessRecordSnapshot(database) {
  return {
    incidents: database.prepare(`
      SELECT id, display_id, original_transcript, status, created_at, updated_at
      FROM incidents ORDER BY id
    `).all(),
    correctiveActions: database.prepare(`
      SELECT id, organization_id, incident_id, title, instructions, status,
             deadline, created_at, updated_at
      FROM corrective_actions ORDER BY id
    `).all(),
    translations: database.prepare(`
      SELECT incident_id, organization_id, language_code, translated_text,
             provider, strategy, source_language, target_language, status,
             generation_timestamp, created_at
      FROM incident_translations ORDER BY incident_id, language_code
    `).all(),
  };
}

test('a fresh in-memory database applies migrations 001 through 014', () => {
  const database = openDatabase(':memory:');
  try {
    assert.deepEqual(migrateDatabase(database), { applied: true, version: 14 });
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count,
      14,
    );
    assert.ok(database.prepare(`
      SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auth_sessions'
    `).get());
    assert.ok(database.prepare('PRAGMA table_info(incident_history)')
      .all().some((column) => column.name === 'actor_user_id'));
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('a version 010 database upgrades through 011 without rebuilding business tables', () => {
  const database = createVersion10Database();
  try {
    assert.equal(
      database.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version,
      10,
    );
    assert.deepEqual(
      migrateDatabase(database, { targetVersion: 11 }),
      { applied: true, version: 11 },
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('migration 011 preserves incident, corrective-action, and translation records', () => {
  const database = createVersion10Database();
  try {
    insertBusinessRecords(database);
    const before = businessRecordSnapshot(database);

    migrateDatabase(database, { targetVersion: 11 });

    assert.deepEqual(businessRecordSnapshot(database), before);
    assert.equal(
      database.prepare('SELECT display_id FROM incidents WHERE id = 1').get().display_id,
      'VS-DEMO-MAIN-2026-000001',
    );
  } finally {
    database.close();
  }
});

test('migration 011 preserves history and leaves every legacy actor_user_id null', () => {
  const database = createVersion10Database();
  try {
    insertBusinessRecords(database);
    const before = database.prepare(`
      SELECT id, organization_id, incident_id, event_type, from_value, to_value,
             details, actor, created_at
      FROM incident_history ORDER BY id
    `).all();

    migrateDatabase(database, { targetVersion: 11 });

    assert.deepEqual(database.prepare(`
      SELECT id, organization_id, incident_id, event_type, from_value, to_value,
             details, actor, created_at
      FROM incident_history ORDER BY id
    `).all(), before);
    assert.equal(
      database.prepare(`
        SELECT COUNT(*) AS count FROM incident_history WHERE actor_user_id IS NOT NULL
      `).get().count,
      0,
    );
  } finally {
    database.close();
  }
});

test('migrations 012 and 013 preserve existing business and history rows', () => {
  const database = createVersion10Database();
  try {
    insertBusinessRecords(database);
    migrateDatabase(database, { targetVersion: 11 });
    const before = businessRecordSnapshot(database);
    const historyBefore = database.prepare(`
      SELECT id, organization_id, incident_id, event_type, from_value, to_value,
             details, actor, actor_user_id, created_at
      FROM incident_history ORDER BY id
    `).all();

    migrateDatabase(database);

    assert.deepEqual(businessRecordSnapshot(database), before);
    assert.deepEqual(database.prepare(`
      SELECT id, organization_id, incident_id, event_type, from_value, to_value,
             details, actor, actor_user_id, created_at
      FROM incident_history ORDER BY id
    `).all(), historyBefore);
  } finally {
    database.close();
  }
});

test('history actors require active membership in the incident organization', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database, { targetVersion: 12 });
    insertBusinessRecords(database);
    const scope = getDemoScope(database);
    const actorId = insertUser(database, 'history-actor');
    database.prepare(`
      INSERT INTO organization_memberships (user_id, organization_id, status)
      VALUES (?, ?, 'active')
    `).run(actorId, scope.organizationId);

    const historyId = database.prepare(
      'SELECT id FROM incident_history ORDER BY id LIMIT 1',
    ).get().id;
    database.prepare(`
      UPDATE incident_history SET actor_user_id = ? WHERE id = ?
    `).run(actorId, historyId);
    assert.equal(
      database.prepare('SELECT actor_user_id FROM incident_history WHERE id = ?')
        .get(historyId).actor_user_id,
      actorId,
    );

    database.prepare(`
      INSERT INTO incident_history (
        organization_id, incident_id, event_type, actor, actor_user_id
      ) VALUES (?, 1, 'ANONYMOUS_NOTE', 'Anonymous', NULL)
    `).run(scope.organizationId);

    const otherOrganizationId = Number(database.prepare(`
      INSERT INTO organizations (code, name, default_industry_id)
      VALUES ('HISTORY-OTHER', 'History Other Organization', ?)
    `).run(scope.industryId).lastInsertRowid);
    const otherActorId = insertUser(database, 'history-other-org-actor');
    database.prepare(`
      INSERT INTO organization_memberships (user_id, organization_id, status)
      VALUES (?, ?, 'active')
    `).run(otherActorId, otherOrganizationId);

    assert.throws(() => database.prepare(`
      UPDATE incident_history SET actor_user_id = ? WHERE id = ?
    `).run(otherActorId, historyId), /active organization member/);
    assert.throws(() => database.prepare(`
      INSERT INTO incident_history (
        organization_id, incident_id, event_type, actor, actor_user_id
      ) VALUES (?, 1, 'CROSS_ORG_ACTOR', 'Other User', ?)
    `).run(scope.organizationId, otherActorId), /active organization member/);
    assert.equal(
      database.prepare('SELECT actor_user_id FROM incident_history WHERE id = ?')
        .get(historyId).actor_user_id,
      actorId,
    );
  } finally {
    database.close();
  }
});

test('migration 011 seeds the original system roles and permissions idempotently', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database, { targetVersion: 11 });
    const before = {
      roles: database.prepare('SELECT COUNT(*) AS count FROM roles').get().count,
      permissions: database.prepare('SELECT COUNT(*) AS count FROM permissions').get().count,
      mappings: database.prepare('SELECT COUNT(*) AS count FROM role_permissions').get().count,
    };
    assert.equal(before.roles, 8);
    assert.equal(before.permissions, 13);

    const roleCodes = database.prepare(
      'SELECT role_code FROM roles ORDER BY role_code',
    ).all().map(({ role_code }) => role_code);
    assert.deepEqual(roleCodes, [
      'auditor',
      'capa_owner',
      'ehs_administrator',
      'investigator',
      'organization_owner',
      'site_manager',
      'trainer',
      'worker',
    ]);
    const permissionCodes = database.prepare(
      'SELECT permission_code FROM permissions ORDER BY permission_code',
    ).all().map(({ permission_code }) => permission_code);
    assert.deepEqual(permissionCodes, [
      'analytics.read',
      'audit.manage',
      'capa.manage',
      'capa.read',
      'capa.update_assigned',
      'incident.create',
      'incident.investigate',
      'incident.read',
      'incident.status.update',
      'membership.manage',
      'risk.approve',
      'role.assign',
      'training.manage',
    ]);

    seedAuthorizationCatalog(database);
    seedAuthorizationCatalog(database);
    assert.deepEqual({
      roles: database.prepare('SELECT COUNT(*) AS count FROM roles').get().count,
      permissions: database.prepare('SELECT COUNT(*) AS count FROM permissions').get().count,
      mappings: database.prepare('SELECT COUNT(*) AS count FROM role_permissions').get().count,
    }, before);
  } finally {
    database.close();
  }
});

test('migration 012 installs the exact explicit role-permission mappings', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const mappings = database.prepare(`
      SELECT role_code, permission_code
      FROM role_permissions
      ORDER BY role_code, permission_code
    `).all().reduce((result, { role_code, permission_code }) => {
      result[role_code].push(permission_code);
      return result;
    }, {
      organization_owner: [],
      ehs_administrator: [],
      site_manager: [],
      investigator: [],
      capa_owner: [],
      auditor: [],
      trainer: [],
      worker: [],
    });

    assert.deepEqual(mappings, {
      organization_owner: [
        'analytics.read', 'audit.manage', 'audit.read', 'capa.manage', 'capa.read',
        'capa.update_assigned', 'incident.create', 'incident.investigate',
        'incident.read', 'incident.status.update', 'membership.manage', 'risk.approve',
        'role.assign', 'training.manage',
      ],
      ehs_administrator: [
        'analytics.read', 'audit.manage', 'audit.read', 'capa.manage', 'capa.read',
        'capa.update_assigned', 'incident.create', 'incident.investigate',
        'incident.read', 'incident.status.update', 'membership.manage', 'risk.approve',
        'training.manage',
      ],
      site_manager: [
        'analytics.read', 'capa.manage', 'capa.read', 'incident.create',
        'incident.investigate', 'incident.read', 'incident.status.update', 'risk.approve',
      ],
      investigator: [
        'capa.read', 'incident.investigate', 'incident.read', 'incident.status.update',
      ],
      capa_owner: ['capa.read', 'capa.update_assigned', 'incident.read'],
      auditor: ['analytics.read', 'audit.read', 'capa.read', 'incident.read'],
      trainer: ['training.manage'],
      worker: ['incident.create'],
    });
  } finally {
    database.close();
  }
});

test('external identity issuer and subject pairs are unique independent of email', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const firstUserId = insertUser(database, 'identity-one');
    const secondUserId = insertUser(database, 'identity-two');
    const insertIdentity = database.prepare(`
      INSERT INTO external_identities (user_id, issuer, subject)
      VALUES (?, ?, ?)
    `);
    insertIdentity.run(firstUserId, 'https://issuer.example.test', 'stable-subject');
    assert.throws(
      () => insertIdentity.run(secondUserId, 'https://issuer.example.test', 'stable-subject'),
      /UNIQUE constraint failed/,
    );
    insertIdentity.run(secondUserId, 'https://issuer.example.test', 'different-subject');
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM external_identities').get().count,
      2,
    );
  } finally {
    database.close();
  }
});

test('worksite memberships require organization membership and matching worksite scope', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const scope = getDemoScope(database);
    const userId = insertUser(database, 'membership');
    assert.throws(() => database.prepare(`
      INSERT INTO organization_memberships (user_id, organization_id, status)
      VALUES (?, 99999, 'active')
    `).run(userId), /FOREIGN KEY constraint failed/);
    const insertWorksiteMembership = database.prepare(`
      INSERT INTO worksite_memberships (user_id, organization_id, worksite_id, status)
      VALUES (?, ?, ?, 'active')
    `);
    assert.throws(
      () => insertWorksiteMembership.run(userId, scope.organizationId, scope.worksiteId),
      /FOREIGN KEY constraint failed/,
    );

    database.prepare(`
      INSERT INTO organization_memberships (user_id, organization_id, status)
      VALUES (?, ?, 'active')
    `).run(userId, scope.organizationId);

    const otherOrganization = Number(database.prepare(`
      INSERT INTO organizations (code, name, default_industry_id)
      VALUES ('OTHER', 'Other Organization', ?)
    `).run(scope.industryId).lastInsertRowid);
    const otherWorksite = Number(database.prepare(`
      INSERT INTO worksites (organization_id, industry_id, code, name)
      VALUES (?, ?, 'OTHER', 'Other Worksite')
    `).run(otherOrganization, scope.industryId).lastInsertRowid);

    assert.throws(
      () => insertWorksiteMembership.run(userId, scope.organizationId, otherWorksite),
      /FOREIGN KEY constraint failed/,
    );
  } finally {
    database.close();
  }
});

test('role assignments enforce role scope and worksite membership', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const scope = getDemoScope(database);
    const userId = insertUser(database, 'role-target');
    const grantorId = insertUser(database, 'role-grantor');
    for (const memberId of [userId, grantorId]) {
      database.prepare(`
        INSERT INTO organization_memberships (user_id, organization_id, status)
        VALUES (?, ?, 'active')
      `).run(memberId, scope.organizationId);
    }
    database.prepare(`
      INSERT INTO worksite_memberships (user_id, organization_id, worksite_id, status)
      VALUES (?, ?, ?, 'active')
    `).run(userId, scope.organizationId, scope.worksiteId);
    database.prepare(`
      INSERT INTO worksite_memberships (user_id, organization_id, worksite_id, status)
      VALUES (?, ?, ?, 'active')
    `).run(grantorId, scope.organizationId, scope.worksiteId);

    const insertAssignment = database.prepare(`
      INSERT INTO role_assignments (
        user_id, organization_id, worksite_id, role_code, scope_type,
        granted_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);
    assert.throws(
      () => insertAssignment.run(
        userId, scope.organizationId, scope.worksiteId,
        'organization_owner', 'worksite', grantorId,
      ),
      /FOREIGN KEY constraint failed/,
    );

    const withoutSiteMembership = insertUser(database, 'no-site');
    database.prepare(`
      INSERT INTO organization_memberships (user_id, organization_id, status)
      VALUES (?, ?, 'active')
    `).run(withoutSiteMembership, scope.organizationId);
    assert.throws(
      () => insertAssignment.run(
        withoutSiteMembership, scope.organizationId, scope.worksiteId,
        'worker', 'worksite', grantorId,
      ),
      /active target and grantor memberships/,
    );

    insertAssignment.run(
      userId, scope.organizationId, scope.worksiteId,
      'worker', 'worksite', grantorId,
    );
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM role_assignments').get().count,
      1,
    );
  } finally {
    database.close();
  }
});

test('role assignments require active users and memberships and deactivation revokes access', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const scope = getDemoScope(database);
    const userId = insertUser(database, 'lifecycle-target');
    const grantorId = insertUser(database, 'lifecycle-grantor');
    for (const memberId of [userId, grantorId]) {
      database.prepare(`
        INSERT INTO organization_memberships (user_id, organization_id, status)
        VALUES (?, ?, 'active')
      `).run(memberId, scope.organizationId);
    }
    database.prepare(`
      INSERT INTO worksite_memberships (user_id, organization_id, worksite_id, status)
      VALUES (?, ?, ?, 'active')
    `).run(userId, scope.organizationId, scope.worksiteId);

    const insertAssignment = database.prepare(`
      INSERT INTO role_assignments (
        user_id, organization_id, worksite_id, role_code, scope_type,
        granted_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertAssignment.run(
      userId, scope.organizationId, scope.worksiteId,
      'worker', 'worksite', grantorId,
    );
    insertAssignment.run(
      userId, scope.organizationId, null,
      'ehs_administrator', 'organization', grantorId,
    );

    const sessionInsert = database.prepare(`
      INSERT INTO auth_sessions (
        user_id, token_hash, idle_expires_at, absolute_expires_at
      ) VALUES (?, ?, '2030-01-01T00:00:00.000Z', '2030-01-02T00:00:00.000Z')
    `);
    sessionInsert.run(userId, 'b'.repeat(64));

    database.prepare(`
      UPDATE worksite_memberships SET status = 'suspended'
      WHERE user_id = ? AND organization_id = ? AND worksite_id = ?
    `).run(userId, scope.organizationId, scope.worksiteId);
    const afterWorksiteSuspension = database.prepare(`
      SELECT role_code, revoked_at FROM role_assignments
      WHERE user_id = ? ORDER BY role_code
    `).all(userId);
    assert.ok(afterWorksiteSuspension.find(({ role_code }) => role_code === 'worker').revoked_at);
    assert.equal(
      afterWorksiteSuspension.find(({ role_code }) => role_code === 'ehs_administrator').revoked_at,
      null,
    );
    assert.ok(database.prepare(
      'SELECT revoked_at FROM auth_sessions WHERE user_id = ?',
    ).get(userId).revoked_at);
    assert.throws(() => insertAssignment.run(
      userId, scope.organizationId, scope.worksiteId,
      'worker', 'worksite', grantorId,
    ), /active target and grantor memberships/);

    database.prepare(`
      UPDATE worksite_memberships SET status = 'active'
      WHERE user_id = ? AND organization_id = ? AND worksite_id = ?
    `).run(userId, scope.organizationId, scope.worksiteId);
    insertAssignment.run(
      userId, scope.organizationId, scope.worksiteId,
      'worker', 'worksite', grantorId,
    );
    sessionInsert.run(userId, 'c'.repeat(64));

    database.prepare(`
      UPDATE organization_memberships SET status = 'suspended'
      WHERE user_id = ? AND organization_id = ?
    `).run(userId, scope.organizationId);
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM role_assignments
      WHERE user_id = ? AND revoked_at IS NULL
    `).get(userId).count, 0);
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM auth_sessions
      WHERE user_id = ? AND revoked_at IS NULL
    `).get(userId).count, 0);
    assert.throws(() => insertAssignment.run(
      userId, scope.organizationId, null,
      'ehs_administrator', 'organization', grantorId,
    ), /active target and grantor memberships/);

    database.prepare(`
      UPDATE organization_memberships SET status = 'active'
      WHERE user_id = ? AND organization_id = ?
    `).run(userId, scope.organizationId);
    insertAssignment.run(
      userId, scope.organizationId, null,
      'ehs_administrator', 'organization', grantorId,
    );
    sessionInsert.run(userId, 'd'.repeat(64));
    database.prepare(`
      UPDATE users SET status = 'suspended' WHERE id = ?
    `).run(userId);
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM role_assignments
      WHERE user_id = ? AND revoked_at IS NULL
    `).get(userId).count, 0);
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM auth_sessions
      WHERE user_id = ? AND revoked_at IS NULL
    `).get(userId).count, 0);
    assert.throws(() => insertAssignment.run(
      userId, scope.organizationId, null,
      'ehs_administrator', 'organization', grantorId,
    ), /active target and grantor memberships/);

    const invitedUserId = Number(database.prepare(`
      INSERT INTO users (display_name, status)
      VALUES ('Invited Lifecycle User', 'invited')
    `).run().lastInsertRowid);
    database.prepare(`
      INSERT INTO organization_memberships (user_id, organization_id, status)
      VALUES (?, ?, 'active')
    `).run(invitedUserId, scope.organizationId);
    assert.throws(() => database.prepare(`
      INSERT INTO role_assignments (
        user_id, organization_id, role_code, scope_type, grantor_type
      ) VALUES (?, ?, 'ehs_administrator', 'organization', 'bootstrap')
    `).run(invitedUserId, scope.organizationId), /active target and grantor memberships/);

    const inactiveGrantorId = insertUser(database, 'inactive-grantor');
    database.prepare(`
      INSERT INTO organization_memberships (user_id, organization_id, status)
      VALUES (?, ?, 'active')
    `).run(inactiveGrantorId, scope.organizationId);
    database.prepare('UPDATE users SET status = ? WHERE id = ?')
      .run('suspended', inactiveGrantorId);
    assert.throws(() => database.prepare(`
      INSERT INTO role_assignments (
        user_id, organization_id, role_code, scope_type, granted_by_user_id
      ) VALUES (?, ?, 'ehs_administrator', 'organization', ?)
    `).run(grantorId, scope.organizationId, inactiveGrantorId),
    /active target and grantor memberships/);
  } finally {
    database.close();
  }
});

test('active role assignment indexes reject duplicates but allow a later regrant', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const scope = getDemoScope(database);
    const userId = insertUser(database, 'duplicate-role');
    database.prepare(`
      INSERT INTO organization_memberships (user_id, organization_id, status)
      VALUES (?, ?, 'active')
    `).run(userId, scope.organizationId);
    database.prepare(`
      INSERT INTO worksite_memberships (user_id, organization_id, worksite_id, status)
      VALUES (?, ?, ?, 'active')
    `).run(userId, scope.organizationId, scope.worksiteId);
    const insert = database.prepare(`
      INSERT INTO role_assignments (
        user_id, organization_id, worksite_id, role_code, scope_type,
        grantor_type
      ) VALUES (?, ?, ?, 'worker', 'worksite', 'bootstrap')
    `);
    insert.run(userId, scope.organizationId, scope.worksiteId);
    assert.throws(
      () => insert.run(userId, scope.organizationId, scope.worksiteId),
      /UNIQUE constraint failed/,
    );
    database.prepare(`
      UPDATE role_assignments SET revoked_at = '2026-11-30T12:00:00.000Z'
      WHERE user_id = ? AND role_code = 'worker'
    `).run(userId);
    insert.run(userId, scope.organizationId, scope.worksiteId);
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM role_assignments').get().count,
      2,
    );

    const orgAssignment = database.prepare(`
      INSERT INTO role_assignments (
        user_id, organization_id, role_code, scope_type, grantor_type
      ) VALUES (?, ?, 'ehs_administrator', 'organization', 'bootstrap')
    `);
    orgAssignment.run(userId, scope.organizationId);
    assert.throws(
      () => orgAssignment.run(userId, scope.organizationId),
      /UNIQUE constraint failed/,
    );
  } finally {
    database.close();
  }
});

test('session token hashes must be unique', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const userId = insertUser(database, 'session');
    const insert = database.prepare(`
      INSERT INTO auth_sessions (
        user_id, token_hash, idle_expires_at, absolute_expires_at
      ) VALUES (?, ?, '2026-11-30T13:00:00.000Z', '2026-11-30T18:00:00.000Z')
    `);
    const tokenHash = 'a'.repeat(64);
    insert.run(userId, tokenHash);
    assert.throws(() => insert.run(userId, tokenHash), /UNIQUE constraint failed/);
    assert.equal(
      database.prepare('SELECT token_hash FROM auth_sessions').get().token_hash,
      tokenHash,
    );
  } finally {
    database.close();
  }
});

test('consumed OIDC flows cannot be reset or have transaction data changed', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database, { targetVersion: 12 });
    const flowId = Number(database.prepare(`
      INSERT INTO oidc_auth_flows (
        provider_issuer, state_hash, nonce_hash, pkce_verifier_ciphertext,
        encryption_key_version, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'https://issuer.example.test',
      'e'.repeat(64),
      'f'.repeat(64),
      Buffer.from('encrypted-test-verifier'),
      'test-key-v1',
      '2030-01-01T00:00:00.000Z',
    ).lastInsertRowid);

    database.prepare(`
      UPDATE oidc_auth_flows
      SET consumed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ?
    `).run(flowId);
    assert.throws(() => database.prepare(`
      UPDATE oidc_auth_flows SET consumed_at = NULL WHERE id = ?
    `).run(flowId), /consumed OIDC flow is immutable/);
    assert.throws(() => database.prepare(`
      UPDATE oidc_auth_flows SET state_hash = ? WHERE id = ?
    `).run('a'.repeat(64), flowId), /immutable/);
    database.prepare('DELETE FROM oidc_auth_flows WHERE id = ?').run(flowId);
    assert.throws(() => database.prepare(`
      INSERT INTO oidc_auth_flows (
        provider_issuer, state_hash, nonce_hash, pkce_verifier_ciphertext,
        encryption_key_version, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'https://issuer.example.test',
      'e'.repeat(64),
      '1'.repeat(64),
      Buffer.from('new-ciphertext'),
      'test-key-v1',
      '2030-01-01T00:00:00.000Z',
    ), /consumed OIDC state cannot be reused/);
  } finally {
    database.close();
  }
});

test('migration 012 retains consumed OIDC state hashes already present at version 011', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database, { targetVersion: 11 });
    const stateHash = '9'.repeat(64);
    const flowId = Number(database.prepare(`
      INSERT INTO oidc_auth_flows (
        provider_issuer, state_hash, nonce_hash, pkce_verifier_ciphertext,
        encryption_key_version, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'https://issuer.example.test',
      stateHash,
      '8'.repeat(64),
      Buffer.from('encrypted-test-verifier'),
      'test-key-v1',
      '2030-01-01T00:00:00.000Z',
    ).lastInsertRowid);
    database.prepare(`
      UPDATE oidc_auth_flows
      SET consumed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ?
    `).run(flowId);

    migrateDatabase(database, { targetVersion: 12 });
    database.prepare('DELETE FROM oidc_auth_flows WHERE id = ?').run(flowId);
    assert.throws(() => database.prepare(`
      INSERT INTO oidc_auth_flows (
        provider_issuer, state_hash, nonce_hash, pkce_verifier_ciphertext,
        encryption_key_version, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'https://issuer.example.test',
      stateHash,
      '7'.repeat(64),
      Buffer.from('new-ciphertext'),
      'test-key-v1',
      '2030-01-01T00:00:00.000Z',
    ), /consumed OIDC state cannot be reused/);
  } finally {
    database.close();
  }
});

test('worksite-scoped audit events require active membership at that worksite', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const scope = getDemoScope(database);
    const actorId = insertUser(database, 'audit-actor');
    database.prepare(`
      INSERT INTO organization_memberships (user_id, organization_id, status)
      VALUES (?, ?, 'active')
    `).run(actorId, scope.organizationId);

    const insertEvent = database.prepare(`
      INSERT INTO audit_events (
        organization_id, worksite_id, actor_user_id, action, resource_type
      ) VALUES (?, ?, ?, 'incident.read', 'incident')
    `);
    insertEvent.run(scope.organizationId, null, actorId);

    const otherWorksiteId = Number(database.prepare(`
      INSERT INTO worksites (organization_id, industry_id, code, name)
      VALUES (?, ?, 'AUDIT-OTHER', 'Audit Other Worksite')
    `).run(scope.organizationId, scope.industryId).lastInsertRowid);
    const otherOrganizationId = Number(database.prepare(`
      INSERT INTO organizations (code, name, default_industry_id)
      VALUES ('AUDIT-OTHER-ORG', 'Audit Other Organization', ?)
    `).run(scope.industryId).lastInsertRowid);
    const otherOrganizationWorksiteId = Number(database.prepare(`
      INSERT INTO worksites (organization_id, industry_id, code, name)
      VALUES (?, ?, 'AUDIT-OTHER-ORG-SITE', 'Other Organization Worksite')
    `).run(otherOrganizationId, scope.industryId).lastInsertRowid);
    assert.throws(
      () => insertEvent.run(
        scope.organizationId, otherOrganizationWorksiteId, null,
      ),
      /FOREIGN KEY constraint failed/,
    );
    assert.throws(
      () => insertEvent.run(scope.organizationId, scope.worksiteId, actorId),
      /active membership at the event scope/,
    );

    database.prepare(`
      INSERT INTO worksite_memberships (
        user_id, organization_id, worksite_id, status
      ) VALUES (?, ?, ?, 'active')
    `).run(actorId, scope.organizationId, scope.worksiteId);
    insertEvent.run(scope.organizationId, scope.worksiteId, actorId);
    const eventId = database.prepare(
      'SELECT id FROM audit_events WHERE worksite_id = ?',
    ).get(scope.worksiteId).id;
    assert.throws(() => database.prepare(`
      UPDATE audit_events SET worksite_id = ? WHERE id = ?
    `).run(otherWorksiteId, eventId), /active membership at the event scope/);

    database.prepare(`
      UPDATE worksite_memberships SET status = 'suspended'
      WHERE user_id = ? AND organization_id = ? AND worksite_id = ?
    `).run(actorId, scope.organizationId, scope.worksiteId);
    assert.throws(
      () => insertEvent.run(scope.organizationId, scope.worksiteId, actorId),
      /active membership at the event scope/,
    );
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM audit_events').get().count,
      2,
    );
  } finally {
    database.close();
  }
});

test('foreign-key violations are rejected across identity and authorization tables', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    assert.throws(() => database.prepare(`
      INSERT INTO external_identities (user_id, issuer, subject)
      VALUES (99999, 'https://issuer.example.test', 'unknown-user')
    `).run(), /FOREIGN KEY constraint failed/);
    assert.throws(() => database.prepare(`
      INSERT INTO role_permissions (role_code, permission_code)
      VALUES ('unknown-role', 'incident.read')
    `).run(), /FOREIGN KEY constraint failed/);
    assert.throws(() => database.prepare(`
      INSERT INTO audit_events (
        organization_id, action, resource_type
      ) VALUES (99999, 'incident.created', 'incident')
    `).run(), /FOREIGN KEY constraint failed/);
    assert.throws(() => database.prepare(`
      INSERT INTO audit_events (action, resource_type, metadata_json)
      VALUES ('session.created', 'session', '{"access_token":"sensitive-value"}')
    `).run(), /audit metadata exceeds limits or contains an unsupported field/);
    database.prepare(`
      INSERT INTO audit_events (action, resource_type, metadata_json)
      VALUES ('incident.status.updated', 'incident', '{"to_status":"Resolved"}')
    `).run();
    const eventId = database.prepare('SELECT id FROM audit_events').get().id;
    assert.throws(() => database.prepare(`
      UPDATE audit_events SET metadata_json = '{"to_status":{"value":"nested"}}'
      WHERE id = ?
    `).run(eventId), /audit metadata exceeds limits or contains an unsupported field/);
    assert.throws(() => database.prepare(`
      UPDATE audit_events SET metadata_json = '{"unknown":"value"}'
      WHERE id = ?
    `).run(eventId), /audit metadata exceeds limits or contains an unsupported field/);
    assert.throws(() => database.prepare(`
      UPDATE audit_events SET metadata_json = ? WHERE id = ?
    `).run(JSON.stringify({ reason_code: 'x'.repeat(600) }), eventId),
    /audit metadata exceeds limits or contains an unsupported field/);
    assert.throws(() => database.prepare(`
      UPDATE audit_events SET metadata_json = ? WHERE id = ?
    `).run(JSON.stringify({ reason_code: 'x'.repeat(2050) }), eventId),
    /audit metadata exceeds limits or contains an unsupported field/);
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM audit_events').get().count,
      1,
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('migration 012 is recorded once and does not rewrite migration metadata on rerun', () => {
  const database = openDatabase(':memory:');
  try {
    assert.deepEqual(
      migrateDatabase(database, { targetVersion: 12 }),
      { applied: true, version: 12 },
    );
    const before = database.prepare(`
      SELECT version, applied_at FROM schema_migrations ORDER BY version
    `).all();
    assert.deepEqual(
      migrateDatabase(database, { targetVersion: 12 }),
      { applied: false, version: 12 },
    );
    assert.deepEqual(database.prepare(`
      SELECT version, applied_at FROM schema_migrations ORDER BY version
    `).all(), before);
    assert.equal(before.length, 12);
  } finally {
    database.close();
  }
});

test('target version 010 retains its prior schema and does not apply identity tables', () => {
  const database = openDatabase(':memory:');
  try {
    assert.deepEqual(
      migrateDatabase(database, { targetVersion: 10 }),
      { applied: true, version: 10 },
    );
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM sqlite_master
      WHERE type = 'table' AND name = 'users'
    `).get().count, 0);
    assert.equal(
      database.prepare('PRAGMA table_info(incident_history)')
        .all().some((column) => column.name === 'actor_user_id'),
      false,
    );
  } finally {
    database.close();
  }
});

test('migration 011 rolls back atomically and can be retried', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database, { targetVersion: 10 });
    database.exec(`
      CREATE TRIGGER fail_migration_11_metadata
      BEFORE INSERT ON schema_migrations
      WHEN NEW.version = 11
      BEGIN
        SELECT RAISE(ABORT, 'forced migration metadata failure');
      END
    `);

    assert.throws(
      () => migrateDatabase(database, { targetVersion: 11 }),
      /forced migration metadata failure/,
    );
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM sqlite_master
      WHERE type = 'table' AND name = 'users'
    `).get().count, 0);
    assert.equal(
      database.prepare('PRAGMA table_info(incident_history)')
        .all().some((column) => column.name === 'actor_user_id'),
      false,
    );
    assert.equal(
      database.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version,
      10,
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);

    database.exec('DROP TRIGGER fail_migration_11_metadata');
    assert.deepEqual(
      migrateDatabase(database, { targetVersion: 11 }),
      { applied: true, version: 11 },
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('migration 012 rolls back atomically and can be retried', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database, { targetVersion: 11 });
    database.exec(`
      CREATE TRIGGER fail_migration_12_metadata
      BEFORE INSERT ON schema_migrations
      WHEN NEW.version = 12
      BEGIN
        SELECT RAISE(ABORT, 'forced migration metadata failure');
      END
    `);

    assert.throws(() => migrateDatabase(database), /forced migration metadata failure/);
    assert.equal(
      database.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version,
      11,
    );
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM sqlite_master
      WHERE type = 'trigger' AND name = 'incident_history_actor_membership_insert'
    `).get().count, 0);
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM permissions WHERE permission_code = 'audit.read'
    `).get().count, 0);
    assert.ok(database.prepare(`
      SELECT 1 FROM role_permissions
      WHERE role_code = 'auditor' AND permission_code = 'audit.manage'
    `).get());

    database.exec('DROP TRIGGER fail_migration_12_metadata');
    assert.deepEqual(
      migrateDatabase(database, { targetVersion: 12 }),
      { applied: true, version: 12 },
    );
    assert.ok(database.prepare(`
      SELECT 1 FROM permissions WHERE permission_code = 'audit.read'
    `).get());
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});
