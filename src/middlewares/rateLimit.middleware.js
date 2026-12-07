const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const config = require('../config/rateLimit.config');

const buildLimiter = ({ windowMs, limit }, options = {}) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, next, opts) => {
      const resetTime = req.rateLimit && req.rateLimit.resetTime;
      const retryAfterSeconds = resetTime
        ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
        : Math.ceil(opts.windowMs / 1000);
      res.status(429).json({
        error: 'Demasiadas solicitudes. Intenta nuevamente más tarde.',
        retryAfterSeconds,
      });
    },
    ...options,
  });

// Límite general para toda la API (excepto health check)
const globalLimiter = buildLimiter(config.global, {
  skip: (req) => req.path === '/health',
});

// Login / registro: los logins exitosos no cuentan
const authLimiter = buildLimiter(config.auth, { skipSuccessfulRequests: true });

// Recuperación de contraseña: evita spam de correos
const recoverPasswordLimiter = buildLimiter(config.recoverPassword);

// Cambio de contraseña autenticado: evita fuerza bruta de la contraseña actual (por usuario)
const passwordChangeLimiter = buildLimiter(config.passwordChange, {
  keyGenerator: (req) => (req.user ? `user:${req.user.id}` : ipKeyGenerator(req.ip)),
});

// Asistente IA: por usuario autenticado, o por IP si no hay usuario
const aiLimiter = buildLimiter(config.ai, {
  keyGenerator: (req) => (req.user ? `user:${req.user.id}` : ipKeyGenerator(req.ip)),
});

module.exports = { globalLimiter, authLimiter, recoverPasswordLimiter, passwordChangeLimiter, aiLimiter };
