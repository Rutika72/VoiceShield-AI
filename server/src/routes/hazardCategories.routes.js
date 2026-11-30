const express = require('express');
const { HazardCategoriesRepository } = require('../repositories/hazardCategories.repository');
const { HazardCategoriesService } = require('../services/hazardCategories.service');
const { createHazardCategoriesController } = require('../controllers/hazardCategories.controller');

function createHazardCategoriesRouter(database) {
  const repository = new HazardCategoriesRepository(database);
  const service = new HazardCategoriesService(repository);
  const controller = createHazardCategoriesController(service);
  const router = express.Router();

  router.get('/hazard-categories', controller.list);
  return router;
}

module.exports = { createHazardCategoriesRouter };
