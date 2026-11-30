const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { parseEnvironment } = require('../src/config/env');
const { secretManagerReferenceSchema } = require('../src/config/oidc');
const { openDatabase } = require('../src/db/connection');
const { migrateDatabase } = require('../src/db/migrate');

const ISSUER = 'https://login.microsoftonline.com/tenant-id/v2.0';

function createVersion12Database() {
  const database = openDatabase(':memory:');
  migrateDatabase(database, { targetVersion: 12 });
  return database;
}

function createVersion13Database() {
  const database = openDatabase(':memory:');
  migrateDatabase(database, { targetVersion: 13 });
  return database;
}

function getOrganizationId(database, organizationCode = 'DEMO') {
  return database.prepare(`
    SELECT id FROM organizations WHERE code = ?
  `).get(organizationCode).id;
}

function insertOrganization(database, organizationCode) {
  const industryId = database.prepare(`
    SELECT id FROM industries WHERE code = 'MANUFACTURING'
  `).get().id;
  const result = database.prepare(`
    INSERT INTO organizations (code, name, default_industry_id)
    VALUES (?, ?, ?)
  `).run(organizationCode, `Test ${organizationCode}`, industryId);
  return Number(result.lastInsertRowid);
}

function insertProvider(database, overrides = {}) {
  const provider = {
    organizationId: getOrganizationId(database),
    providerCode: 'enterprise-idp',
    providerType: 'entra',
    issuer: ISSUER,
    clientId: 'test-client-id',
    clientSecretRef: 'secret://tests/oidc/client-secret',
    isEnabled: 1,
    ...overrides,
  };
  const result = database.prepare(`
    INSERT INTO oidc_provider_configs (
      organization_id, provider_code, provider_type, issuer, client_id,
      client_secret_ref, is_enabled
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    provider.organizationId,
    provider.providerCode,
    provider.providerType,
    provider.issuer,
    provider.clientId,
    provider.clientSecretRef,
    provider.isEnabled,
  );
  return Number(result.lastInsertRowid);
}

function insertFlow(database, providerConfigId, overrides = {}) {
  const flow = {
    organizationId: getOrganizationId(database),
    providerIssuer: ISSUER,
    stateHash: 'a'.repeat(64),
    nonceHash: 'b'.repeat(64),
    ciphertext: Buffer.from('ciphertext-test-fixture'),
    encryptionKeyVersion: 'test-key-v1',
    expiresAt: '2030-01-01T00:00:00.000Z',
    providerConfigId,
    browserBindingHash: 'c'.repeat(64),
    ...overrides,
  };
  return database.prepare(`
    INSERT INTO oidc_auth_flows (
      provider_issuer, state_hash, nonce_hash, pkce_verifier_ciphertext,
      encryption_key_version, expires_at, provider_config_id, browser_binding_hash,
      organization_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    flow.providerIssuer,
    flow.stateHash,
    flow.nonceHash,
    flow.ciphertext,
    flow.encryptionKeyVersion,
    flow.expiresAt,
    flow.providerConfigId,
    flow.browserBindingHash,
    flow.organizationId,
  );
}

function providerConfig(overrides = {}) {
  return {
    organizationCode: 'DEMO',
    providerCode: 'enterprise-idp',
    providerType: 'entra',
    issuer: ISSUER,
    clientId: 'test-client-id',
    clientSecretRef: 'secret://tests/oidc/client-secret',
    ...overrides,
  };
}

function parseConfiguredEnvironment(overrides = {}) {
  return parseEnvironment({
    NODE_ENV: 'test',
    OIDC_PUBLIC_BASE_URL: 'https://voiceshield.example.test',
    OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([providerConfig()]),
    OIDC_PKCE_ENCRYPTION_KEY_REF: 'secret://tests/oidc/pkce-key',
    ...overrides,
  });
}

test('a fresh in-memory database applies migration 014 transactionally and only once', () => {
  const database = openDatabase(':memory:');
  try {
    assert.deepEqual(migrateDatabase(database), { applied: true, version: 14 });
    assert.deepEqual(migrateDatabase(database), { applied: false, version: 14 });
    assert.equal(
      database.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count,
      14,
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('a version 012 database upgrades without changing existing rows or requiring new fields', () => {
  const database = createVersion12Database();
  try {
    const userId = Number(database.prepare(`
      INSERT INTO users (display_name, status)
      VALUES ('Legacy Session User', 'active')
    `).run().lastInsertRowid);
    const flowId = Number(database.prepare(`
      INSERT INTO oidc_auth_flows (
        provider_issuer, state_hash, nonce_hash, pkce_verifier_ciphertext,
        encryption_key_version, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      ISSUER,
      'd'.repeat(64),
      'e'.repeat(64),
      Buffer.from('legacy-ciphertext'),
      'test-key-v1',
      '2030-01-01T00:00:00.000Z',
    ).lastInsertRowid);
    const sessionId = Number(database.prepare(`
      INSERT INTO auth_sessions (
        user_id, token_hash, idle_expires_at, absolute_expires_at
      ) VALUES (?, ?, ?, ?)
    `).run(
      userId,
      'f'.repeat(64),
      '2030-01-01T00:00:00.000Z',
      '2030-01-02T00:00:00.000Z',
    ).lastInsertRowid);

    assert.deepEqual(migrateDatabase(database), { applied: true, version: 14 });
    assert.deepEqual({ ...database.prepare(`
      SELECT id, state_hash, provider_issuer FROM oidc_auth_flows WHERE id = ?
    `).get(flowId) }, {
      id: flowId,
      state_hash: 'd'.repeat(64),
      provider_issuer: ISSUER,
    });
    assert.equal(database.prepare(`
      SELECT provider_config_id, browser_binding_hash
      FROM oidc_auth_flows WHERE id = ?
    `).get(flowId).provider_config_id, null);
    assert.equal(database.prepare(`
      SELECT csrf_token_hash FROM auth_sessions WHERE id = ?
    `).get(sessionId).csrf_token_hash, null);
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count
      FROM oidc_auth_flows_callback_eligible WHERE id = ?
    `).get(flowId).count, 0);
    assert.throws(() => database.prepare(`
      UPDATE oidc_auth_flows SET consumed_at = '2030-01-01T00:00:00.000Z'
      WHERE id = ?
    `).run(flowId), /OIDC flow is not eligible for consumption/);
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('migration 013 rolls back all schema changes and can be retried', () => {
  const database = createVersion12Database();
  try {
    database.exec(`
      CREATE TRIGGER fail_migration_13_metadata
      BEFORE INSERT ON schema_migrations
      WHEN NEW.version = 13
      BEGIN
        SELECT RAISE(ABORT, 'forced migration metadata failure');
      END
    `);

    assert.throws(
      () => migrateDatabase(database, { targetVersion: 13 }),
      /forced migration metadata failure/,
    );
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM sqlite_master
      WHERE type = 'table' AND name = 'oidc_provider_configs'
    `).get().count, 0);
    assert.equal(
      database.prepare('PRAGMA table_info(oidc_auth_flows)')
        .all().some((column) => column.name === 'provider_config_id'),
      false,
    );
    assert.equal(
      database.prepare('PRAGMA table_info(auth_sessions)')
        .all().some((column) => column.name === 'csrf_token_hash'),
      false,
    );
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM sqlite_master
      WHERE name IN (
        'oidc_auth_flows_require_bound_provider_insert',
        'oidc_auth_flows_binding_immutable',
        'oidc_provider_configs_issuer_immutable_with_flows',
        'idx_auth_sessions_csrf_token_hash'
      )
    `).get().count, 0);
    assert.equal(
      database.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version,
      12,
    );

    database.exec('DROP TRIGGER fail_migration_13_metadata');
    assert.deepEqual(
      migrateDatabase(database, { targetVersion: 13 }),
      { applied: true, version: 13 },
    );
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('migration 014 rolls back tenant binding and reference checks and can be retried', () => {
  const database = createVersion13Database();
  try {
    database.exec(`
      CREATE TRIGGER fail_migration_14_metadata
      BEFORE INSERT ON schema_migrations
      WHEN NEW.version = 14
      BEGIN
        SELECT RAISE(ABORT, 'forced migration metadata failure');
      END
    `);

    assert.throws(() => migrateDatabase(database), /forced migration metadata failure/);
    assert.equal(
      database.prepare('PRAGMA table_info(oidc_auth_flows)')
        .all().some((column) => column.name === 'organization_id'),
      false,
    );
    assert.equal(
      database.prepare('PRAGMA table_xinfo(oidc_provider_configs)')
        .all().some((column) => column.name === 'client_secret_ref_grammar_valid'),
      false,
    );
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM sqlite_master
      WHERE type = 'view' AND name = 'oidc_auth_flows_callback_eligible'
    `).get().count, 0);
    assert.equal(
      database.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version,
      13,
    );

    database.exec('DROP TRIGGER fail_migration_14_metadata');
    assert.deepEqual(migrateDatabase(database), { applied: true, version: 14 });
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    database.close();
  }
});

test('migration 014 preserves valid prior references and rejects incompatible stored values', () => {
  const compatible = createVersion13Database();
  try {
    const clientReference = 'secret://tests/oidc/client-secret';
    const keyReference = 'secret://tests/oidc/pkce-key';
    const providerId = insertProvider(compatible, {
      clientSecretRef: clientReference,
    });
    insertProvider(compatible, {
      providerCode: 'key-reference-compatibility',
      issuer: 'https://key-ref.example.test',
      clientSecretRef: keyReference,
    });

    assert.deepEqual(migrateDatabase(compatible), { applied: true, version: 14 });
    assert.equal(compatible.prepare(`
      SELECT client_secret_ref_grammar_valid
      FROM oidc_provider_configs WHERE id = ?
    `).get(providerId).client_secret_ref_grammar_valid, 1);
    assert.deepEqual(compatible.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    compatible.close();
  }

  const incompatible = createVersion13Database();
  try {
    insertProvider(incompatible, {
      clientSecretRef: 'secret://unsafe:reference',
    });
    assert.throws(() => migrateDatabase(incompatible), /CHECK constraint failed/);
    assert.equal(
      incompatible.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version,
      13,
    );
    assert.equal(
      incompatible.prepare('PRAGMA table_info(oidc_auth_flows)')
        .all().some((column) => column.name === 'organization_id'),
      false,
    );
  } finally {
    incompatible.close();
  }
});

test('provider configuration enforces organization, unique identity, and reference-only secrets', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const providerId = insertProvider(database);
    assert.ok(providerId > 0);
    assert.throws(
      () => insertProvider(database, { providerCode: 'enterprise-idp' }),
      /UNIQUE constraint failed/,
    );
    assert.throws(
      () => insertProvider(database, {
        providerCode: 'second-code',
        issuer: ISSUER,
      }),
      /UNIQUE constraint failed/,
    );
    assert.throws(
      () => insertProvider(database, {
        organizationId: 99999,
        providerCode: 'invalid-organization',
      }),
      /FOREIGN KEY constraint failed/,
    );
    assert.throws(
      () => insertProvider(database, {
        providerCode: 'raw-secret-ref',
        clientSecretRef: 'not-a-secret-reference',
      }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insertProvider(database, {
        providerCode: 'unsupported-provider',
        providerType: 'custom-unknown',
      }),
      /CHECK constraint failed/,
    );
    const columns = database.prepare('PRAGMA table_info(oidc_provider_configs)')
      .all().map(({ name }) => name);
    assert.deepEqual(columns, [
      'id',
      'organization_id',
      'provider_code',
      'provider_type',
      'issuer',
      'client_id',
      'client_secret_ref',
      'is_enabled',
      'created_at',
      'updated_at',
    ]);
  } finally {
    database.close();
  }
});

test('secret references follow the same strict grammar in Zod and SQLite', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const validReferences = [
      'secret://tests/oidc/client-secret',
      'secret://tests/oidc/pkce-key',
      'secret://single-segment',
      'secret://team.env/client_key-1',
    ];
    validReferences.forEach((reference, index) => {
      assert.equal(secretManagerReferenceSchema.safeParse(reference).success, true);
      insertProvider(database, {
        providerCode: `valid-reference-${index}`,
        issuer: `https://valid-${index}.example.test`,
        clientSecretRef: reference,
      });
    });

    const invalidReferences = [
      'https://user:pass@host.example.test/path',
      'vault://team/secret',
      'secret://user:pass@host',
      'secret://https://host/path',
      'secret://team/secret?version=1',
      'secret://team/secret#fragment',
      'secret://team//secret',
      'secret://team/',
      'secret:///secret',
      'secret://team/../secret',
      'secret://team/secret\\key',
      'secret://team/secret value',
      'secret://',
      ' secret://team/secret ',
    ];
    invalidReferences.forEach((reference, index) => {
      assert.equal(secretManagerReferenceSchema.safeParse(reference).success, false);
      assert.throws(
        () => insertProvider(database, {
          providerCode: `invalid-reference-${index}`,
          issuer: `https://invalid-${index}.example.test`,
          clientSecretRef: reference,
        }),
        /CHECK constraint failed/,
      );
    });
  } finally {
    database.close();
  }
});

test('new OIDC flows require an enabled matching provider and immutable browser binding', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const providerId = insertProvider(database);
    assert.throws(
      () => insertFlow(database, null),
      /matching enabled organization provider and browser binding/,
    );
    assert.throws(
      () => insertFlow(database, providerId, {
        providerIssuer: 'https://different-issuer.example.test',
        stateHash: '1'.repeat(64),
      }),
      /matching enabled organization provider and browser binding/,
    );
    assert.throws(
      () => insertFlow(database, providerId, {
        browserBindingHash: null,
        stateHash: '2'.repeat(64),
      }),
      /matching enabled organization provider and browser binding/,
    );
    assert.throws(
      () => insertFlow(database, providerId, {
        organizationId: null,
        stateHash: '4'.repeat(64),
      }),
      /matching enabled organization provider and browser binding/,
    );
    assert.throws(
      () => insertFlow(database, providerId, {
        browserBindingHash: 'not-a-hash',
        stateHash: '3'.repeat(64),
      }),
      /CHECK constraint failed/,
    );

    const flowId = Number(insertFlow(database, providerId).lastInsertRowid);
    assert.throws(() => database.prepare(`
      UPDATE oidc_auth_flows SET browser_binding_hash = ? WHERE id = ?
    `).run('2'.repeat(64), flowId), /provider and browser binding are immutable/);
    assert.throws(() => database.prepare(`
      UPDATE oidc_auth_flows SET provider_config_id = NULL WHERE id = ?
    `).run(flowId), /provider and browser binding are immutable|organization and provider must match/);
    assert.throws(() => database.prepare(`
      UPDATE oidc_provider_configs SET issuer = ?
      WHERE id = ?
    `).run('https://new-issuer.example.test', providerId),
    /provider issuer cannot change while OIDC flows reference it/);

    const disabledProviderId = insertProvider(database, {
      providerCode: 'disabled-idp',
      issuer: 'https://disabled.example.test',
      isEnabled: 0,
    });
    assert.throws(
      () => insertFlow(database, disabledProviderId, {
        providerIssuer: 'https://disabled.example.test',
        stateHash: '4'.repeat(64),
      }),
      /matching enabled organization provider and browser binding/,
    );

    database.exec('DROP TRIGGER oidc_auth_flows_require_bound_provider_insert');
    database.exec('DROP TRIGGER oidc_auth_flows_require_tenant_provider_insert');
    assert.throws(
      () => insertFlow(database, 99999, { stateHash: '5'.repeat(64) }),
      /FOREIGN KEY constraint failed/,
    );
  } finally {
    database.close();
  }
});

test('tenant binding isolates same-issuer providers and rejects cross-organization flows', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const organizationA = getOrganizationId(database);
    const organizationB = insertOrganization(database, 'ORG-B');
    const providerA = insertProvider(database, { organizationId: organizationA });
    const providerB = insertProvider(database, {
      organizationId: organizationB,
      providerCode: 'enterprise-idp',
      issuer: ISSUER,
      clientId: 'org-b-client-id',
    });

    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM oidc_provider_configs
      WHERE issuer = ?
    `).get(ISSUER).count, 2);

    assert.throws(
      () => insertFlow(database, providerB, {
        organizationId: organizationA,
        stateHash: '6'.repeat(64),
      }),
      /matching enabled organization provider/,
    );

    const flowA = Number(insertFlow(database, providerA, {
      organizationId: organizationA,
      stateHash: '7'.repeat(64),
    }).lastInsertRowid);
    const flowB = Number(insertFlow(database, providerB, {
      organizationId: organizationB,
      stateHash: '8'.repeat(64),
    }).lastInsertRowid);
    assert.deepEqual(database.prepare(`
      SELECT id, organization_id FROM oidc_auth_flows_callback_eligible
      ORDER BY id
    `).all().map(({ id, organization_id }) => ({ id, organization_id })), [
      { id: flowA, organization_id: organizationA },
      { id: flowB, organization_id: organizationB },
    ]);

    assert.throws(() => database.prepare(`
      UPDATE oidc_auth_flows SET organization_id = ? WHERE id = ?
    `).run(organizationB, flowA),
    /organization binding is immutable|organization and provider must match/);
    assert.throws(() => database.prepare(`
      UPDATE oidc_provider_configs SET organization_id = ?
      WHERE id = ?
    `).run(organizationB, providerA),
    /provider organization cannot change while OIDC flows reference it/);

    database.prepare(`
      UPDATE oidc_provider_configs SET is_enabled = 0 WHERE id = ?
    `).run(providerA);
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM oidc_auth_flows_callback_eligible WHERE id = ?
    `).get(flowA).count, 0);
    assert.throws(() => database.prepare(`
      UPDATE oidc_auth_flows SET consumed_at = '2030-01-01T00:00:00.000Z'
      WHERE id = ?
    `).run(flowA), /OIDC flow is not eligible for consumption/);

    const consumeFlowB = database.prepare(`
      UPDATE oidc_auth_flows
      SET consumed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ? AND state_hash = ?
        AND consumed_at IS NULL
        AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    `).run(flowB, '8'.repeat(64));
    assert.equal(consumeFlowB.changes, 1);
    assert.equal(database.prepare(`
      SELECT COUNT(*) AS count FROM oidc_auth_flows_callback_eligible WHERE id = ?
    `).get(flowB).count, 0);
  } finally {
    database.close();
  }
});

