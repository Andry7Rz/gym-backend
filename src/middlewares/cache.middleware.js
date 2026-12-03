const { redisClient } = require('../config/redis');

const CACHE_CONFIG_LONG = { ttl: 3, prefix: 'cache:catalog', perUser: false };
const CACHE_CONFIG_SHORT = { ttl: 5, prefix: 'cache:dynamic', perUser: true };

const buildKey = (req, config) => {
  const url = new URL(req.originalUrl, 'http://localhost');
  url.searchParams.delete('refresh');
  const cleanUrl = url.pathname + url.search;
  const userPart = config.perUser && req.user ? `:${req.user.id}` : '';
  return `${config.prefix}${userPart}:${cleanUrl}`;
};

const cacheMiddleware = (config) => async (req, res, next) => {
  res.set('X-Cache-TTL', String(config.ttl));

  if (!redisClient.isReady) return next();

  const key = buildKey(req, config);
  const refresh = req.query.refresh === 'true';

  try {
    if (!refresh) {
      const cached = await redisClient.get(key);
      if (cached) {
        res.set('X-Cache', 'HIT');
        return res.status(200).json(JSON.parse(cached));
      }
    }
  } catch (err) {
    console.error('[Redis] Error al leer caché:', err.message);
    return next();
  }

  res.set('X-Cache', refresh ? 'REFRESH' : 'MISS');

  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 200 && res.statusCode < 300 && redisClient.isReady) {
      redisClient
        .set(key, JSON.stringify(body), { EX: config.ttl })
        .catch((err) => console.error('[Redis] Error al guardar caché:', err.message));
    }
    return originalJson(body);
  };

  next();
};

module.exports = { cacheMiddleware, CACHE_CONFIG_LONG, CACHE_CONFIG_SHORT };
