const { z } = require('zod');

const hazardCategoriesQuerySchema = z.object({
  locale: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/).default('en'),
}).strict();

module.exports = { hazardCategoriesQuerySchema };
