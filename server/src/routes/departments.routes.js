const express = require('express');
const { DepartmentsRepository } = require('../repositories/departments.repository');
const { DepartmentsService } = require('../services/departments.service');
const { createDepartmentsController } = require('../controllers/departments.controller');

function createDepartmentsRouter(database) {
  const repository = new DepartmentsRepository(database);
  const service = new DepartmentsService(repository);
  const controller = createDepartmentsController(service);
  const router = express.Router();
  router.get('/departments', controller);
  return router;
}

module.exports = { createDepartmentsRouter };
