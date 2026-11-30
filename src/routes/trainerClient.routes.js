const { Router } = require('express');
const { createTrainerClient, getMyClients } = require('../controllers/trainerClient.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const router = Router();

router.post('/',          verifyToken, authorizeRoles('TRN', 'ADM'), createTrainerClient);
router.get('/my-clients', verifyToken, authorizeRoles('TRN', 'ADM'), getMyClients);

module.exports = router;
