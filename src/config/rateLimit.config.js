const toInt = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

const windowMs = toInt(process.env.RATE_LIMIT_WINDOW_MINUTES, 15) * 60 * 1000;

module.exports = {
  global: { windowMs, limit: toInt(process.env.RATE_LIMIT_GLOBAL_MAX, 100) },
  auth: { windowMs, limit: toInt(process.env.RATE_LIMIT_AUTH_MAX, 10) },
  recoverPassword: { windowMs, limit: toInt(process.env.RATE_LIMIT_RECOVER_MAX, 5) },
  passwordChange: { windowMs, limit: toInt(process.env.RATE_LIMIT_PASSWORD_CHANGE_MAX, 5) },
  ai: { windowMs, limit: toInt(process.env.RATE_LIMIT_AI_MAX, 20) },
};
