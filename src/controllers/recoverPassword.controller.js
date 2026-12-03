const crypto = require('crypto');
const prisma = require('../config/prisma');
const { recoverPasswordSchema } = require('../schemas/recoverPassword.schema');
const { sendNewPasswordEmail } = require('../utils/mailer');

const generatePassword = (length = 8) => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let password = '';
  for (let i = 0; i < length; i++) {
    password += chars[crypto.randomInt(chars.length)];
  }
  return password;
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

    const user = await prisma.users.findUnique({ where: { email } });
    if (!user) {
      return res.status(404).json({ error: 'El email no existe' });
    }

    const previousPassword = user.password_hash;
    const newPassword = generatePassword();

    // Sin encriptar
    await prisma.users.update({
      where: { id: user.id },
      data: { password_hash: newPassword, updated_at: new Date() },
    });

    try {
      await sendNewPasswordEmail(user.email, user.first_name, newPassword);
    } catch (mailError) {
      // Si el correo falla, se restaura la contraseña anterior
      await prisma.users.update({
        where: { id: user.id },
        data: { password_hash: previousPassword },
      });
      return res.status(500).json({ error: 'No se pudo enviar el correo. Intente más tarde' });
    }

    const response = { message: 'Nueva contraseña enviada al correo' };
    //devuelve la contraseña para que Postman la guarde.
    if (process.env.DEV_RETURN_PASSWORD === 'true' && process.env.NODE_ENV !== 'production') {
      response.dev_new_password = newPassword;
    }
    res.status(200).json(response);
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'El email no existe' });
    }
    res.status(500).json({ error: 'Error al recuperar la contraseña' });
  }
};

module.exports = { recoverPassword };
