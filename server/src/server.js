const { env } = require('./config/env');
const { createApp } = require('./app');
const { openDatabase } = require('./db/connection');
const { migrateDatabase } = require('./db/migrate');

function registerShutdownHandlers(
  runningServer,
  {
    signalSource = process,
    logger = console,
    onError = () => { },
  } = {},
) {
  let shutdownPromise;

  const shutdown = (signal) => {
    if (shutdownPromise) {
      return shutdownPromise;
    }

    logger.info(`${signal} received; shutting down VoiceShield AI API.`);
    shutdownPromise = runningServer.shutdown()
      .then(() => {
        logger.info('VoiceShield AI API shut down cleanly.');
      })
      .catch((error) => {
        logger.error('VoiceShield AI API shutdown failed:', error);
        onError(error);
        throw error;
      });

    return shutdownPromise;
  };

  signalSource.once('SIGINT', () => shutdown('SIGINT').catch(() => { }));
  signalSource.once('SIGTERM', () => shutdown('SIGTERM').catch(() => { }));

  return {
    shutdown,
    waitForShutdown: () => shutdownPromise,
  };
}

async function startServer({ config = env, logger = console } = {}) {
  const database = openDatabase(config.databasePath);

  try {
    migrateDatabase(database);
    const app = createApp({
      database,
      corsOrigins: config.corsOrigins,
      logger,
      tenantContext: {
        organizationCode: config.defaultOrganizationCode,
        worksiteCode: config.defaultWorksiteCode,
      },
      intelligenceConfig: {
        apiKey: config.geminiApiKey,
        model: config.geminiModel,
        timeoutMs: config.geminiTimeoutMs,
        maxRetries: config.geminiMaxRetries,
      },
    });
    const server = app.listen(config.port, config.host);

    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });

    let shutdownPromise;
    const shutdown = () => {
      if (shutdownPromise) {
        return shutdownPromise;
      }

      shutdownPromise = new Promise((resolve, reject) => {
        server.close((error) => {
          try {
            database.close();
          } catch (closeError) {
            logger.error('Failed to close SQLite database', closeError);
            reject(closeError);
            return;
          }

          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });

      return shutdownPromise;
    };

    return { app, server, database, shutdown };
  } catch (error) {
    database.close();
    throw error;
  }
}

async function main({
  config = env,
  logger = console,
  signalSource = process,
  onShutdownError = () => {
    process.exitCode = 1;
  },
} = {}) {
  const runningServer = await startServer({ config, logger });
  const address = runningServer.server.address();
  logger.info(`VoiceShield AI API listening at http://${address.address}:${address.port}`);
  const shutdownHandlers = registerShutdownHandlers(runningServer, {
    signalSource,
    logger,
    onError: onShutdownError,
  });

  return { ...runningServer, shutdownHandlers };
}

if (require.main === module) {
  main().catch((error) => {
    console.error('VoiceShield AI API failed to start:', error);
    process.exitCode = 1;
  });
}

module.exports = { main, registerShutdownHandlers, startServer };
