const nodemailer = require('nodemailer');

const escapeHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const createTransporter = () => {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    throw new Error('Configuración SMTP incompleta (SMTP_HOST, SMTP_USER, SMTP_PASS)');
  }

  const port = Number(SMTP_PORT) || 587;
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });
};

const sendNewPasswordEmail = async (to, firstName, newPassword) => {
  const transporter = createTransporter();
  const safeName = escapeHtml(firstName);
  const safePassword = escapeHtml(newPassword);

  return transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject: 'Recuperación de contraseña - Gym',
    text: `Hola ${firstName}, tu nueva contraseña temporal es: ${newPassword}`,
    html: `<p>Hola <b>${safeName}</b>,</p><p>Tu nueva contraseña temporal es: <b>${safePassword}</b></p>`,
  });
};

module.exports = { sendNewPasswordEmail };
