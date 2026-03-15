const app = require('./app');
const { connectDatabase, disconnectDatabase } = require('./config/database');
const { env, validateEnv } = require('./config/env');
const whatsappService = require('./services/whatsapp.service');
const pino = require('pino');

const logger = pino({
  level: env.LOG_LEVEL,
  name: 'server'
});

let server;

const startServer = async () => {
  validateEnv();
  await connectDatabase();
  await whatsappService.init();

  server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'Servidor iniciado.');
  });
};

const shutdown = async (signal) => {
  logger.info({ signal }, 'Encerrando aplicação.');

  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
  }

  await disconnectDatabase();
  process.exit(0);
};

process.on('SIGINT', () => {
  shutdown('SIGINT').catch((error) => {
    logger.error({ err: error }, 'Erro ao finalizar a aplicação.');
    process.exit(1);
  });
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM').catch((error) => {
    logger.error({ err: error }, 'Erro ao finalizar a aplicação.');
    process.exit(1);
  });
});

startServer().catch((error) => {
  logger.error({ err: error }, 'Falha ao iniciar a aplicação.');
  process.exit(1);
});
