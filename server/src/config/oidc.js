const { z } = require('zod');

const secretManagerReferenceSchema = z.string()
  .min(10)
  .max(512)
  .regex(/^secret:\/\/[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/, {
    message: 'must be a secret:// reference, not a secret value',
  });

const providerConfigSchema = z.object({
  organizationCode: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),
  providerCode: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  providerType: z.enum(['entra', 'google', 'keycloak', 'oidc']),
  issuer: z.string().trim().min(8).max(512).url(),
  clientId: z.string().trim().min(1).max(512),
  clientSecretRef: secretManagerReferenceSchema,
  enabled: z.boolean().default(true),
}).strict();

const providerConfigsSchema = z.array(providerConfigSchema).max(50);

function parseUrl(value, label, nodeEnvironment, { localHttpOnly = false } = {}) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid absolute URL`);
  }

  if (
    !['https:', 'http:'].includes(url.protocol)
    || url.username
    || url.password
    || url.search
    || url.hash
  ) {
    throw new Error(`${label} must be an HTTP(S) URL without credentials, query, or fragment`);
  }

  if (nodeEnvironment === 'production' && url.protocol !== 'https:') {
    throw new Error(`${label} must use HTTPS in production`);
  }

  if (
    localHttpOnly
    && url.protocol === 'http:'
    && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  ) {
    throw new Error(`${label} may use HTTP only for a local development address`);
  }

  return url;
}

function parseOidcConfiguration({
  publicBaseUrl,
  allowedProvidersJson = '[]',
  pkceEncryptionKeyRef,
  nodeEnvironment = 'development',
}) {
  let providerInput;
  try {
    providerInput = JSON.parse(allowedProvidersJson);
  } catch {
    throw new Error('OIDC_ALLOWED_PROVIDERS_JSON must contain valid JSON');
  }

  const parsedProviders = providerConfigsSchema.safeParse(providerInput);
  if (!parsedProviders.success) {
    const details = parsedProviders.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid OIDC provider configuration: ${details}`);
  }

  const providers = parsedProviders.data;
  const organizationProviderCodes = new Set();
  const organizationIssuers = new Set();

  providers.forEach((provider, index) => {
    parseUrl(provider.issuer, `OIDC provider ${index + 1} issuer`, nodeEnvironment);
    const providerKey = `${provider.organizationCode}\u0000${provider.providerCode}`;
    const issuerKey = `${provider.organizationCode}\u0000${provider.issuer}`;
    if (organizationProviderCodes.has(providerKey)) {
      throw new Error('OIDC provider codes must be unique within an organization');
    }
    if (organizationIssuers.has(issuerKey)) {
      throw new Error('OIDC issuers must be unique within an organization');
    }
    organizationProviderCodes.add(providerKey);
    organizationIssuers.add(issuerKey);
  });

  if (publicBaseUrl !== undefined) {
    parseUrl(publicBaseUrl, 'OIDC_PUBLIC_BASE_URL', nodeEnvironment, {
      localHttpOnly: nodeEnvironment !== 'production',
    });
  }

  if (providers.length > 0) {
    if (publicBaseUrl === undefined) {
      throw new Error('OIDC_PUBLIC_BASE_URL is required when OIDC providers are configured');
    }
    if (pkceEncryptionKeyRef === undefined) {
      throw new Error(
        'OIDC_PKCE_ENCRYPTION_KEY_REF is required when OIDC providers are configured',
      );
    }
  }

  return Object.freeze({
    publicBaseUrl,
    allowedProviders: Object.freeze(providers.map((provider) => Object.freeze(provider))),
    pkceEncryptionKeyRef,
  });
}

module.exports = {
  parseOidcConfiguration,
  secretManagerReferenceSchema,
};
