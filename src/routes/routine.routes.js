const { Router } = require('express');
const { createRoutine, getRoutines, getRoutineById } = require('../controllers/routine.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const { cacheMiddleware, invalidateCacheMiddleware } = require('../middlewares/cache.middleware');

const router = Router();

router.get('/', verifyToken, cacheMiddleware({ prefix: 'routines', ttlSeconds: 300, scope: 'global' }), getRoutines);
router.get('/:id', verifyToken, cacheMiddleware({ prefix: 'routines', ttlSeconds: 300, scope: 'global' }), getRoutineById);
router.post('/', verifyToken, authorizeRoles('ADM', 'TRN'), invalidateCacheMiddleware(['routines', 'assignments']), createRoutine);

module.exports = router;
