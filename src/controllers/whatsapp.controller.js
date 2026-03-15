const whatsappService = require('../services/whatsapp.service');
const HttpError = require('../utils/httpError');

const getQr = async (req, res, next) => {
  try {
    const status = whatsappService.getStatus();
    const qrData = whatsappService.getQr();

    if (status.status === 'ready' || status.status === 'authenticated') {
      return res.json({
        success: true,
        status: 'ready',
        message: 'Sessão já autenticada'
      });
    }

    if (qrData) {
      return res.json({
        success: true,
        status: 'qr_pending',
        qr: qrData.qr,
        generatedAt: qrData.generatedAt,
        expiresInMs: qrData.expiresInMs
      });
    }

    return res.json({
      success: true,
      status: status.status,
      message: 'QR Code ainda não disponível'
    });
  } catch (error) {
    next(error);
  }
};

const getQrImage = async (req, res, next) => {
  try {
    const status = whatsappService.getStatus();
    const qrData = whatsappService.getQr();

    if (status.status === 'ready' || status.status === 'authenticated') {
      return res.status(409).json({
        success: false,
        message: 'Sessão já autenticada. Não há QR pendente.',
        data: {
          status: 'ready'
        }
      });
    }

    if (!qrData) {
      return res.status(404).json({
        success: false,
        message: 'QR Code ainda não disponível.',
        data: {
          status: status.status
        }
      });
    }

    const base64 = qrData.qr.replace(/^data:image\/png;base64,/, '');
    const buffer = Buffer.from(base64, 'base64');

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-QR-Generated-At', qrData.generatedAt);
    res.setHeader('X-QR-Expires-In-Ms', String(qrData.expiresInMs));
    return res.send(buffer);
  } catch (error) {
    return next(error);
  }
};

const getStatus = async (req, res, next) => {
  try {
    res.json(whatsappService.getStatus());
  } catch (error) {
    next(error);
  }
};

const logout = async (req, res, next) => {
  try {
    await whatsappService.logout();

    res.json({
      success: true,
      message: 'Logout realizado com sucesso. Um novo QR será gerado automaticamente.',
      data: whatsappService.getStatus()
    });
  } catch (error) {
    next(error);
  }
};

const reconnect = async (req, res, next) => {
  try {
    const data = await whatsappService.reconnect();

    res.json({
      success: true,
      message: 'Reconexão solicitada com sucesso.',
      data
    });
  } catch (error) {
    next(error);
  }
};

const getProfilePhoto = async (req, res, next) => {
  try {
    const data = await whatsappService.getProfilePhotoByPhone(req.params.phone, {
      timeoutMs: req.query.timeoutMs,
      retryIntervalMs: req.query.retryIntervalMs
    });

    res.json(data);
  } catch (error) {
    if (error instanceof HttpError) {
      return next(error);
    }

    return next(new HttpError(500, 'Falha ao consultar a foto de perfil.', error.message));
  }
};

module.exports = {
  getQr,
  getQrImage,
  getStatus,
  logout,
  reconnect,
  getProfilePhoto
};
