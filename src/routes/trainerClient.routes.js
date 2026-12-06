const { Router } = require('express');
const {
  createTrainerClient,
  getMyClients,
  requestTrainer,
  getPendingRequests,
  updateRequestStatus,
} = require('../controllers/trainerClient.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const router = Router();

router.post('/',          verifyToken, authorizeRoles('TRN', 'ADM'), createTrainerClient);
router.get('/my-clients', verifyToken, authorizeRoles('TRN', 'ADM'), getMyClients);
router.post('/request',   verifyToken, authorizeRoles('CLI'), requestTrainer);
router.get('/pending',    verifyToken, authorizeRoles('TRN'), getPendingRequests);
router.patch('/:clientId/status', verifyToken, authorizeRoles('TRN'), updateRequestStatus);

module.exports = router;
