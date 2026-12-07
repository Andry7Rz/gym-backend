const { Router } = require('express');
const {
  createSubscription,
  getTrainerSummary,
  getMySubscription,
} = require('../controllers/subscription.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const { cacheMiddleware, invalidateCacheMiddleware } = require('../middlewares/cache.middleware');

const router = Router();

router.post('/',                 verifyToken, authorizeRoles('TRN', 'ADM'), invalidateCacheMiddleware('subscriptions'), createSubscription);
router.get('/trainer/summary',   verifyToken, authorizeRoles('TRN'), cacheMiddleware({ prefix: 'subscriptions', ttlSeconds: 60, scope: 'user' }), getTrainerSummary);
router.get('/me',                verifyToken, authorizeRoles('CLI'), cacheMiddleware({ prefix: 'subscriptions', ttlSeconds: 60, scope: 'user' }), getMySubscription);

module.exports = router;
