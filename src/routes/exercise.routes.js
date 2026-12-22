const { Router } = require('express');
const { getExercises, getExerciseById, createExercise, updateExercise, deleteExercise } = require('../controllers/exercise.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const { cacheMiddleware, invalidateCacheMiddleware } = require('../middlewares/cache.middleware');

const router = Router();

router.get('/', verifyToken, cacheMiddleware({ prefix: 'exercises', ttlSeconds: 900, scope: 'global' }), getExercises);
router.get('/:id', verifyToken, getExerciseById);
router.post('/', verifyToken, authorizeRoles('ADM', 'TRN'), invalidateCacheMiddleware('exercises'), createExercise);
router.put('/:id', verifyToken, authorizeRoles('ADM', 'TRN'), invalidateCacheMiddleware('exercises'), updateExercise);
router.delete('/:id', verifyToken, authorizeRoles('ADM', 'TRN'), invalidateCacheMiddleware('exercises'), deleteExercise);

module.exports = router;