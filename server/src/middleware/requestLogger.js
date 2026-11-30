function createRequestLogger(logger = console) {
  return function requestLogger(request, response, next) {
    const startedAt = process.hrtime.bigint();

    response.once('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      logger.info(
        `${request.method} ${request.path} ${response.statusCode} ${durationMs.toFixed(1)}ms`,
      );
    });

    next();
  };
}

module.exports = { createRequestLogger };
