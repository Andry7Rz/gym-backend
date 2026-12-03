const { Router } = require('express');
const { getExercises, createExercise, updateExercise, deleteExercise } = require('../controllers/exercise.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');
const { cacheMiddleware, CACHE_CONFIG_LONG } = require('../middlewares/cache.middleware');

const router = Router();

router.get('/', verifyToken, cacheMiddleware(CACHE_CONFIG_LONG), getExercises);
router.post('/', verifyToken, authorizeRoles('ADM', 'TRN'), createExercise);
router.put('/:id', verifyToken, authorizeRoles('ADM', 'TRN'), updateExercise);
router.delete('/:id', verifyToken, authorizeRoles('ADM', 'TRN'), deleteExercise);

module.exports = router;