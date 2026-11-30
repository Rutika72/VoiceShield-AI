const express = require('express');
const { HazardCategoriesRepository } = require('../repositories/hazardCategories.repository');
const { GeminiProvider } = require('../intelligence/providers/gemini.provider');
const { IncidentUnderstandingService } = require('../intelligence/incident-understanding.service');
const { createIncidentUnderstandingController } = require('../controllers/incident-understanding.controller');

function createIncidentUnderstandingRouter(database, {
  provider,
  languageDetector,
  config = {},
  logger = console,
} = {}) {
  const categoriesRepository = new HazardCategoriesRepository(database);
  const service = new IncidentUnderstandingService({
    provider: provider || new GeminiProvider({
      apiKey: config.apiKey,
      model: config.model,
      timeoutMs: config.timeoutMs,
    }),
    categoriesRepository,
    languageDetector,
    maxRetries: config.maxRetries,
    logger,
  });
  const router = express.Router();
  router.post(
    '/intelligence/incident-understanding',
    createIncidentUnderstandingController(service),
  );
  return router;
}

module.exports = { createIncidentUnderstandingRouter };
