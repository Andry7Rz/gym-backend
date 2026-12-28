const { Router } = require('express');
const {
  createTrainerProfile,
  createClientProfile,
  getMyProfile,
  updateMyProfile,
} = require('../controllers/profile.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const router = Router();

router.post('/trainer', verifyToken, authorizeRoles('TRN'), createTrainerProfile);
router.post('/client',  verifyToken, authorizeRoles('CLI'), createClientProfile);
router.get('/me',       verifyToken, getMyProfile);
router.patch('/me',     verifyToken, updateMyProfile);

module.exports = router;
