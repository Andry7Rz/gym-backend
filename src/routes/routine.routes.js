const { Router } = require('express');
const { createRoutine, getRoutines, getRoutineById } = require('../controllers/routine.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');
const { cacheMiddleware, CACHE_CONFIG_LONG } = require('../middlewares/cache.middleware');

const router = Router();

router.get('/', verifyToken, cacheMiddleware(CACHE_CONFIG_LONG), getRoutines);
router.get('/:id', verifyToken, cacheMiddleware(CACHE_CONFIG_LONG), getRoutineById);
router.post('/', verifyToken, authorizeRoles('ADM', 'TRN'), createRoutine);

module.exports = router;
