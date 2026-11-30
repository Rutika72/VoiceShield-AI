const path = require('node:path');
const { z } = require('zod');
const {
  parseOidcConfiguration,
  secretManagerReferenceSchema,
} = require('./oidc');

const optionalTrimmedString = z.preprocess(
  (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
  z.string().trim().min(1).optional(),
);

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  CORS_ORIGINS: z.string().optional(),
  DATABASE_PATH: z.string().trim().min(1).optional(),
  DEFAULT_ORGANIZATION_CODE: z.string().trim().min(1).default('DEMO'),
  DEFAULT_WORKSITE_CODE: z.string().trim().min(1).default('MAIN'),
  GEMINI_API_KEY: z.string().trim().min(1).optional(),
  GEMINI_MODEL: z.string().trim().regex(/^[A-Za-z0-9.-]+$/).default('gemini-3.5-flash-lite'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(10000),
  GEMINI_MAX_RETRIES: z.coerce.number().int().min(0).max(2).default(1),
  OIDC_PUBLIC_BASE_URL: optionalTrimmedString,
  OIDC_ALLOWED_PROVIDERS_JSON: z.string().max(16384).default('[]'),
  OIDC_PKCE_ENCRYPTION_KEY_REF: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    secretManagerReferenceSchema.optional(),
  ),
});

function parseEnvironment(environment) {
  const parsedEnvironment = environmentSchema.safeParse(environment);
  if (!parsedEnvironment.success) {
    const details = parsedEnvironment.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const values = parsedEnvironment.data;
  return {
    ...values,
    oidc: parseOidcConfiguration({
      publicBaseUrl: values.OIDC_PUBLIC_BASE_URL,
      allowedProvidersJson: values.OIDC_ALLOWED_PROVIDERS_JSON,
      pkceEncryptionKeyRef: values.OIDC_PKCE_ENCRYPTION_KEY_REF,
      nodeEnvironment: values.NODE_ENV,
    }),
  };
}

const values = parseEnvironment(process.env);

function parseCorsOrigins(value, nodeEnvironment) {
  if (value === undefined) {
    return nodeEnvironment === 'development'
      ? ['http://localhost:5173', 'http://127.0.0.1:5173']
      : [];
  }

  const origins = value.split(',').map((origin) => origin.trim()).filter(Boolean);

  return [...new Set(origins.map((origin) => {
    if (origin === '*') {
      throw new Error('CORS_ORIGINS must not contain a wildcard origin');
    }

    let parsedOrigin;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      throw new Error(`Invalid CORS origin: ${origin}`);
    }

    if (
      !['http:', 'https:'].includes(parsedOrigin.protocol)
      || parsedOrigin.username
      || parsedOrigin.password
      || parsedOrigin.pathname !== '/'
      || parsedOrigin.search
      || parsedOrigin.hash
    ) {
      throw new Error(`CORS entry must be an HTTP(S) origin: ${origin}`);
    }

    return parsedOrigin.origin;
  }))];
}

const protectedRealDatabasePath = path.resolve(__dirname, '../../data/voiceshield.sqlite');
const developmentDatabasePath = path.resolve(__dirname, '../../data/voiceshield-dev.sqlite');

function resolveDatabasePath(databasePath, nodeEnvironment = values.NODE_ENV) {
  if (databasePath === undefined) {
    if (nodeEnvironment === 'test') return ':memory:';
    if (nodeEnvironment === 'production') {
      throw new Error('DATABASE_PATH is required in production');
    }
    return developmentDatabasePath;
  }
  if (databasePath === ':memory:' || nodeEnvironment === 'test') {
    return databasePath;
  }
  const resolved = path.resolve(databasePath);
  if (resolved === protectedRealDatabasePath) {
    throw new Error(
      'Refusing to use the protected real demo database. Set DATABASE_PATH to an isolated database.',
    );
  }
  return resolved;
}

const resolvedDatabasePath = resolveDatabasePath(
  values.DATABASE_PATH,
  values.NODE_ENV,
);

const env = Object.freeze({
  nodeEnvironment: values.NODE_ENV,
  port: values.PORT,
  host: values.HOST,
  corsOrigins: Object.freeze(parseCorsOrigins(values.CORS_ORIGINS, values.NODE_ENV)),
  databasePath: resolvedDatabasePath,
  defaultOrganizationCode: values.DEFAULT_ORGANIZATION_CODE,
  defaultWorksiteCode: values.DEFAULT_WORKSITE_CODE,
  geminiApiKey: values.GEMINI_API_KEY,
  geminiModel: values.GEMINI_MODEL,
  geminiTimeoutMs: values.GEMINI_TIMEOUT_MS,
  geminiMaxRetries: values.GEMINI_MAX_RETRIES,
  oidc: values.oidc,
});

module.exports = {
  env,
  parseEnvironment,
  resolveDatabasePath,
  protectedRealDatabasePath,
  developmentDatabasePath,
};
