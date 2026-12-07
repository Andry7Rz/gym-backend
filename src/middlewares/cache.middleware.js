const { getCache, setCache, invalidateByPrefix } = require('../config/redis');

const buildKey = (prefix, scope, req) => {
  switch (scope) {
    case 'user':
      return `cache:${prefix}:u${req.user && req.user.id}:${req.originalUrl}`;
    case 'param':
      // Se añade el usuario para que el anti-IDOR del controlador nunca se salte por un HIT ajeno
      return `cache:${prefix}:p${req.params.clientId || req.params.id}:u${req.user && req.user.id}:${req.originalUrl}`;
    default:
      return `cache:${prefix}:${req.originalUrl}`;
  }
};

const cacheMiddleware = ({ prefix, ttlSeconds, scope = 'global' }) => {
  return async (req, res, next) => {
    if (req.method !== 'GET') return next();

    try {
      const key = buildKey(prefix, scope, req);
      const cached = await getCache(key);

      if (cached !== null) {
        try {
          const body = JSON.parse(cached);
          res.set('X-Cache', 'HIT');
          res.set('X-Cache-TTL', String(ttlSeconds));
          return res.status(200).json(body);
        } catch (e) {
          // entrada corrupta: se ignora y se recalcula
        }
      }

      res.set('X-Cache', 'MISS');
      const originalJson = res.json.bind(res);
      res.json = (body) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            setCache(key, JSON.stringify(body), ttlSeconds); // sin await: no retrasa la respuesta
          } catch (e) {
            // fail-open
          }
        }
        return originalJson(body);
      };
    } catch (err) {
      // fail-open: ante cualquier fallo se sirve sin caché
    }
    next();
  };
};

const invalidateCacheMiddleware = (prefixes) => {
  const list = Array.isArray(prefixes) ? prefixes : [prefixes];
  return (req, res, next) => {
    res.on('finish', () => {
      if (
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
        res.statusCode >= 200 &&
        res.statusCode < 300
      ) {
        Promise.all(list.map((p) => invalidateByPrefix(p))).catch(() => {});
      }
    });
    next();
  };
};

module.exports = { cacheMiddleware, invalidateCacheMiddleware };
