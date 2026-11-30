# Identity database foundation

Migrations 011–014 add the identity and authorization database foundation without rebuilding existing business tables. Migration 011 adds users and external OIDC identities; organization and worksite memberships; fixed system roles and permissions with explicit role-permission mappings; role assignments; opaque-session hash storage; OIDC flow storage; audit events; and nullable `incident_history.actor_user_id`. Migration 012 adds membership-integrity and lifecycle triggers, audit metadata and actor-scope safeguards, consumed-flow immutability and state-hash tombstones, and the separated audit-read permission. Migration 013 adds non-secret OIDC provider configuration, flow-to-provider and browser-binding references, and a session-bound CSRF-token hash. Migration 014 adds organization binding to new OIDC flows, a callback-eligibility view and checks enforcing the logical secret-reference grammar.

## Membership and role lifecycle

An actor is eligible for authorization only when the user is `active`, the organization membership is `active`, and—when the requested resource or role is worksite-scoped—the worksite membership is `active`. The role assignment must also be unrevoked (`revoked_at IS NULL`) and match the requested scope. A foreign key proves that a membership row exists; it does not prove that the membership or user is active. Phase 1C must also require an explicit role-permission mapping and deny access when any required row or check is absent.

Database triggers reject new or updated active role assignments when the target or user grantor lacks active user/organization membership, or the target lacks active worksite membership for a worksite role. When a user, organization membership, or worksite membership is changed from active to another status, triggers revoke the corresponding role assignments and all of that user's sessions. Worksite suspension leaves organization-level roles intact; organization membership suspension revokes all assignments in that organization; user suspension revokes all assignments in every organization. Re-activation does not restore revoked assignments; they must be granted again.

`auth_sessions` are not tenant-scoped, so a membership suspension revokes all of that user's sessions, including sessions that might have been usable in another organization. Phase 1C must perform membership changes and related audit writes transactionally, and must still authorize the actor before changing membership or role state.

## Audit records and metadata

For an attributed audit event, the user and organization membership must be active. A worksite-scoped event additionally requires active membership at that exact worksite; an organization-level member cannot create a worksite-scoped event without worksite membership. A null actor is permitted for system or unattributed events. `incident_history.actor_user_id` may be null for legacy/anonymous entries; when set or changed, triggers require an active user and active membership in that history row's organization. Existing history rows are not backfilled.

Audit metadata is a JSON object limited to 2048 characters. Database triggers reject keys outside the fixed allowlist, nested arrays/objects, and text values longer than 512 characters. These structural checks do **not** guarantee that secrets or personal data cannot be encoded in allowed values. The future audit writer must validate each key's expected type and size, redact sensitive values, and avoid unnecessary personal data.

## Roles and permissions

The system roles are `organization_owner`, `ehs_administrator`, `site_manager`, `investigator`, `capa_owner`, `auditor`, `trainer`, and `worker`. Mappings are explicit; there is no implicit inheritance. `audit.read` is distinct from `audit.manage`: auditors receive `audit.read`, not `audit.manage`. Organization owners and EHS administrators receive both. `audit.manage` is for creating and managing audit records; Phase 1C must still enforce the exact mapping for every request.

## OIDC provider configuration and sessions

`oidc_provider_configs` stores an organization-scoped provider code/type, exact issuer, client ID, enabled state, timestamps, and a `client_secret_ref`. A real provider registration is still required to supply a trusted issuer, client ID, redirect-URI registration, and managed client-secret reference; the schema and configuration validation do not enable login by themselves. The reference uses the logical `secret://` namespace; a future secret-manager adapter resolves it outside SQLite. The table must never contain a client secret, encryption key, access/refresh token, or raw session/CSRF token. Credentials and key material are not provided or assumed to exist by this phase.

The provider-neutral environment contract is:

- `OIDC_PUBLIC_BASE_URL`: the externally visible application base URL used by future redirect construction. Production requires HTTPS; local HTTP is limited to loopback addresses.
- `OIDC_ALLOWED_PROVIDERS_JSON`: optional JSON array of provider records containing `organizationCode`, `providerCode`, `providerType` (`entra`, `google`, `keycloak`, or generic `oidc`), exact `issuer`, `clientId`, `clientSecretRef` (`secret://...`), and optional `enabled`. It defaults to an empty list; configured providers require both the public base URL and PKCE key reference. Unknown fields and duplicate provider codes/issuers within an organization are rejected.
- `OIDC_PKCE_ENCRYPTION_KEY_REF`: a `secret://...` reference resolved by a future server-side key-management integration. The referenced key itself is never an environment value or database value.

