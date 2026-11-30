const { z } = require('zod');

const LEGACY_LANGUAGE_TAGS = Object.freeze({
  Hindi: 'hi',
  Marathi: 'mr',
  English: 'en',
});

const bcp47TagSchema = z.string()
  .trim()
  .min(2)
  .max(35)
  .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/);

function normalizeLanguageTag(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  const legacyTag = LEGACY_LANGUAGE_TAGS[text];
  const tag = legacyTag || text;
  const parsed = bcp47TagSchema.safeParse(tag);
  if (!parsed.success) return null;

  return parsed.data
    .split('-')
    .map((part, index) => index === 0
      ? part.toLowerCase()
      : (part.length === 2 && /^[A-Za-z]{2}$/.test(part)
        ? part.toUpperCase()
        : part.toLowerCase()))
    .join('-');
}

function toLegacyLanguageName(tag) {
  const normalized = normalizeLanguageTag(tag);
  if (!normalized) return null;
  return Object.entries(LEGACY_LANGUAGE_TAGS)
    .find(([, legacyTag]) => legacyTag === normalized)?.[0] || normalized;
}

const displayLanguageSchema = z.preprocess(
  (value) => normalizeLanguageTag(value),
  z.string().regex(/^[a-z]{2,3}(?:-[A-Z0-9]{2,8})*$/).nullable(),
);

module.exports = {
  LEGACY_LANGUAGE_TAGS,
  bcp47TagSchema,
  displayLanguageSchema,
  normalizeLanguageTag,
  toLegacyLanguageName,
};
