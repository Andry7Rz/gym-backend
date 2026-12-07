const { Router } = require('express');
const { createHistory, getHistoryByClient } = require('../controllers/history.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const { cacheMiddleware, invalidateCacheMiddleware } = require('../middlewares/cache.middleware');

const router = Router();

router.get('/client/:clientId', verifyToken, cacheMiddleware({ prefix: 'history', ttlSeconds: 120, scope: 'param' }), getHistoryByClient);
router.post('/', verifyToken, authorizeRoles('ADM', 'TRN', 'CLI'), invalidateCacheMiddleware('history'), createHistory);

module.exports = router;
