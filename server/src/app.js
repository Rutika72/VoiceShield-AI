const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { createErrorHandler } = require('./middleware/errorHandler');
const { notFound } = require('./middleware/notFound');
const { createRequestLogger } = require('./middleware/requestLogger');
const { createHealthRouter } = require('./routes/health.routes');
const { createDepartmentsRouter } = require('./routes/departments.routes');
const { createTeamsRouter } = require('./routes/teams.routes');
const { createIncidentsRouter } = require('./routes/incidents.routes');
const { createDashboardRouter } = require('./routes/dashboard.routes');
const { createHazardCategoriesRouter } = require('./routes/hazardCategories.routes');
const { createTenantContextMiddleware } = require('./middleware/tenantContext');
const { AppError } = require('./utils/AppError');
const { createIncidentUnderstandingRouter } = require('./routes/incident-understanding.routes');
const { createSpeechRouter } = require('./routes/speech.routes');

function createApp({
  database,
  corsOrigins = [],
  logger = console,
  tenantContext = {},
  intelligenceProvider,
  languageDetector,
  intelligenceConfig = {},
  sttAdapter,
} = {}) {
  if (!database || typeof database.prepare !== 'function') {
    throw new TypeError('createApp requires an open SQLite database connection');
  }

  if (!Array.isArray(corsOrigins) || corsOrigins.includes('*')) {
    throw new TypeError('corsOrigins must be an explicit list of allowed origins');
  }

  const allowedOrigins = new Set(corsOrigins);
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      return callback(new AppError('Origin is not allowed', 403, 'CORS_ORIGIN_DENIED'));
    },
    methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: false,
  }));
  app.use(createRequestLogger(logger));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', createHealthRouter(database));
  app.use('/api', createTenantContextMiddleware(database, tenantContext));
  app.use('/api', createDashboardRouter(database));
  app.use('/api', createDepartmentsRouter(database));
  app.use('/api', createTeamsRouter(database));
  app.use('/api', createHazardCategoriesRouter(database));
  app.use('/api', createIncidentsRouter(database));
  app.use('/api', createSpeechRouter({ sttAdapter }));
  app.use('/api', createIncidentUnderstandingRouter(database, {
    provider: intelligenceProvider,
    languageDetector,
    config: intelligenceConfig,
    logger,
  }));
  app.use(notFound);
  app.use(createErrorHandler({ logger }));

  return app;
}

module.exports = { createApp };