test('state, nonce, and PKCE ciphertext are immutable before OIDC flow consumption', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const providerId = insertProvider(database);
    const flowId = Number(insertFlow(database, providerId).lastInsertRowid);

    assert.throws(() => database.prepare(`
      UPDATE oidc_auth_flows SET state_hash = ? WHERE id = ?
    `).run('9'.repeat(64), flowId), /transaction data is immutable/);
    assert.throws(() => database.prepare(`
      UPDATE oidc_auth_flows SET nonce_hash = ? WHERE id = ?
    `).run('a'.repeat(64), flowId), /transaction data is immutable/);
    assert.throws(() => database.prepare(`
      UPDATE oidc_auth_flows SET pkce_verifier_ciphertext = ? WHERE id = ?
    `).run(Buffer.from('different-ciphertext'), flowId),
    /transaction data is immutable/);
    assert.equal(database.prepare(`
      SELECT consumed_at FROM oidc_auth_flows WHERE id = ?
    `).get(flowId).consumed_at, null);
  } finally {
    database.close();
  }
});

test('session CSRF hashes are nullable for legacy rows, validated, and unique when present', () => {
  const database = openDatabase(':memory:');
  try {
    migrateDatabase(database);
    const userId = Number(database.prepare(`
      INSERT INTO users (display_name, status)
      VALUES ('CSRF Test User', 'active')
    `).run().lastInsertRowid);
    const insert = database.prepare(`
      INSERT INTO auth_sessions (
        user_id, token_hash, idle_expires_at, absolute_expires_at, csrf_token_hash
      ) VALUES (?, ?, '2030-01-01T00:00:00.000Z', '2030-01-02T00:00:00.000Z', ?)
    `);
    insert.run(userId, '4'.repeat(64), null);
    insert.run(userId, '9'.repeat(64), null);
    const csrfHash = '5'.repeat(64);
    insert.run(userId, '6'.repeat(64), csrfHash);
    assert.throws(
      () => insert.run(userId, '7'.repeat(64), csrfHash),
      /UNIQUE constraint failed/,
    );
    assert.throws(
      () => insert.run(userId, '8'.repeat(64), 'not-a-hash'),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insert.run(userId, 'a'.repeat(64), 'A'.repeat(64)),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insert.run(userId, 'b'.repeat(64), 'c'.repeat(63)),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insert.run(userId, 'c'.repeat(64), `${'d'.repeat(63)}g`),
      /CHECK constraint failed/,
    );
    assert.equal(
      database.prepare('SELECT csrf_token_hash FROM auth_sessions WHERE token_hash = ?')
        .get('4'.repeat(64)).csrf_token_hash,
      null,
    );
  } finally {
    database.close();
  }
});

