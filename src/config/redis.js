const { createClient } = require('redis');

const redisClient = createClient({ url: process.env.REDIS_URL });

redisClient.on('error', (err) => {
  console.error('[Redis] Error:', err.message);
});

const connectRedis = async () => {
  try {
    await redisClient.connect();
    console.log('[Redis] Conectado');
  } catch (err) {
    console.error('[Redis] No se pudo conectar, se continuará sin caché:', err.message);
  }
};

const invalidateCache = async (pattern) => {
  if (!redisClient.isReady) return;
  try {
    const keys = await redisClient.keys(pattern);
    if (keys.length > 0) {
      await redisClient.del(keys);
    }
  } catch (err) {
    console.error('[Redis] Error al invalidar caché:', err.message);
  }
};

module.exports = { redisClient, connectRedis, invalidateCache };
