const { Router } = require('express');
const { getClientSummary } = require('../controllers/analytics.controller');
const { verifyToken } = require('../middlewares/auth.middleware');

const { cacheMiddleware } = require('../middlewares/cache.middleware');

const router = Router();

router.get('/client/:clientId/summary', verifyToken, cacheMiddleware({ prefix: 'analytics', ttlSeconds: 180, scope: 'param' }), getClientSummary);

module.exports = router;