test('OIDC configuration defaults off and validates provider, URL, and key references', () => {
  const defaults = parseEnvironment({ NODE_ENV: 'test' });
  assert.equal(defaults.oidc.publicBaseUrl, undefined);
  assert.deepEqual(defaults.oidc.allowedProviders, []);
  assert.equal(defaults.oidc.pkceEncryptionKeyRef, undefined);

  const configured = parseConfiguredEnvironment();
  assert.equal(configured.oidc.allowedProviders[0].providerType, 'entra');
  assert.equal(configured.oidc.allowedProviders[0].enabled, true);
  assert.equal(configured.oidc.pkceEncryptionKeyRef, 'secret://tests/oidc/pkce-key');

  const sharedIssuerProviders = [
    providerConfig(),
    providerConfig({
      organizationCode: 'ORG-B',
      providerCode: 'second-org-idp',
    }),
  ];
  assert.equal(parseEnvironment({
    NODE_ENV: 'test',
    OIDC_PUBLIC_BASE_URL: 'https://voiceshield.example.test',
    OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify(sharedIssuerProviders),
    OIDC_PKCE_ENCRYPTION_KEY_REF: 'secret://tests/oidc/pkce-key',
  }).oidc.allowedProviders.length, 2);

  const keycloak = providerConfig({
    providerCode: 'local-keycloak',
    providerType: 'keycloak',
    issuer: 'http://keycloak:8080/realms/voiceshield',
  });
  assert.equal(parseEnvironment({
    NODE_ENV: 'development',
    OIDC_PUBLIC_BASE_URL: 'http://localhost:3000',
    OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([keycloak]),
    OIDC_PKCE_ENCRYPTION_KEY_REF: 'secret://tests/oidc/pkce-key',
  }).oidc.allowedProviders[0].providerType, 'keycloak');

  assert.throws(
    () => parseEnvironment({
      NODE_ENV: 'test',
      OIDC_ALLOWED_PROVIDERS_JSON: '{',
    }),
    /OIDC_ALLOWED_PROVIDERS_JSON must contain valid JSON/,
  );
  assert.throws(
    () => parseEnvironment({
      NODE_ENV: 'production',
      OIDC_PUBLIC_BASE_URL: 'http://voiceshield.example.test',
    }),
    /must use HTTPS in production/,
  );
  assert.throws(
    () => parseEnvironment({
      NODE_ENV: 'test',
      OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([providerConfig()]),
    }),
    /OIDC_PUBLIC_BASE_URL is required/,
  );
  assert.throws(
    () => parseEnvironment({
      NODE_ENV: 'test',
      OIDC_PUBLIC_BASE_URL: 'https://voiceshield.example.test',
      OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([providerConfig()]),
    }),
    /OIDC_PKCE_ENCRYPTION_KEY_REF is required/,
  );
  assert.throws(
    () => parseConfiguredEnvironment({
      NODE_ENV: 'production',
      OIDC_PUBLIC_BASE_URL: 'https://voiceshield.example.test',
      OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([
        providerConfig({ issuer: 'http://idp.example.test/tenant' }),
      ]),
    }),
    /issuer must use HTTPS in production/,
  );
  assert.throws(
    () => parseConfiguredEnvironment({
      OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([
        providerConfig({ clientSecretRef: 'not-a-secret-reference' }),
      ]),
    }),
    /must be a secret:\/\/ reference/,
  );
  assert.throws(
    () => parseEnvironment({
      NODE_ENV: 'test',
      OIDC_PKCE_ENCRYPTION_KEY_REF: 'not-a-secret-reference',
    }),
    /must be a secret:\/\/ reference/,
  );
  assert.throws(
    () => parseConfiguredEnvironment({
      OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([
        providerConfig({ unexpectedField: 'placeholder' }),
      ]),
    }),
    /Unrecognized key/,
  );
  assert.throws(
    () => parseConfiguredEnvironment({
      OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([
        providerConfig(),
        providerConfig({ providerCode: 'second-name' }),
      ]),
    }),
    /OIDC issuers must be unique within an organization/,
  );
});

