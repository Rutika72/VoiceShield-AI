function applyMigration12(database) {
  database.exec(`
    CREATE TRIGGER incident_history_actor_membership_insert
    BEFORE INSERT ON incident_history
    WHEN NEW.actor_user_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM users user
        JOIN organization_memberships membership
          ON membership.user_id = user.id
        WHERE user.id = NEW.actor_user_id
          AND user.status = 'active'
          AND membership.organization_id = NEW.organization_id
          AND membership.status = 'active'
      )
    BEGIN
      SELECT RAISE(ABORT, 'incident history actor must be an active organization member');
    END;

    CREATE TRIGGER incident_history_actor_membership_update
    BEFORE UPDATE OF actor_user_id, organization_id ON incident_history
    WHEN NEW.actor_user_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM users user
        JOIN organization_memberships membership
          ON membership.user_id = user.id
        WHERE user.id = NEW.actor_user_id
          AND user.status = 'active'
          AND membership.organization_id = NEW.organization_id
          AND membership.status = 'active'
      )
    BEGIN
      SELECT RAISE(ABORT, 'incident history actor must be an active organization member');
    END;

    CREATE TRIGGER role_assignments_require_active_memberships_insert
    BEFORE INSERT ON role_assignments
    WHEN NEW.revoked_at IS NULL
      AND (
        NOT EXISTS (
          SELECT 1 FROM users
          WHERE id = NEW.user_id AND status = 'active'
        )
        OR NOT EXISTS (
          SELECT 1 FROM organization_memberships
          WHERE user_id = NEW.user_id
            AND organization_id = NEW.organization_id
            AND status = 'active'
        )
        OR (
          NEW.scope_type = 'worksite'
          AND NOT EXISTS (
            SELECT 1 FROM worksite_memberships
            WHERE user_id = NEW.user_id
              AND organization_id = NEW.organization_id
              AND worksite_id = NEW.worksite_id
              AND status = 'active'
          )
        )
        OR (
          NEW.grantor_type = 'user'
          AND NOT EXISTS (
            SELECT 1
            FROM users user
            JOIN organization_memberships membership
              ON membership.user_id = user.id
            WHERE user.id = NEW.granted_by_user_id
              AND user.status = 'active'
              AND membership.organization_id = NEW.organization_id
              AND membership.status = 'active'
          )
        )
      )
    BEGIN
      SELECT RAISE(ABORT, 'role assignment requires active target and grantor memberships');
    END;

    CREATE TRIGGER role_assignments_require_active_memberships_update
    BEFORE UPDATE ON role_assignments
    WHEN NEW.revoked_at IS NULL
      AND (
        NOT EXISTS (
          SELECT 1 FROM users
          WHERE id = NEW.user_id AND status = 'active'
        )
        OR NOT EXISTS (
          SELECT 1 FROM organization_memberships
          WHERE user_id = NEW.user_id
            AND organization_id = NEW.organization_id
            AND status = 'active'
        )
        OR (
          NEW.scope_type = 'worksite'
          AND NOT EXISTS (
            SELECT 1 FROM worksite_memberships
            WHERE user_id = NEW.user_id
              AND organization_id = NEW.organization_id
              AND worksite_id = NEW.worksite_id
              AND status = 'active'
          )
        )
        OR (
          NEW.grantor_type = 'user'
          AND NOT EXISTS (
            SELECT 1
            FROM users user
            JOIN organization_memberships membership
              ON membership.user_id = user.id
            WHERE user.id = NEW.granted_by_user_id
              AND user.status = 'active'
              AND membership.organization_id = NEW.organization_id
              AND membership.status = 'active'
          )
        )
      )
    BEGIN
      SELECT RAISE(ABORT, 'role assignment requires active target and grantor memberships');
    END;

    CREATE TRIGGER users_revoke_access_after_deactivation
    AFTER UPDATE OF status ON users
    WHEN OLD.status <> NEW.status AND NEW.status <> 'active'
    BEGIN
      UPDATE role_assignments
      SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
          revoked_by_user_id = NULL
      WHERE user_id = NEW.id AND revoked_at IS NULL;

      UPDATE auth_sessions
      SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE user_id = NEW.id AND revoked_at IS NULL;
    END;

    CREATE TRIGGER organization_memberships_revoke_access_when_inactive
    AFTER UPDATE OF status ON organization_memberships
    WHEN OLD.status <> NEW.status AND NEW.status <> 'active'
    BEGIN
      UPDATE role_assignments
      SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
          revoked_by_user_id = NULL
      WHERE user_id = NEW.user_id
        AND organization_id = NEW.organization_id
        AND revoked_at IS NULL;

      UPDATE auth_sessions
      SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE user_id = NEW.user_id AND revoked_at IS NULL;
    END;

    CREATE TRIGGER worksite_memberships_revoke_access_when_inactive
    AFTER UPDATE OF status ON worksite_memberships
    WHEN OLD.status <> NEW.status AND NEW.status <> 'active'
    BEGIN
      UPDATE role_assignments
      SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
          revoked_by_user_id = NULL
      WHERE user_id = NEW.user_id
        AND organization_id = NEW.organization_id
        AND worksite_id = NEW.worksite_id
        AND revoked_at IS NULL;

      UPDATE auth_sessions
      SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE user_id = NEW.user_id AND revoked_at IS NULL;
    END;

    CREATE TRIGGER oidc_auth_flows_consumed_immutable
    BEFORE UPDATE ON oidc_auth_flows
    WHEN OLD.consumed_at IS NOT NULL
    BEGIN
      SELECT RAISE(ABORT, 'consumed OIDC flow is immutable');
    END;

    CREATE TRIGGER oidc_auth_flows_protect_transaction_data
    BEFORE UPDATE ON oidc_auth_flows
    WHEN NEW.provider_issuer IS NOT OLD.provider_issuer
      OR NEW.state_hash IS NOT OLD.state_hash
      OR NEW.nonce_hash IS NOT OLD.nonce_hash
      OR NEW.pkce_verifier_ciphertext IS NOT OLD.pkce_verifier_ciphertext
      OR NEW.encryption_key_version IS NOT OLD.encryption_key_version
      OR NEW.created_at IS NOT OLD.created_at
      OR NEW.expires_at IS NOT OLD.expires_at
    BEGIN
      SELECT RAISE(ABORT, 'OIDC flow transaction data is immutable');
    END;

    CREATE TABLE oidc_consumed_states (
      state_hash TEXT PRIMARY KEY
        CHECK (length(state_hash) = 64 AND state_hash NOT GLOB '*[^0-9a-f]*'),
      consumed_at TEXT NOT NULL
    ) STRICT;

    INSERT INTO oidc_consumed_states (state_hash, consumed_at)
    SELECT state_hash, consumed_at
    FROM oidc_auth_flows
    WHERE consumed_at IS NOT NULL;

    CREATE TRIGGER oidc_auth_flows_record_consumption
    AFTER UPDATE OF consumed_at ON oidc_auth_flows
    WHEN OLD.consumed_at IS NULL AND NEW.consumed_at IS NOT NULL
    BEGIN
      INSERT INTO oidc_consumed_states (state_hash, consumed_at)
      VALUES (NEW.state_hash, NEW.consumed_at);
    END;

    CREATE TRIGGER oidc_auth_flows_prevent_consumed_state_reuse
    BEFORE INSERT ON oidc_auth_flows
    WHEN EXISTS (
      SELECT 1 FROM oidc_consumed_states
      WHERE state_hash = NEW.state_hash
    )
    BEGIN
      SELECT RAISE(ABORT, 'consumed OIDC state cannot be reused');
    END;

    CREATE TRIGGER oidc_consumed_states_immutable_update
    BEFORE UPDATE ON oidc_consumed_states
    BEGIN
      SELECT RAISE(ABORT, 'consumed OIDC state records are immutable');
    END;

    CREATE TRIGGER oidc_consumed_states_immutable_delete
    BEFORE DELETE ON oidc_consumed_states
    BEGIN
      SELECT RAISE(ABORT, 'consumed OIDC state records are immutable');
    END;

    CREATE TRIGGER audit_events_actor_membership_insert
    BEFORE INSERT ON audit_events
    WHEN NEW.actor_user_id IS NOT NULL
      AND (
        NEW.organization_id IS NULL
        OR NOT EXISTS (
          SELECT 1
          FROM users user
          JOIN organization_memberships membership
            ON membership.user_id = user.id
          WHERE user.id = NEW.actor_user_id
            AND user.status = 'active'
            AND membership.organization_id = NEW.organization_id
            AND membership.status = 'active'
        )
        OR (
          NEW.worksite_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM worksite_memberships
            WHERE user_id = NEW.actor_user_id
              AND organization_id = NEW.organization_id
              AND worksite_id = NEW.worksite_id
              AND status = 'active'
          )
        )
      )
    BEGIN
      SELECT RAISE(ABORT, 'audit actor must have active membership at the event scope');
    END;

    CREATE TRIGGER audit_events_actor_membership_update
    BEFORE UPDATE OF actor_user_id, organization_id, worksite_id ON audit_events
    WHEN NEW.actor_user_id IS NOT NULL
      AND (
        NEW.organization_id IS NULL
        OR NOT EXISTS (
          SELECT 1
          FROM users user
          JOIN organization_memberships membership
            ON membership.user_id = user.id
          WHERE user.id = NEW.actor_user_id
            AND user.status = 'active'
            AND membership.organization_id = NEW.organization_id
            AND membership.status = 'active'
        )
        OR (
          NEW.worksite_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM worksite_memberships
            WHERE user_id = NEW.actor_user_id
              AND organization_id = NEW.organization_id
              AND worksite_id = NEW.worksite_id
              AND status = 'active'
          )
        )
      )
    BEGIN
      SELECT RAISE(ABORT, 'audit actor must have active membership at the event scope');
    END;

    DROP TRIGGER audit_events_metadata_allowlist_insert;
    DROP TRIGGER audit_events_metadata_allowlist_update;

    CREATE TRIGGER audit_events_metadata_allowlist_insert
    BEFORE INSERT ON audit_events
    WHEN length(NEW.metadata_json) > 2048
      OR EXISTS (
        SELECT 1 FROM json_each(NEW.metadata_json)
        WHERE key NOT IN (
          'from_status', 'to_status', 'reason_code', 'role_code',
          'membership_status', 'provider_code', 'result_count', 'actor_type'
        )
        OR type IN ('array', 'object')
        OR (type = 'text' AND length(value) > 512)
      )
    BEGIN
      SELECT RAISE(ABORT, 'audit metadata exceeds limits or contains an unsupported field');
    END;

    CREATE TRIGGER audit_events_metadata_allowlist_update
    BEFORE UPDATE OF metadata_json ON audit_events
    WHEN length(NEW.metadata_json) > 2048
      OR EXISTS (
        SELECT 1 FROM json_each(NEW.metadata_json)
        WHERE key NOT IN (
          'from_status', 'to_status', 'reason_code', 'role_code',
          'membership_status', 'provider_code', 'result_count', 'actor_type'
        )
        OR type IN ('array', 'object')
        OR (type = 'text' AND length(value) > 512)
      )
    BEGIN
      SELECT RAISE(ABORT, 'audit metadata exceeds limits or contains an unsupported field');
    END;

    INSERT INTO permissions (permission_code, description)
    VALUES ('audit.read', 'Read audit records within the assigned scope')
    ON CONFLICT(permission_code) DO NOTHING;

    INSERT INTO role_permissions (role_code, permission_code)
    VALUES
      ('organization_owner', 'audit.read'),
      ('ehs_administrator', 'audit.read'),
      ('auditor', 'audit.read')
    ON CONFLICT(role_code, permission_code) DO NOTHING;

    DELETE FROM role_permissions
    WHERE role_code = 'auditor' AND permission_code = 'audit.manage';
  `);
}

module.exports = { applyMigration12 };
