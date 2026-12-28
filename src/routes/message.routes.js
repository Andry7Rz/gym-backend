const { Router } = require('express');
const {
  getConversations,
  getMessageHistory,
  sendMessage,
} = require('../controllers/message.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const router = Router();

router.get('/conversations', verifyToken, authorizeRoles('CLI', 'TRN', 'ADM'), getConversations);
router.get('/:otherUserId', verifyToken, authorizeRoles('CLI', 'TRN', 'ADM'), getMessageHistory);
router.post('/:otherUserId', verifyToken, authorizeRoles('CLI', 'TRN', 'ADM'), sendMessage);

module.exports = router;
