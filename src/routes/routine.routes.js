const { Router } = require('express');
const {
  createRoutine,
  getMyRoutines,
  getPublicRoutines,
  activateRoutine,
  updateRoutine,
  updateRoutineVisibility,
  deleteRoutine,
  cloneRoutine,
  getRoutines,
  getRoutineById,
} = require('../controllers/routine.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');
const { cacheMiddleware, invalidateCacheMiddleware } = require('../middlewares/cache.middleware');

const router = Router();

router.get('/my-routines', verifyToken, authorizeRoles('CLI'), getMyRoutines);
router.get('/public', verifyToken, authorizeRoles('CLI', 'TRN', 'ADM'), getPublicRoutines);
router.get('/', verifyToken, cacheMiddleware({ prefix: 'routines', ttlSeconds: 300, scope: 'user' }), getRoutines);
router.get('/:id', verifyToken, cacheMiddleware({ prefix: 'routines', ttlSeconds: 300, scope: 'global' }), getRoutineById);

router.post('/', verifyToken, authorizeRoles('ADM', 'TRN', 'CLI'), invalidateCacheMiddleware(['routines', 'assignments']), createRoutine);
router.put('/:id', verifyToken, authorizeRoles('ADM', 'TRN', 'CLI'), invalidateCacheMiddleware(['routines', 'assignments']), updateRoutine);
router.patch('/:id/visibility', verifyToken, authorizeRoles('TRN', 'ADM'), invalidateCacheMiddleware(['routines', 'assignments']), updateRoutineVisibility);
router.delete('/:id', verifyToken, authorizeRoles('ADM', 'TRN', 'CLI'), invalidateCacheMiddleware(['routines', 'assignments']), deleteRoutine);
router.patch('/:id/activate', verifyToken, authorizeRoles('CLI'), invalidateCacheMiddleware(['routines', 'assignments']), activateRoutine);
router.post('/:id/clone', verifyToken, authorizeRoles('CLI', 'TRN', 'ADM'), invalidateCacheMiddleware(['routines', 'assignments']), cloneRoutine);

module.exports = router;
