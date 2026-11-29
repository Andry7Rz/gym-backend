const { Router } = require('express');
const { consultAi, getAiHistory } = require('../controllers/ai.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');

const router = Router();

router.get('/history', verifyToken, getAiHistory);
router.post('/consult', verifyToken, authorizeRoles('ADM', 'TRN', 'CLI'), consultAi);

module.exports = router;
