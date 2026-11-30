const { z } = require('zod');
const { normalizeLanguageTag } = require('../languages/language-tags');

const legacyOrBcp47LanguageSchema = z.preprocess(
  (value) => normalizeLanguageTag(value),
  z.string().regex(/^[a-z]{2,3}(?:-[A-Z0-9]{2,8})*$/).optional(),
);

const idSchema = z.coerce.number().int().positive();
const incidentIdSchema = z.string().trim().regex(
  /^(?:[1-9]\d*|VS-\d{4}-[A-Z0-9]{8}|VS-[A-Z0-9_-]+-[A-Z0-9_-]+-\d{4}-\d{6})$/,
  'Invalid incident identifier',
);
const hazardCodeSchema = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/);
const hazardLabelSchema = z.string().trim().min(1).max(120);
const localeSchema = z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/);
const suggestedRiskSchema = z.object({
  severity: z.enum(['Unassessed', 'Low', 'Medium', 'High', 'Critical']),
  likelihood: z.enum(['Unknown', 'Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain']),
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string().trim().min(1).max(500)).max(10),
  uncertainty: z.array(z.string().trim().min(1).max(500)).max(10),
}).strict();

const createIncidentSchema = z.object({
  originalTranscript: z.string()
    .refine((value) => value.trim().length > 0, 'Original transcript must not be blank')
    .max(10000),
  language: legacyOrBcp47LanguageSchema.default('en'),
  displayLanguage: legacyOrBcp47LanguageSchema.optional(),
  detectedLanguage: z.string()
    .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/, 'Detected language must be a BCP-47 tag')
    .transform((value) => normalizeLanguageTag(value))
    .nullable()
    .optional(),
  detectedLanguageConfidence: z.number().min(0).max(1).optional().nullable(),
  detectedLanguageStrategy: z.string().trim().min(1).max(100).optional().nullable(),
  languageDetectionStatus: z.enum(['detected', 'uncertain', 'unknown']).optional(),
  departmentId: idSchema.optional().nullable(),
  teamId: idSchema.optional().nullable(),
  location: z.string().trim().min(1).max(500).optional().nullable(),
  machine: z.string().trim().min(1).max(200).optional().nullable(),
  reporterName: z.string().trim().min(1).max(200).optional().nullable(),
  anonymous: z.boolean().optional().default(true),
  description: z.string().trim().min(1).max(5000).optional().nullable(),
  hazardCategory: hazardLabelSchema.optional(),
  hazardCategoryCode: hazardCodeSchema.optional(),
  mentionedTime: z.string().trim().min(1).max(200).optional().nullable(),
  suggestedRisk: suggestedRiskSchema.optional(),
  normalizedSummary: z.string().trim().min(1).max(5000).optional().nullable(),
  normalizedSummarySource: z.enum(['gemini', 'deterministic', 'client']).optional(),
  normalizedSummaryProvider: z.enum(['gemini', 'deterministic', 'client']).optional(),
  normalizedSummaryStatus: z.enum(['generated', 'not_generated', 'unverified']).optional(),
  normalizedSummaryGeneratedAt: z.string().datetime({ offset: true }).optional(),
  translations: z.array(z.object({
    languageCode: z.preprocess(
      (value) => normalizeLanguageTag(value),
      z.string().regex(/^[a-z]{2,3}(?:-[A-Z0-9]{2,8})*$/),
    ),
    translatedText: z.string().trim().min(1).max(5000),
    sourceLanguage: z.string().regex(/^[a-z]{2,3}(?:-[A-Z0-9]{2,8})*$/).nullable().optional(),
    targetLanguage: z.string().regex(/^[a-z]{2,3}(?:-[A-Z0-9]{2,8})*$/).optional(),
    provider: z.enum(['gemini', 'deterministic', 'client']).optional(),
    status: z.enum(['generated', 'not_generated', 'unverified']).optional(),
    generationTimestamp: z.string().datetime({ offset: true }).optional(),
  }).strict()).max(20).optional(),
}).strict();

const incidentQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  status: z.enum(['New', 'Pending', 'In Progress', 'Resolved']).optional(),
  riskLevel: z.enum(['Unassessed', 'Low', 'Medium', 'High', 'Critical']).optional(),
  search: z.string().trim().min(1).max(200).optional(),
  departmentId: idSchema.optional(),
  teamId: idSchema.optional(),
  language: legacyOrBcp47LanguageSchema.optional(),
  hazardCategory: hazardLabelSchema.optional(),
  hazardCategoryCode: hazardCodeSchema.optional(),
  locale: localeSchema.default('en'),
  startDate: z.string().datetime({ offset: true }).optional(),
  endDate: z.string().datetime({ offset: true }).optional(),
  sortBy: z.enum(['createdAt', 'updatedAt', 'status', 'riskLevel']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
}).strict();

const statusUpdateSchema = z.object({
  status: z.enum(['New', 'Pending', 'In Progress', 'Resolved']),
  reason: z.string().trim().min(1).max(2000).optional(),
}).strict();

const calendarDateSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Deadline must be a valid calendar date')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Deadline must be a valid calendar date');

const correctiveActionCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  instructions: z.string().trim().min(1).max(5000),
  assignedTeamId: idSchema.nullable().optional(),
  deadline: z.union([
    calendarDateSchema,
    z.string().datetime({ offset: true }),
  ]).nullable().optional(),
}).strict();

const correctiveActionStatusSchema = z.object({
  status: z.enum(['New', 'Pending', 'In Progress', 'Resolved']),
}).strict();

const departmentsQuerySchema = z.object({}).strict();

const teamsQuerySchema = z.object({
  departmentId: idSchema.optional(),
}).strict();

module.exports = {
  createIncidentSchema,
  incidentIdSchema,
  correctiveActionIdSchema: idSchema,
  incidentQuerySchema,
  statusUpdateSchema,
  correctiveActionCreateSchema,
  correctiveActionStatusSchema,
  departmentsQuerySchema,
  teamsQuerySchema,
};
