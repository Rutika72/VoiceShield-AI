const express = require('express');
const { createHealthController } = require('../controllers/health.controller');

function createHealthRouter(database) {
  const router = express.Router();
  router.get('/health', createHealthController(database));
  return router;
}

module.exports = { createHealthRouter };
