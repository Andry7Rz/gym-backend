const { Router } = require('express');
const {
  changeMyPassword,
  getUsers,
  getUserById,
  updateUserStatus,
  updateUserRole,
} = require('../controllers/user.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');
const { passwordChangeLimiter } = require('../middlewares/rateLimit.middleware');

const router = Router();

router.patch('/me/password', verifyToken, passwordChangeLimiter, changeMyPassword);
router.get('/', verifyToken, authorizeRoles('ADM'), getUsers);
router.get('/:id', verifyToken, authorizeRoles('ADM'), getUserById);
router.patch('/:id/status', verifyToken, authorizeRoles('ADM'), updateUserStatus);
router.patch('/:id/role', verifyToken, authorizeRoles('ADM'), updateUserRole);

module.exports = router;
