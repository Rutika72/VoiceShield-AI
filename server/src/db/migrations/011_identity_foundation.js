const ROLES = [
  ['organization_owner', 'Organization-wide owner and administration', 'organization'],
  ['ehs_administrator', 'Organization-wide EHS administration', 'organization'],
  ['site_manager', 'Worksite operational management', 'worksite'],
  ['investigator', 'Assigned incident investigation', 'worksite'],
  ['capa_owner', 'Assigned corrective-action ownership', 'worksite'],
  ['auditor', 'Scoped read access and audit management', 'worksite'],
  ['trainer', 'Worksite training management', 'worksite'],
  ['worker', 'Worksite incident reporting', 'worksite'],
];

const PERMISSIONS = [
  ['incident.read', 'Read incidents within the assigned scope'],
  ['incident.create', 'Create incident reports'],
  ['incident.investigate', 'Investigate incidents within the assigned scope'],
  ['incident.status.update', 'Update permitted incident workflow status'],
  ['risk.approve', 'Approve or modify a human-verified risk assessment'],
  ['capa.read', 'Read corrective actions within the assigned scope'],
  ['capa.manage', 'Create and assign corrective actions within the assigned scope'],
  ['capa.update_assigned', 'Update corrective actions assigned to the current user'],
  ['audit.manage', 'Create and manage audit records within the assigned scope'],
  ['training.manage', 'Manage training records within the assigned scope'],
  ['membership.manage', 'Manage organization membership invitations and status'],
  ['role.assign', 'Grant and revoke scoped system roles'],
  ['analytics.read', 'Read analytics within the assigned scope'],
];

const ROLE_PERMISSIONS = {
  organization_owner: PERMISSIONS.map(([code]) => code),
  ehs_administrator: [
    'incident.read',
    'incident.create',
    'incident.investigate',
    'incident.status.update',
    'risk.approve',
    'capa.read',
    'capa.manage',
    'capa.update_assigned',
    'audit.manage',
    'training.manage',
    'membership.manage',
    'analytics.read',
  ],
  site_manager: [
    'incident.read',
    'incident.create',
    'incident.investigate',
    'incident.status.update',
    'risk.approve',
    'capa.read',
    'capa.manage',
    'analytics.read',
  ],
  investigator: [
    'incident.read',
    'incident.investigate',
    'incident.status.update',
    'capa.read',
  ],
  capa_owner: [
    'incident.read',
    'capa.read',
    'capa.update_assigned',
  ],
  auditor: [
    'incident.read',
    'capa.read',
    'audit.manage',
    'analytics.read',
  ],
  trainer: ['training.manage'],
  worker: ['incident.create'],
};

function seedAuthorizationCatalog(database) {
  const insertRole = database.prepare(`
    INSERT INTO roles (role_code, description, scope_type)
    VALUES (?, ?, ?)
    ON CONFLICT(role_code) DO NOTHING
  `);
  for (const role of ROLES) insertRole.run(...role);

  const insertPermission = database.prepare(`
    INSERT INTO permissions (permission_code, description)
    VALUES (?, ?)
    ON CONFLICT(permission_code) DO NOTHING
  `);
  for (const permission of PERMISSIONS) insertPermission.run(...permission);

  const insertRolePermission = database.prepare(`
    INSERT INTO role_permissions (role_code, permission_code)
    VALUES (?, ?)
    ON CONFLICT(role_code, permission_code) DO NOTHING
  `);
  for (const [roleCode, permissionCodes] of Object.entries(ROLE_PERMISSIONS)) {
    for (const permissionCode of permissionCodes) {
      insertRolePermission.run(roleCode, permissionCode);
    }
  }
}

