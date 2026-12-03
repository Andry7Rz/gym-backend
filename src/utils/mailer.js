const nodemailer = require('nodemailer');

const createTransporter = () =>
  nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

const sendNewPasswordEmail = async (to, firstName, newPassword) => {
  const transporter = createTransporter();
  return transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject: 'Recuperación de contraseña - Gym',
    text: `Hola ${firstName}, tu nueva contraseña es: ${newPassword}`,
    html: `<p>Hola <b>${firstName}</b>,</p><p>Tu nueva contraseña es: <b>${newPassword}</b></p>`,
  });
};

module.exports = { sendNewPasswordEmail };
