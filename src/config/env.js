const dotenv = require('dotenv');

dotenv.config();

const toNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const env = {
  PORT: toNumber(process.env.PORT, 3000),
  MONGODB_URI: process.env.MONGODB_URI || '',
  SESSION_NAME: process.env.SESSION_NAME || 'default',
  CORS_ORIGIN: process.env.CORS_ORIGIN || '*',
  QR_TTL_MS: toNumber(process.env.QR_TTL_MS, 60000),
  PHOTO_TIMEOUT_MS: toNumber(process.env.PHOTO_TIMEOUT_MS, 20000),
  PHOTO_RETRY_INTERVAL_MS: toNumber(process.env.PHOTO_RETRY_INTERVAL_MS, 2000),
  LOG_LEVEL: process.env.LOG_LEVEL || 'info'
};

const validateEnv = () => {
  if (!env.MONGODB_URI) {
    throw new Error('A variável de ambiente MONGODB_URI é obrigatória.');
  }
};

module.exports = {
  env,
  validateEnv
};
