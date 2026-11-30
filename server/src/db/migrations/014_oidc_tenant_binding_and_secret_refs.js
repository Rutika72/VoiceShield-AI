function applyMigration14(database) {
  database.exec(`
    ALTER TABLE oidc_auth_flows
      ADD COLUMN organization_id INTEGER
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT;

    ALTER TABLE oidc_provider_configs
      ADD COLUMN client_secret_ref_grammar_valid INTEGER
        GENERATED ALWAYS AS (
          CASE WHEN
            length(client_secret_ref) BETWEEN 10 AND 512
            AND substr(client_secret_ref, 1, 9) = 'secret://'
            AND substr(client_secret_ref, 10, 1) GLOB '[A-Za-z0-9]'
            AND substr(client_secret_ref, 10) NOT GLOB '*[^A-Za-z0-9._/-]*'
            AND substr(client_secret_ref, 10) NOT GLOB '*//*'
            AND substr(client_secret_ref, 10) NOT GLOB '*/[^A-Za-z0-9]*'
            AND substr(client_secret_ref, 10) NOT GLOB '*/'
          THEN 1 ELSE 0 END
        ) VIRTUAL
        CHECK (client_secret_ref_grammar_valid = 1);

    CREATE INDEX idx_oidc_auth_flows_org_provider
      ON oidc_auth_flows(organization_id, provider_config_id, expires_at);

    CREATE TRIGGER oidc_auth_flows_require_tenant_provider_insert
    BEFORE INSERT ON oidc_auth_flows
    WHEN NEW.organization_id IS NULL
      OR NEW.provider_config_id IS NULL
      OR NEW.browser_binding_hash IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM oidc_provider_configs provider
        WHERE provider.id = NEW.provider_config_id
          AND provider.organization_id = NEW.organization_id
          AND provider.issuer = NEW.provider_issuer
          AND provider.is_enabled = 1
      )
    BEGIN
      SELECT RAISE(ABORT, 'new OIDC flows require a matching enabled organization provider and browser binding');
    END;

    CREATE TRIGGER oidc_auth_flows_require_tenant_provider_update
    BEFORE UPDATE OF organization_id, provider_config_id, provider_issuer,
      browser_binding_hash ON oidc_auth_flows
    WHEN NEW.organization_id IS NULL
      OR NEW.provider_config_id IS NULL
      OR NEW.browser_binding_hash IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM oidc_provider_configs provider
        WHERE provider.id = NEW.provider_config_id
          AND provider.organization_id = NEW.organization_id
          AND provider.issuer = NEW.provider_issuer
          AND provider.is_enabled = 1
      )
    BEGIN
      SELECT RAISE(ABORT, 'OIDC flow organization and provider must match an enabled provider');
    END;

    CREATE TRIGGER oidc_auth_flows_tenant_binding_immutable
    BEFORE UPDATE OF organization_id ON oidc_auth_flows
    WHEN NEW.organization_id IS NOT OLD.organization_id
    BEGIN
      SELECT RAISE(ABORT, 'OIDC flow organization binding is immutable');
    END;

    CREATE TRIGGER oidc_auth_flows_require_binding_before_consumption
    BEFORE UPDATE OF consumed_at ON oidc_auth_flows
    WHEN OLD.consumed_at IS NULL
      AND NEW.consumed_at IS NOT NULL
      AND (
        NEW.organization_id IS NULL
        OR NEW.provider_config_id IS NULL
        OR NEW.browser_binding_hash IS NULL
        OR NEW.expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        OR NOT EXISTS (
          SELECT 1
          FROM oidc_provider_configs provider
          WHERE provider.id = NEW.provider_config_id
            AND provider.organization_id = NEW.organization_id
            AND provider.issuer = NEW.provider_issuer
            AND provider.is_enabled = 1
        )
      )
    BEGIN
      SELECT RAISE(ABORT, 'OIDC flow is not eligible for consumption');
    END;

    CREATE TRIGGER oidc_provider_configs_org_immutable_with_flows
    BEFORE UPDATE OF organization_id ON oidc_provider_configs
    WHEN NEW.organization_id IS NOT OLD.organization_id
      AND EXISTS (
        SELECT 1 FROM oidc_auth_flows
        WHERE provider_config_id = OLD.id
      )
    BEGIN
      SELECT RAISE(ABORT, 'provider organization cannot change while OIDC flows reference it');
    END;

    CREATE VIEW oidc_auth_flows_callback_eligible AS
    SELECT flow.*
    FROM oidc_auth_flows flow
    JOIN oidc_provider_configs provider
      ON provider.id = flow.provider_config_id
      AND provider.organization_id = flow.organization_id
      AND provider.issuer = flow.provider_issuer
      AND provider.is_enabled = 1
    WHERE flow.organization_id IS NOT NULL
      AND flow.provider_config_id IS NOT NULL
      AND flow.browser_binding_hash IS NOT NULL
      AND flow.consumed_at IS NULL
      AND flow.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
  `);
}

module.exports = { applyMigration14 };