Microsoft Entra ID is the first enterprise reference provider. Keycloak may be used for interoperability tests; generic OIDC configuration keeps the design provider-neutral. Provider discovery, configuration provisioning, and secret resolution are not implemented here.

The JSON list is only validated process configuration in this phase; it is not automatically written to `oidc_provider_configs` or used to start authentication. A later provisioning mechanism must explicitly map organization codes to database IDs and protect changes to provider registration data.

Secret references use the exact grammar `secret://segment[/segment...]`. Each non-empty segment starts with an ASCII letter or digit and continues with ASCII letters, digits, `.`, `_`, or `-`; whitespace, empty segments, URL credentials, schemes, query strings, and fragments are rejected. Zod validates this grammar, and migration 014 adds a virtual generated validation column with a SQLite `CHECK` enforcing the equivalent grammar without rebuilding the provider table. Repository-defined references such as `secret://tests/oidc/client-secret` and `secret://tests/oidc/pkce-key` remain valid. Existing values outside the grammar cause migration 014 to roll back rather than being rewritten.

Migration 013 leaves flow binding/reference columns nullable so existing schema-012 rows remain readable. Migration 014 adds nullable `organization_id` for that same compatibility, but rejects new flows unless the organization, provider configuration, exact issuer, enabled state, and browser-binding hash all match. A shared issuer may be configured by different organizations; the provider configuration ID plus the explicit organization binding disambiguates each flow. The future flow creator must derive the organization from trusted server-side provider selection, never an unauthenticated browser-supplied organization ID.

The `oidc_auth_flows_callback_eligible` view only exposes unconsumed, unexpired flows whose organization, provider, issuer, enabled state, and browser binding agree. A trigger also rejects consumption of legacy unbound flows, expired flows, and flows whose provider has since been disabled. A future callback must use this view or enforce the same predicates, then atomically consume only a row matching the supplied state hash with `consumed_at IS NULL` and `expires_at > :now`. Provider and browser bindings are immutable. Existing unbound flows remain stored but are not eligible for authentication.

Session tokens are opaque and only their hash is stored. The schema stores idle/absolute expiry and revocation timestamps; migration 013 adds a nullable, unique hashed CSRF token for legacy compatibility. Future session creation and request validation must require the CSRF hash and compare the token in constant time; neither the CSRF token nor session token belongs in SQLite. Phase 1C must check expiry and revocation on every session use.

OIDC state and nonce values are stored as hashes. The PKCE verifier is represented as ciphertext plus an encryption-key version; the future server-side implementation must encrypt/decrypt it with key material managed outside the database and never persist plaintext. Migration 012 prevents changes to existing OIDC transaction data, makes a consumed flow immutable, and retains its state hash in an immutable tombstone so deleting the flow row does not make that state reusable. Tombstones contain only state hashes and consumption times. On callback, Phase 1C must atomically consume only a row matching the supplied state hash, with `consumed_at IS NULL` and `expires_at > :now`, for example:

```sql
UPDATE oidc_auth_flows
SET consumed_at = :now
WHERE id = (
  SELECT id
  FROM oidc_auth_flows_callback_eligible
  WHERE state_hash = :state_hash
    AND organization_id = :expected_organization_id
)
  AND state_hash = :state_hash
  AND consumed_at IS NULL
  AND expires_at > :now;
```

The expected organization must come from trusted server-side provider selection, never an unauthenticated browser field. The callback must require exactly one changed row and reject zero or multiple matches. Provider protocol handling, cryptographic handling, callback validation, login, and session creation remain deferred to Phase 1C.

## Compatibility and phase boundary

Migration 014 is additive and uses the existing migration runner's per-migration transaction. It does not rebuild existing tables or rewrite migrations 001–013. Historical incident actors remain untouched. The current global demo tenant context is not replaced in this phase. Authentication middleware, runtime authorization, membership-derived request context, and frontend login/logout remain deferred to Phase 1C.
