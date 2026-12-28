const { Router } = require('express');
const {
  listTrainers,
  getTrainerPublicProfile,
  requestTrainerById,
  unlinkFromTrainer,
  getMyClientsOverview,
  getMyActivity,
  updateClientNotes,
} = require('../controllers/trainer.controller');
const {
  updateRequestStatus,
  unlinkTrainerClient,
} = require('../controllers/trainerClient.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const router = Router();

// Gestión del entrenador (declaradas antes de /:trainerId para evitar colisión con "me")
router.get('/me/activity', verifyToken, authorizeRoles('TRN'), getMyActivity);
router.get('/me/clients', verifyToken, authorizeRoles('TRN'), getMyClientsOverview);
router.patch('/me/clients/:clientId/notes', verifyToken, authorizeRoles('TRN'), updateClientNotes);
router.patch('/me/clients/:clientId/status', verifyToken, authorizeRoles('TRN'), updateRequestStatus);
router.delete(
  '/me/clients/:userId',
  verifyToken,
  authorizeRoles('TRN'),
  unlinkTrainerClient
);

// Directorio y perfil público
router.get('/', verifyToken, authorizeRoles('CLI', 'TRN', 'ADM'), listTrainers);
router.get('/:trainerId', verifyToken, authorizeRoles('CLI', 'TRN', 'ADM'), getTrainerPublicProfile);

// Flujos de vinculación desde el directorio (CLI)
router.post('/:trainerId/request', verifyToken, authorizeRoles('CLI'), requestTrainerById);
router.delete('/:trainerId/link', verifyToken, authorizeRoles('CLI'), unlinkFromTrainer);

module.exports = router;
