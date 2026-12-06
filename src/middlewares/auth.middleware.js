const jwt = require('jsonwebtoken');
const prisma = require('../config/prisma');

const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  // 1. Verificar que venga la cabecera con formato "Bearer <token>"
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Acceso denegado. Token no proporcionado.' });
  }

  const token = authHeader.split(' ')[1];

  let decoded;
  try {
    // 2. Verificar validez y expiración del token
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    return res.status(401).json({ error: 'Token inválido o expirado.' });
  }

  try {
    // 3. Verificar que el usuario exista y siga activo
    const user = await prisma.users.findUnique({
      where: { id: decoded.id },
      select: { id: true, profile_status: true },
    });
    if (!user || user.profile_status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Cuenta inexistente o inactiva.' });
    }

    req.user = decoded; // { id, email, role_code, iat, exp }
    next();
  } catch (error) {
    return res.status(500).json({ error: 'Error al verificar la cuenta.' });
  }
};

module.exports = { verifyToken };
