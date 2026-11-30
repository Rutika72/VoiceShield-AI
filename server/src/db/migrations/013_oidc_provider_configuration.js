function applyMigration13(database) {
  database.exec(`
    CREATE TABLE oidc_provider_configs (
      id INTEGER PRIMARY KEY,
      organization_id INTEGER NOT NULL,
      provider_code TEXT NOT NULL
        CHECK (length(trim(provider_code)) BETWEEN 1 AND 64),
      provider_type TEXT NOT NULL
        CHECK (provider_type IN ('entra', 'google', 'keycloak', 'oidc')),
      issuer TEXT NOT NULL
        CHECK (
          length(trim(issuer)) BETWEEN 8 AND 512
          AND issuer = trim(issuer)
        ),
      client_id TEXT NOT NULL
        CHECK (
          length(trim(client_id)) BETWEEN 1 AND 512
          AND client_id = trim(client_id)
        ),
      client_secret_ref TEXT NOT NULL
        CHECK (
          length(client_secret_ref) BETWEEN 10 AND 512
          AND substr(client_secret_ref, 1, 9) = 'secret://'
        ),
      is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (organization_id, provider_code),
      UNIQUE (organization_id, issuer),
      FOREIGN KEY (organization_id)
        REFERENCES organizations(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
    ) STRICT;

    CREATE INDEX idx_oidc_provider_configs_org_enabled
      ON oidc_provider_configs(organization_id, is_enabled);

    ALTER TABLE oidc_auth_flows
      ADD COLUMN provider_config_id INTEGER
        REFERENCES oidc_provider_configs(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT;

    ALTER TABLE oidc_auth_flows
      ADD COLUMN browser_binding_hash TEXT
        CHECK (
          browser_binding_hash IS NULL
          OR (
            length(browser_binding_hash) = 64
            AND browser_binding_hash NOT GLOB '*[^0-9a-f]*'
          )
        );

    ALTER TABLE auth_sessions
      ADD COLUMN csrf_token_hash TEXT
        CHECK (
          csrf_token_hash IS NULL
          OR (
            length(csrf_token_hash) = 64
            AND csrf_token_hash NOT GLOB '*[^0-9a-f]*'
          )
        );

    CREATE UNIQUE INDEX idx_auth_sessions_csrf_token_hash
      ON auth_sessions(csrf_token_hash)
      WHERE csrf_token_hash IS NOT NULL;

    CREATE INDEX idx_oidc_auth_flows_provider_config
      ON oidc_auth_flows(provider_config_id, expires_at);

    CREATE TRIGGER oidc_auth_flows_require_bound_provider_insert
    BEFORE INSERT ON oidc_auth_flows
    WHEN NEW.provider_config_id IS NULL
      OR NEW.browser_binding_hash IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM oidc_provider_configs
        WHERE id = NEW.provider_config_id
          AND issuer = NEW.provider_issuer
          AND is_enabled = 1
      )
    BEGIN
      SELECT RAISE(ABORT, 'new OIDC flows require an enabled matching provider and browser binding');
    END;

    CREATE TRIGGER oidc_auth_flows_binding_immutable
    BEFORE UPDATE OF provider_config_id, browser_binding_hash ON oidc_auth_flows
    WHEN NEW.provider_config_id IS NOT OLD.provider_config_id
      OR NEW.browser_binding_hash IS NOT OLD.browser_binding_hash
    BEGIN
      SELECT RAISE(ABORT, 'OIDC provider and browser binding are immutable');
    END;

    CREATE TRIGGER oidc_provider_configs_issuer_immutable_with_flows
    BEFORE UPDATE OF issuer ON oidc_provider_configs
    WHEN NEW.issuer IS NOT OLD.issuer
      AND EXISTS (
        SELECT 1 FROM oidc_auth_flows
        WHERE provider_config_id = OLD.id
      )
    BEGIN
      SELECT RAISE(ABORT, 'provider issuer cannot change while OIDC flows reference it');
    END;
  `);
}

module.exports = { applyMigration13 };
