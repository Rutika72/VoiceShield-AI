const { z } = require('zod');
const { normalizeLanguageTag } = require('../languages/language-tags');

const nullableText = z.string().trim().min(1).max(1000).nullable();
const optionalNullableText = z.string().trim().min(1).max(1000).nullable().optional();

const incidentUnderstandingSchema = z.object({
  incidentSummary: z.string().trim().min(1).max(2000),
  hazardEvidence: z.array(z.string().trim().min(1).max(500)).max(10),
  location: nullableText,
  equipmentAsset: nullableText,
  affectedPeople: nullableText,
  immediateAction: nullableText,
  missingInformation: z.array(z.string().trim().min(1).max(300)).max(10),
  categorySuggestions: z.array(z.object({
    code: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/),
    rationale: z.string().trim().min(1).max(500),
  }).strict()).max(3),
  suggestedRisk: z.object({
    severity: z.enum(['Unassessed', 'Low', 'Medium', 'High', 'Critical']),
    likelihood: z.enum(['Unknown', 'Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain']),
    evidence: z.array(z.string().trim().min(1).max(500)).max(10),
    confidence: z.number().min(0).max(1),
    uncertainty: z.array(z.string().trim().min(1).max(500)).max(10),
  }).strict(),
  clarificationQuestions: z.array(z.string().trim().min(1).max(300)).max(3),
  normalizedSummary: optionalNullableText,
  normalizedSummarySource: z.enum(['gemini', 'deterministic', 'client']).nullable().optional(),
  normalizedSummaryProvider: z.enum(['gemini', 'deterministic', 'client']).nullable().optional(),
  normalizedSummaryStatus: z.enum(['generated', 'not_generated', 'unverified']).optional(),
  normalizedSummaryGeneratedAt: z.string().datetime({ offset: true }).nullable().optional(),
  translations: z.array(z.object({
    languageCode: z.string().regex(/^[a-z]{2,3}(?:-[A-Z0-9]{2,8})*$/),
    translatedText: z.string().trim().min(1).max(5000),
    sourceLanguage: z.string().regex(/^[a-z]{2,3}(?:-[A-Z0-9]{2,8})*$/).nullable().optional(),
    targetLanguage: z.string().regex(/^[a-z]{2,3}(?:-[A-Z0-9]{2,8})*$/).optional(),
    provider: z.enum(['gemini']).optional(),
    status: z.enum(['generated']).optional(),
    generationTimestamp: z.string().datetime({ offset: true }).optional(),
  }).strict()).max(20).optional(),
}).strict();

const incidentUnderstandingRequestSchema = z.object({
  originalTranscript: z.string()
    .refine((value) => value.trim().length > 0, 'Original transcript must not be blank')
    .max(10000),
  language: z.preprocess(
    (value) => normalizeLanguageTag(value),
    z.string().regex(/^[a-z]{2,3}(?:-[A-Z0-9]{2,8})*$/).optional(),
  ),
  displayLanguage: z.preprocess(
    (value) => normalizeLanguageTag(value),
    z.string().regex(/^[a-z]{2,3}(?:-[A-Z0-9]{2,8})*$/).optional(),
  ),
  detectedLanguage: z.string()
    .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/, 'Detected language must be a BCP-47 tag')
    .transform((value) => normalizeLanguageTag(value))
    .nullable()
    .optional(),
  detectedLanguageConfidence: z.number().min(0).max(1).optional().nullable(),
  detectedLanguageStrategy: z.string().trim().min(1).max(100).optional().nullable(),
  languageDetectionStatus: z.enum(['detected', 'uncertain', 'unknown']).optional(),
}).strict();

module.exports = {
  incidentUnderstandingSchema,
  incidentUnderstandingRequestSchema,
};
