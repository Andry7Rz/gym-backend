const { Router } = require('express');
const {
  createSession,
  getClientSessions,
  reviewSession,
} = require('../controllers/session.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const { invalidateCacheMiddleware } = require('../middlewares/cache.middleware');

const router = Router();

router.post('/', verifyToken, authorizeRoles('CLI'), invalidateCacheMiddleware('analytics'), createSession);
router.get('/client/:clientId', verifyToken, getClientSessions);
router.patch('/:sessionId/review', verifyToken, authorizeRoles('TRN'), reviewSession);

module.exports = router;
