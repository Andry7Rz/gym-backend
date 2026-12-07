const Redis = require('ioredis');

const RedisClient = Redis.Redis || Redis;

let client = null;
let lastWarn = 0;

const warn = (msg) => {
  // Evita inundar la consola: un warning cada 30 s como máximo
  const now = Date.now();
  if (now - lastWarn > 30000) {
    lastWarn = now;
    console.warn(`[redis] ${msg}`);
  }
};

if (!process.env.REDIS_URL || process.env.REDIS_URL.trim() === '') {
  console.warn('[redis] REDIS_URL no definida: caché deshabilitado (fail-open)');
} else {
  try {
    const url = process.env.REDIS_URL.trim();
    client = new RedisClient(url, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 5000,
      // rediss:// activa TLS (Upstash / Redis Cloud)
      ...(url.startsWith('rediss://') ? { tls: {} } : {}),
      // Reintentos con backoff acotado; no bloquean las peticiones (offline queue desactivada)
      retryStrategy: (times) => Math.min(times * 500, 10000),
    });
    client.on('error', (err) => warn(`error de conexión: ${err.message} (se continúa sin caché)`));
    client.on('ready', () => console.log('[redis] conectado'));
  } catch (err) {
    client = null;
    console.warn(`[redis] no se pudo inicializar: ${err.message} (caché deshabilitado)`);
  }
}

const isReady = () => client !== null && client.status === 'ready';

const getCache = async (key) => {
  if (!isReady()) return null;
  try {
    return await client.get(key);
  } catch (err) {
    warn(`getCache falló: ${err.message}`);
    return null;
  }
};

const setCache = async (key, value, ttlSeconds) => {
  if (!isReady()) return;
  try {
    await client.set(key, value, 'EX', ttlSeconds);
  } catch (err) {
    warn(`setCache falló: ${err.message}`);
  }
};

// Elimina claves `cache:<prefix>:*` con SCAN (no bloqueante)
const invalidateByPrefix = async (prefix) => {
  if (!isReady()) return;
  try {
    let cursor = '0';
    do {
      const [next, keys] = await client.scan(cursor, 'MATCH', `cache:${prefix}:*`, 'COUNT', 100);
      cursor = next;
      if (keys.length > 0) await client.del(...keys);
    } while (cursor !== '0');
  } catch (err) {
    warn(`invalidateByPrefix falló: ${err.message}`);
  }
};

module.exports = { redis: client, getCache, setCache, invalidateByPrefix };