test('OIDC URLs reject credentials, query, fragment, malformed and alternate-scheme values', () => {
  const invalidPublicBaseUrls = [
    'https://user:pass@voiceshield.example.test',
    'https://voiceshield.example.test/?query=1',
    'https://voiceshield.example.test/#fragment',
    'https://',
    'ftp://voiceshield.example.test',
  ];
  invalidPublicBaseUrls.forEach((url) => {
    assert.throws(
      () => parseConfiguredEnvironment({ OIDC_PUBLIC_BASE_URL: url }),
      /valid absolute URL|HTTP\(S\) URL/,
    );
  });

  const invalidIssuers = [
    'https://user:pass@idp.example.test/tenant',
    'https://idp.example.test/tenant?query=1',
    'https://idp.example.test/tenant#fragment',
    'not a URL',
    'ftp://idp.example.test/tenant',
  ];
  invalidIssuers.forEach((issuer) => {
    assert.throws(
      () => parseConfiguredEnvironment({
        OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([
          providerConfig({ issuer }),
        ]),
      }),
    );
  });

  assert.equal(parseEnvironment({
    NODE_ENV: 'development',
    OIDC_PUBLIC_BASE_URL: 'http://localhost:3000',
    OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([providerConfig()]),
    OIDC_PKCE_ENCRYPTION_KEY_REF: 'secret://tests/oidc/pkce-key',
  }).oidc.publicBaseUrl, 'http://localhost:3000');
  assert.throws(
    () => parseEnvironment({
      NODE_ENV: 'development',
      OIDC_PUBLIC_BASE_URL: 'http://devbox.example.test:3000',
      OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([providerConfig()]),
      OIDC_PKCE_ENCRYPTION_KEY_REF: 'secret://tests/oidc/pkce-key',
    }),
    /local development address/,
  );
});

test('invalid partial OIDC process configuration fails during isolated startup', () => {
  const child = spawnSync(
    process.execPath,
    ['-e', "require('./src/config/env')"],
    {
      cwd: path.resolve(__dirname, '..'),
      encoding: 'utf8',
      env: {
        SystemRoot: 'C:\\Windows',
        WINDIR: 'C:\\Windows',
        NODE_ENV: 'production',
        DATABASE_PATH: ':memory:',
        OIDC_PUBLIC_BASE_URL: 'https://synthetic.example.test',
        OIDC_ALLOWED_PROVIDERS_JSON: JSON.stringify([{
          organizationCode: 'TEST',
          providerCode: 'synthetic-idp',
          providerType: 'oidc',
          issuer: 'https://idp.synthetic.example.test',
          clientId: 'synthetic-client-id',
          clientSecretRef: 'secret://synthetic/oidc/client',
        }]),
      },
    },
  );

  assert.equal(child.error, undefined);
  assert.notEqual(child.status, 0);
  assert.match(child.stderr, /OIDC_PKCE_ENCRYPTION_KEY_REF is required/);
  assert.equal(child.stderr.includes('synthetic-client-id'), false);
  assert.equal(child.stderr.includes('secret://synthetic/oidc/client'), false);
});
