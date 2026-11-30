const express = require('express');
const { DashboardRepository } = require('../repositories/dashboard.repository');
const { DashboardService } = require('../services/dashboard.service');
const { createDashboardController } = require('../controllers/dashboard.controller');

function createDashboardRouter(database) {
  const repository = new DashboardRepository(database);
  const service = new DashboardService(repository);
  const controller = createDashboardController(service);
  const router = express.Router();

  router.get('/dashboard/summary', controller.summary);
  return router;
}

module.exports = { createDashboardRouter };
