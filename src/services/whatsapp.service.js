const makeWASocket = require('@whiskeysockets/baileys').default;
const {
  BufferJSON,
  DisconnectReason,
  fetchLatestBaileysVersion,
  initAuthCreds,
  proto
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const mongoose = require('mongoose');
const pino = require('pino');
const QRCode = require('qrcode');
const { env } = require('../config/env');
const { normalizePhone } = require('../utils/phone');
const HttpError = require('../utils/httpError');

const sessionSchema = new mongoose.Schema(
  {
    sessionName: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    creds: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    keys: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  {
    collection: 'whatsapp_sessions',
    timestamps: true
  }
);

const WhatsAppSession =
  mongoose.models.WhatsAppSession || mongoose.model('WhatsAppSession', sessionSchema);

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const parseStoredValue = (value) => {
  if (value === undefined || value === null) {
    return null;
  }

  return JSON.parse(JSON.stringify(value), BufferJSON.reviver);
};

const serializeValue = (value) => JSON.parse(JSON.stringify(value, BufferJSON.replacer));

const createMongoAuthState = async (sessionName) => {
  let document = await WhatsAppSession.findOne({ sessionName }).lean();

  if (!document) {
    document = await WhatsAppSession.create({
      sessionName,
      creds: serializeValue(initAuthCreds()),
      keys: {}
    });
    document = document.toObject();
  }

  const writePatch = async (patch) => {
    await WhatsAppSession.updateOne(
      { sessionName },
      {
        $set: patch
      },
      { upsert: true }
    );
  };

  const state = {
    creds: parseStoredValue(document.creds) || initAuthCreds(),
    keys: {
      get: async (type, ids) => {
        const current = (await WhatsAppSession.findOne({ sessionName }).lean()) || document;
        const keys = current.keys || {};
        const values = {};

        for (const id of ids) {
          let value = keys?.[type]?.[id];

          if (value) {
            value = parseStoredValue(value);
          }

          if (type === 'app-state-sync-key' && value) {
            value = proto.Message.AppStateSyncKeyData.fromObject(value);
          }

          values[id] = value;
        }

        return values;
      },
      set: async (data) => {
        const current = ((await WhatsAppSession.findOne({ sessionName }).lean()) || document).keys || {};

        for (const category of Object.keys(data)) {
          current[category] = current[category] || {};

          for (const id of Object.keys(data[category])) {
            const value = data[category][id];

            if (value) {
              current[category][id] = serializeValue(value);
            } else {
              delete current[category][id];
            }
          }

          if (Object.keys(current[category]).length === 0) {
            delete current[category];
          }
        }

        document.keys = current;
        await writePatch({ keys: current });
      }
    }
  };

  const saveCreds = async () => {
    document.creds = serializeValue(state.creds);
    await writePatch({ creds: document.creds });
  };

  const clear = async () => {
    await WhatsAppSession.deleteOne({ sessionName });
  };

  return {
    state,
    saveCreds,
    clear
  };
};

class WhatsAppService {
  constructor() {
    this.sessionName = env.SESSION_NAME;
    this.logger = pino({
      level: env.LOG_LEVEL,
      name: 'whatsapp'
    });
    this.socket = null;
    this.status = 'disconnected';
    this.lastQr = null;
    this.initPromise = null;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.isCleaningUp = false;
    this.isManualLogout = false;
    this.authStore = null;
  }

  async init(force = false) {
    if (this.initPromise && !force) {
      return this.initPromise;
    }

    if (force) {
      await this.cleanupSocket();
    }

    this.initPromise = this.createSocket().finally(() => {
      this.initPromise = null;
    });

    return this.initPromise;
  }

  async createSocket() {
    this.clearReconnectTimer();
    this.status = 'connecting';
    this.lastQr = null;

    this.authStore = await createMongoAuthState(this.sessionName);

    const { version } = await fetchLatestBaileysVersion();

    this.logger.info({ sessionName: this.sessionName, version }, 'Inicializando socket do WhatsApp.');

    const socket = makeWASocket({
      version,
      auth: this.authStore.state,
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      defaultQueryTimeoutMs: 30000,
      logger: pino({
        level: env.LOG_LEVEL,
        name: 'baileys'
      })
    });

    this.socket = socket;
    this.bindSocketEvents(socket);

    return socket;
  }

  bindSocketEvents(socket) {
    socket.ev.on('creds.update', async () => {
      try {
        await this.authStore.saveCreds();

        if (this.status === 'qr_pending' || this.status === 'connecting') {
          this.status = 'authenticated';
        }
      } catch (error) {
        this.logger.error({ err: error }, 'Falha ao persistir credenciais da sessão.');
      }
    });

    socket.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        const qrDataUrl = await QRCode.toDataURL(qr, { margin: 1, scale: 8 });
        this.lastQr = {
          value: qrDataUrl,
          generatedAt: new Date().toISOString(),
          expiresAt: Date.now() + env.QR_TTL_MS
        };
        this.status = 'qr_pending';
        this.reconnectAttempts = 0;
        this.logger.info('Novo QR Code gerado.');
      }

      if (connection === 'connecting') {
        this.status = 'connecting';
        this.logger.info('Conectando ao WhatsApp Web.');
        return;
      }

      if (connection === 'open') {
        this.status = 'ready';
        this.lastQr = null;
        this.reconnectAttempts = 0;
        this.logger.info('Sessão do WhatsApp pronta para uso.');
        return;
      }

      if (connection === 'close') {
        const statusCode =
          lastDisconnect?.error instanceof Boom
            ? lastDisconnect.error.output.statusCode
            : lastDisconnect?.error?.output?.statusCode;
        const shouldResetSession = [
          DisconnectReason.badSession,
          DisconnectReason.loggedOut,
          DisconnectReason.multideviceMismatch
        ].includes(statusCode);

        this.logger.warn(
          { statusCode, shouldResetSession },
          'Conexão do WhatsApp encerrada.'
        );

        this.status = 'disconnected';
        this.socket = null;

        if (this.isManualLogout) {
          this.isManualLogout = false;
          this.logger.info('Reconexão automática ignorada por logout manual.');
          return;
        }

        if (shouldResetSession) {
          await this.clearSession('Sessão inválida ou expirada. Limpando autenticação persistida.');
        }

        this.scheduleReconnect({
          resetSession: shouldResetSession
        });
      }
    });
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  scheduleReconnect({ resetSession = false } = {}) {
    if (this.reconnectTimer || this.isCleaningUp) {
      return;
    }

    const delayMs = Math.min(2000 * Math.max(this.reconnectAttempts + 1, 1), 30000);
    this.reconnectAttempts += 1;

    this.logger.info(
      { delayMs, attempt: this.reconnectAttempts, resetSession },
      'Reconexão agendada.'
    );

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;

      try {
        if (resetSession) {
          await this.clearSession('Limpando sessão antes da reconexão.');
        }

        await this.init(true);
      } catch (error) {
        this.logger.error({ err: error }, 'Falha ao reconectar com o WhatsApp.');
        this.scheduleReconnect();
      }
    }, delayMs);
  }

  async cleanupSocket() {
    this.isCleaningUp = true;
    this.clearReconnectTimer();

    if (this.socket) {
      try {
        this.socket.ev.removeAllListeners();

        if (this.socket.ws && typeof this.socket.ws.close === 'function') {
          this.socket.ws.close();
        }
      } catch (error) {
        this.logger.warn({ err: error }, 'Falha ao encerrar socket anterior.');
      } finally {
        this.socket = null;
      }
    }

    this.isCleaningUp = false;
  }

  async clearSession(logMessage = 'Limpando sessão persistida.') {
    this.logger.warn(logMessage);
    this.lastQr = null;

    if (this.authStore) {
      await this.authStore.clear();
      this.authStore = null;
      return;
    }

    await WhatsAppSession.deleteOne({ sessionName: this.sessionName });
  }

  getStatus() {
    const hasQr = Boolean(this.getQr());

    return {
      success: true,
      status: this.status,
      hasQr,
      sessionName: this.sessionName
    };
  }

  getQr() {
    if (!this.lastQr) {
      return null;
    }

    if (Date.now() > this.lastQr.expiresAt) {
      this.lastQr = null;
      return null;
    }

    return {
      qr: this.lastQr.value,
      generatedAt: this.lastQr.generatedAt,
      expiresInMs: this.lastQr.expiresAt - Date.now()
    };
  }

  async logout() {
    this.clearReconnectTimer();
    this.isManualLogout = true;

    if (this.socket) {
      try {
        await this.socket.logout();
      } catch (error) {
        this.logger.warn({ err: error }, 'Falha ao executar logout remoto. Limpando estado local.');
      }
    }

    await this.cleanupSocket();
    await this.clearSession('Logout solicitado. Removendo sessão persistida.');

    this.status = 'disconnected';
    await this.init(true);
  }

  async reconnect() {
    this.logger.info('Reconexão manual solicitada.');
    this.reconnectAttempts = 0;
    await this.init(true);
    return this.getStatus();
  }

  async getProfilePhotoByPhone(phone, options = {}) {
    const timeoutMs = Number(options.timeoutMs) || env.PHOTO_TIMEOUT_MS;
    const retryIntervalMs = Number(options.retryIntervalMs) || env.PHOTO_RETRY_INTERVAL_MS;

    if (this.status !== 'ready' || !this.socket) {
      throw new HttpError(503, 'A conexão com o WhatsApp não está pronta.');
    }

    const { phone: normalizedPhone, jid } = normalizePhone(phone);
    const startedAt = Date.now();
    let attempts = 0;

    while (Date.now() - startedAt < timeoutMs) {
      attempts += 1;

      try {
        const [result] = await this.socket.onWhatsApp(jid);

        if (!result?.exists) {
          throw new HttpError(404, 'Número não encontrado no WhatsApp.');
        }

        const photoUrl = await this.socket.profilePictureUrl(jid, 'image');

        if (photoUrl) {
          return {
            success: true,
            phone: normalizedPhone,
            photoUrl,
            attempts
          };
        }
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 404) {
          throw error;
        }

        this.logger.debug(
          { err: error, phone: normalizedPhone, attempts },
          'Tentativa de obter foto de perfil sem sucesso.'
        );
      }

      await delay(retryIntervalMs);
    }

    return {
      success: false,
      phone: normalizedPhone,
      photoUrl: null,
      message: 'Foto não encontrada dentro do tempo limite',
      attempts
    };
  }
}

module.exports = new WhatsAppService();
