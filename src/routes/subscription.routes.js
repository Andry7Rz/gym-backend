const { Router } = require('express');
const {
  createSubscription,
  getTrainerSummary,
  getMySubscription,
} = require('../controllers/subscription.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const router = Router();

router.post('/',                 verifyToken, authorizeRoles('TRN', 'ADM'), createSubscription);
router.get('/trainer/summary',   verifyToken, authorizeRoles('TRN'), getTrainerSummary);
router.get('/me',                verifyToken, authorizeRoles('CLI'), getMySubscription);

module.exports = router;
