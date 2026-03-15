const express = require('express');
const cors = require('cors');
const pino = require('pino');
const whatsappRoutes = require('./routes/whatsapp.routes');
const { env } = require('./config/env');
const HttpError = require('./utils/httpError');

const logger = pino({
  level: env.LOG_LEVEL,
  name: 'app'
});

const app = express();

const corsOrigin =
  env.CORS_ORIGIN === '*'
    ? '*'
    : env.CORS_ORIGIN.split(',').map((origin) => origin.trim());

app.use(
  cors({
    origin: corsOrigin
  })
);

app.use(express.json());

app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'API online',
    data: {
      uptime: process.uptime(),
      timestamp: new Date().toISOString()
    }
  });
});

app.use('/api/whatsapp', whatsappRoutes);

app.use((req, res, next) => {
  next(new HttpError(404, 'Rota não encontrada.'));
});

app.use((error, req, res, next) => {
  const statusCode = error.statusCode || 500;

  if (statusCode >= 500) {
    logger.error({ err: error }, 'Erro interno não tratado.');
  }

  res.status(statusCode).json({
    success: false,
    message: error.message || 'Erro interno do servidor.',
    data: error.details || null
  });
});

module.exports = app;