function applyMigration11(database) {
  database.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
      normalized_email TEXT,
      status TEXT NOT NULL DEFAULT 'invited'
        CHECK (status IN ('invited', 'active', 'suspended', 'disabled')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      invited_at TEXT,
      activated_at TEXT,
      disabled_at TEXT,
      CHECK (
        normalized_email IS NULL
        OR (
          length(trim(normalized_email)) BETWEEN 3 AND 320
          AND normalized_email = lower(trim(normalized_email))
        )
      ),
      CHECK (status != 'disabled' OR disabled_at IS NOT NULL)
    ) STRICT;

    CREATE UNIQUE INDEX idx_users_normalized_email
      ON users(normalized_email)
      WHERE normalized_email IS NOT NULL;

    CREATE TABLE external_identities (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      issuer TEXT NOT NULL CHECK (length(trim(issuer)) > 0),
      subject TEXT NOT NULL CHECK (length(trim(subject)) > 0),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (issuer, subject),
      FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;

    CREATE INDEX idx_external_identities_user_id
      ON external_identities(user_id);

    CREATE TABLE organization_memberships (
      user_id INTEGER NOT NULL,
      organization_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'invited'
        CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
      invited_by_user_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      accepted_at TEXT,
      revoked_at TEXT,
      PRIMARY KEY (user_id, organization_id),
      CHECK (
        (status = 'revoked' AND revoked_at IS NOT NULL)
        OR (status != 'revoked' AND revoked_at IS NULL)
      ),
      FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (invited_by_user_id)
        REFERENCES users(id)
        ON UPDATE CASCADE
        ON DELETE SET NULL
    ) STRICT;

    CREATE INDEX idx_organization_memberships_org_status
      ON organization_memberships(organization_id, status, user_id);

    CREATE TABLE worksite_memberships (
      user_id INTEGER NOT NULL,
      organization_id INTEGER NOT NULL,
      worksite_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'invited'
        CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
      invited_by_user_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      accepted_at TEXT,
      revoked_at TEXT,
      PRIMARY KEY (user_id, organization_id, worksite_id),
      CHECK (
        (status = 'revoked' AND revoked_at IS NOT NULL)
        OR (status != 'revoked' AND revoked_at IS NULL)
      ),
      FOREIGN KEY (user_id, organization_id)
        REFERENCES organization_memberships(user_id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (worksite_id, organization_id)
        REFERENCES worksites(id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (invited_by_user_id)
        REFERENCES users(id)
        ON UPDATE CASCADE
        ON DELETE SET NULL
    ) STRICT;

    CREATE INDEX idx_worksite_memberships_org_site_status
      ON worksite_memberships(organization_id, worksite_id, status, user_id);
    CREATE INDEX idx_worksite_memberships_user_status
      ON worksite_memberships(user_id, status, organization_id, worksite_id);

    CREATE TABLE roles (
      role_code TEXT PRIMARY KEY,
      description TEXT NOT NULL CHECK (length(trim(description)) > 0),
      scope_type TEXT NOT NULL
        CHECK (scope_type IN ('organization', 'worksite')),
      UNIQUE (role_code, scope_type)
    ) STRICT;

    CREATE TABLE permissions (
      permission_code TEXT PRIMARY KEY,
      description TEXT NOT NULL CHECK (length(trim(description)) > 0)
    ) STRICT;

    CREATE TABLE role_permissions (
      role_code TEXT NOT NULL,
      permission_code TEXT NOT NULL,
      PRIMARY KEY (role_code, permission_code),
      FOREIGN KEY (role_code)
        REFERENCES roles(role_code)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (permission_code)
        REFERENCES permissions(permission_code)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;

    CREATE INDEX idx_role_permissions_permission
      ON role_permissions(permission_code, role_code);

    CREATE TABLE role_assignments (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      organization_id INTEGER NOT NULL,
      worksite_id INTEGER,
      role_code TEXT NOT NULL,
      scope_type TEXT NOT NULL
        CHECK (scope_type IN ('organization', 'worksite')),
      granted_by_user_id INTEGER,
      grantor_type TEXT NOT NULL DEFAULT 'user'
        CHECK (grantor_type IN ('user', 'bootstrap', 'system')),
      granted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      revoked_by_user_id INTEGER,
      revoked_at TEXT,
      CHECK (
        (scope_type = 'organization' AND worksite_id IS NULL)
        OR (scope_type = 'worksite' AND worksite_id IS NOT NULL)
      ),
      CHECK (
        (grantor_type = 'user' AND granted_by_user_id IS NOT NULL)
        OR (grantor_type IN ('bootstrap', 'system') AND granted_by_user_id IS NULL)
      ),
      CHECK (revoked_by_user_id IS NULL OR revoked_at IS NOT NULL),
      FOREIGN KEY (user_id, organization_id)
        REFERENCES organization_memberships(user_id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (user_id, organization_id, worksite_id)
        REFERENCES worksite_memberships(user_id, organization_id, worksite_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (role_code, scope_type)
        REFERENCES roles(role_code, scope_type)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (granted_by_user_id, organization_id)
        REFERENCES organization_memberships(user_id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (revoked_by_user_id, organization_id)
        REFERENCES organization_memberships(user_id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;

    CREATE UNIQUE INDEX idx_role_assignments_active_org
      ON role_assignments(user_id, organization_id, role_code)
      WHERE worksite_id IS NULL AND revoked_at IS NULL;
    CREATE UNIQUE INDEX idx_role_assignments_active_worksite
      ON role_assignments(user_id, organization_id, worksite_id, role_code)
      WHERE worksite_id IS NOT NULL AND revoked_at IS NULL;
    CREATE INDEX idx_role_assignments_active_user
      ON role_assignments(user_id, organization_id, worksite_id)
      WHERE revoked_at IS NULL;
    CREATE INDEX idx_role_assignments_active_scope
      ON role_assignments(organization_id, worksite_id, role_code)
      WHERE revoked_at IS NULL;

    CREATE TABLE auth_sessions (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE
        CHECK (
          length(token_hash) = 64
          AND token_hash NOT GLOB '*[^0-9a-f]*'
        ),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      idle_expires_at TEXT NOT NULL,
      absolute_expires_at TEXT NOT NULL,
      revoked_at TEXT,
      FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      CHECK (last_seen_at >= created_at),
      CHECK (idle_expires_at > created_at),
      CHECK (absolute_expires_at >= idle_expires_at)
    ) STRICT;

    CREATE INDEX idx_auth_sessions_active_token
      ON auth_sessions(token_hash, idle_expires_at, absolute_expires_at)
      WHERE revoked_at IS NULL;
    CREATE INDEX idx_auth_sessions_user_active
      ON auth_sessions(user_id, absolute_expires_at)
      WHERE revoked_at IS NULL;

    CREATE TABLE oidc_auth_flows (
      id INTEGER PRIMARY KEY,
      provider_issuer TEXT NOT NULL CHECK (length(trim(provider_issuer)) > 0),
      state_hash TEXT NOT NULL UNIQUE
        CHECK (length(state_hash) = 64 AND state_hash NOT GLOB '*[^0-9a-f]*'),
      nonce_hash TEXT NOT NULL
        CHECK (length(nonce_hash) = 64 AND nonce_hash NOT GLOB '*[^0-9a-f]*'),
      pkce_verifier_ciphertext BLOB NOT NULL
        CHECK (length(pkce_verifier_ciphertext) > 0),
      encryption_key_version TEXT NOT NULL
        CHECK (length(trim(encryption_key_version)) > 0),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      CHECK (expires_at > created_at),
      CHECK (consumed_at IS NULL OR consumed_at >= created_at)
    ) STRICT;

    CREATE INDEX idx_oidc_auth_flows_unconsumed_expiry
      ON oidc_auth_flows(expires_at)
      WHERE consumed_at IS NULL;

    CREATE TABLE audit_events (
      id INTEGER PRIMARY KEY,
      organization_id INTEGER,
      worksite_id INTEGER,
      actor_user_id INTEGER,
      action TEXT NOT NULL CHECK (length(trim(action)) > 0),
      resource_type TEXT NOT NULL CHECK (length(trim(resource_type)) > 0),
      resource_id TEXT,
      request_id TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      outcome TEXT NOT NULL DEFAULT 'success'
        CHECK (outcome IN ('success', 'failure', 'denied')),
      metadata_json TEXT NOT NULL DEFAULT '{}'
        CHECK (
          length(metadata_json) <= 4096
          AND json_valid(metadata_json)
          AND json_type(metadata_json) = 'object'
        ),
      CHECK (worksite_id IS NULL OR organization_id IS NOT NULL),
      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (worksite_id, organization_id)
        REFERENCES worksites(id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
      FOREIGN KEY (actor_user_id)
        REFERENCES users(id)
        ON UPDATE CASCADE
        ON DELETE SET NULL,
      FOREIGN KEY (actor_user_id, organization_id)
        REFERENCES organization_memberships(user_id, organization_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;

    CREATE INDEX idx_audit_events_scope_time
      ON audit_events(organization_id, worksite_id, created_at DESC);
    CREATE INDEX idx_audit_events_actor_time
      ON audit_events(actor_user_id, created_at DESC);
    CREATE INDEX idx_audit_events_resource
      ON audit_events(resource_type, resource_id, created_at DESC);

    CREATE TRIGGER audit_events_metadata_allowlist_insert
    BEFORE INSERT ON audit_events
    WHEN EXISTS (
      SELECT 1 FROM json_each(NEW.metadata_json)
      WHERE key NOT IN (
        'from_status', 'to_status', 'reason_code', 'role_code',
        'membership_status', 'provider_code', 'result_count', 'actor_type'
      )
    )
    BEGIN
      SELECT RAISE(ABORT, 'audit metadata key is not allowed');
    END;

    CREATE TRIGGER audit_events_metadata_allowlist_update
    BEFORE UPDATE OF metadata_json ON audit_events
    WHEN EXISTS (
      SELECT 1 FROM json_each(NEW.metadata_json)
      WHERE key NOT IN (
        'from_status', 'to_status', 'reason_code', 'role_code',
        'membership_status', 'provider_code', 'result_count', 'actor_type'
      )
    )
    BEGIN
      SELECT RAISE(ABORT, 'audit metadata key is not allowed');
    END;

    ALTER TABLE incident_history
      ADD COLUMN actor_user_id INTEGER
        REFERENCES users(id)
        ON UPDATE CASCADE
        ON DELETE SET NULL;

    CREATE INDEX idx_incident_history_actor_user_id
      ON incident_history(actor_user_id)
      WHERE actor_user_id IS NOT NULL;
  `);

  seedAuthorizationCatalog(database);
}

module.exports = {
  applyMigration11,
  seedAuthorizationCatalog,
};
