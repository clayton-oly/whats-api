const HttpError = require('./httpError');

const normalizePhone = (input) => {
  const digits = String(input || '').replace(/\D/g, '');

  if (!digits) {
    throw new HttpError(400, 'Telefone inválido.');
  }

  let normalized = digits;

  if (normalized.startsWith('00')) {
    normalized = normalized.slice(2);
  }

  if (normalized.length === 10 || normalized.length === 11) {
    normalized = `55${normalized}`;
  }

  if (!/^\d{12,15}$/.test(normalized)) {
    throw new HttpError(400, 'Telefone inválido. Informe um número no padrão brasileiro com DDI.');
  }

  return {
    phone: normalized,
    jid: `${normalized}@s.whatsapp.net`
  };
};

module.exports = {
  normalizePhone
};
