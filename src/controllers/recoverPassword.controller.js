const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const prisma = require('../config/prisma');
const { recoverPasswordSchema } = require('../schemas/recoverPassword.schema');
const { sendNewPasswordEmail } = require('../utils/mailer');

const generatePassword = (length = 12) => {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%*-_+';
  const all = upper + lower + digits + symbols;

  const chars = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];

  for (let i = chars.length; i < length; i++) {
    chars.push(all[crypto.randomInt(all.length)]);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
};

// POST /api/auth/recover-password
const recoverPassword = async (req, res) => {
  try {
    const validation = recoverPasswordSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => i.message),
      });
    }
    const { email } = validation.data;

    const user = await prisma.users.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
    if (!user) {
      return res.status(404).json({ error: 'El email no existe' });
    }
    if (user.profile_status !== 'ACTIVE') {
      return res.status(403).json({ error: 'La cuenta no está activa' });
    }

    const previousPassword = user.password_hash;
    const previousUpdatedAt = user.updated_at;
    const newPassword = generatePassword();
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await prisma.users.update({
      where: { id: user.id },
      data: { password_hash: hashedPassword, updated_at: new Date() },
    });

    try {
      await sendNewPasswordEmail(user.email, user.first_name, newPassword);
    } catch (mailError) {
      console.error('Error enviando correo de recuperación:', mailError.message);
      // Si el correo falla, se restaura la contraseña y fecha anteriores
      try {
        await prisma.users.update({
          where: { id: user.id },
          data: { password_hash: previousPassword, updated_at: previousUpdatedAt },
        });
      } catch (rollbackError) {
        console.error('Error al restaurar contraseña previa:', rollbackError.message);
      }
      return res.status(500).json({ error: 'No se pudo enviar el correo. Intente más tarde' });
    }

    const response = { message: 'Nueva contraseña enviada al correo' };
    // Devuelve la contraseña solo en desarrollo para pruebas en Postman
    if (process.env.DEV_RETURN_PASSWORD === 'true' && process.env.NODE_ENV !== 'production') {
      response.dev_new_password = newPassword;
    }
    res.status(200).json(response);
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'El email no existe' });
    }
    console.error('Error en recoverPassword:', error.message);
    res.status(500).json({ error: 'Error al recuperar la contraseña' });
  }
};

module.exports = { recoverPassword };
