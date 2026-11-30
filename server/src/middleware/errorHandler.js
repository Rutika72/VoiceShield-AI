const { ZodError } = require('zod');
const { AppError } = require('../utils/AppError');

function createErrorHandler({ logger = console } = {}) {
  return function errorHandler(error, request, response, next) {
    if (response.headersSent) {
      return next(error);
    }

    let statusCode = 500;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'Internal server error';
    let details;

    if (error instanceof AppError) {
      statusCode = error.statusCode;
      code = error.code;
      message = error.message;
    } else if (error instanceof ZodError) {
      statusCode = 400;
      code = 'VALIDATION_ERROR';
      message = 'Request validation failed';
      details = error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
    } else if (error.type === 'entity.parse.failed') {
      statusCode = 400;
      code = 'INVALID_JSON';
      message = 'Request body contains invalid JSON';
    } else if (error.type === 'entity.too.large') {
      statusCode = 413;
      code = 'PAYLOAD_TOO_LARGE';
      message = 'Request body exceeds the allowed size';
    } else if (typeof error.code === 'string' && error.code.startsWith('ERR_SQLITE')) {
      statusCode = 409;
      code = 'DATABASE_CONSTRAINT_ERROR';
      message = 'Database operation violated a constraint';
    }

    if (statusCode >= 500) {
      logger.error('Unhandled request error', error);
    }

    const errorResponse = {
      success: false,
      error: { code, message },
    };

    if (details) {
      errorResponse.error.details = details;
    }

    return response.status(statusCode).json(errorResponse);
  };
}

module.exports = { createErrorHandler };
