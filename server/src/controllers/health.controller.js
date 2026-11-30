const { AppError } = require('../utils/AppError');

function createHealthController(database) {
  return function healthController(request, response, next) {
    try {
      const result = database.prepare('SELECT 1 AS database_connected').get();
      if (result?.database_connected !== 1) {
        throw new Error('Database connectivity probe returned an unexpected result');
      }

      return response.status(200).json({
        success: true,
        application: 'VoiceShield AI',
        apiStatus: 'ok',
        databaseStatus: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      return next(new AppError(
        'Database connectivity check failed',
        503,
        'DATABASE_UNAVAILABLE',
        { cause: error },
      ));
    }
  };
}

module.exports = { createHealthController };
