const mongoose = require('mongoose');
const pino = require('pino');
const { env } = require('./env');

const logger = pino({
  level: env.LOG_LEVEL,
  name: 'database'
});

let isConnecting = false;

const connectDatabase = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (isConnecting) {
    return mongoose.connection.asPromise();
  }

  isConnecting = true;

  try {
    await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 15000
    });

    logger.info('MongoDB conectado com sucesso.');
    return mongoose.connection;
  } catch (error) {
    logger.error({ err: error }, 'Falha ao conectar no MongoDB.');
    throw error;
  } finally {
    isConnecting = false;
  }
};

const disconnectDatabase = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('MongoDB desconectado.');
  }
};

module.exports = {
  connectDatabase,
  disconnectDatabase,
  mongoose
};
