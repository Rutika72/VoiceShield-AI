const express = require('express');
const { TeamsRepository } = require('../repositories/teams.repository');
const { TeamsService } = require('../services/teams.service');
const { DepartmentsRepository } = require('../repositories/departments.repository');
const { createTeamsController } = require('../controllers/teams.controller');

function createTeamsRouter(database) {
  const repository = new TeamsRepository(database);
  const departmentsRepository = new DepartmentsRepository(database);
  const service = new TeamsService(repository, departmentsRepository);
  const controller = createTeamsController(service);
  const router = express.Router();
  router.get('/teams', controller);
  return router;
}

module.exports = { createTeamsRouter };
