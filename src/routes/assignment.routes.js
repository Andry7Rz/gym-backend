const { Router } = require('express');
const {
  createAssignment,
  getActiveAssignmentByClient,
} = require('../controllers/assignment.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const { cacheMiddleware, invalidateCacheMiddleware } = require('../middlewares/cache.middleware');

const router = Router();

router.get('/client/:clientId/active', verifyToken, cacheMiddleware({ prefix: 'assignments', ttlSeconds: 180, scope: 'param' }), getActiveAssignmentByClient);
router.post('/', verifyToken, authorizeRoles('ADM', 'TRN'), invalidateCacheMiddleware(['assignments', 'routines', 'analytics']), createAssignment);

module.exports = router;
