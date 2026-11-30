const express = require('express');
const { IncidentsRepository } = require('../repositories/incidents.repository');
const { IncidentsService } = require('../services/incidents.service');
const { DepartmentsRepository } = require('../repositories/departments.repository');
const { TeamsRepository } = require('../repositories/teams.repository');
const { HazardCategoriesRepository } = require('../repositories/hazardCategories.repository');
const { HazardCategoriesService } = require('../services/hazardCategories.service');
const { createIncidentsController } = require('../controllers/incidents.controller');

function createIncidentsRouter(database) {
  const incidentsRepository = new IncidentsRepository(database);
  const departmentsRepository = new DepartmentsRepository(database);
  const teamsRepository = new TeamsRepository(database);
  const hazardCategoriesService = new HazardCategoriesService(
    new HazardCategoriesRepository(database),
  );
  const service = new IncidentsService(
    incidentsRepository,
    departmentsRepository,
    teamsRepository,
    hazardCategoriesService,
  );
  const controller = createIncidentsController(service);
  const router = express.Router();

  router.post('/incidents', controller.create);
  router.get('/incidents', controller.list);
  router.get('/incidents/:id', controller.getById);
  router.patch('/incidents/:id/status', controller.updateStatus);
  router.post('/incidents/:id/actions', controller.createCorrectiveAction);
  router.patch(
    '/incidents/:id/actions/:actionId/status',
    controller.updateCorrectiveActionStatus,
  );

  return router;
}

module.exports = { createIncidentsRouter };
