const { Router } = require('express');
const {
  consultAi,
  getAiHistory,
  clearAiHistory,
  generateStructuredRoutine,
} = require('../controllers/ai.controller');
const { verifyToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');
const { aiLimiter } = require('../middlewares/rateLimit.middleware');

const router = Router();

router.get('/history', verifyToken, getAiHistory);
router.delete('/history', verifyToken, clearAiHistory);
router.post('/consult', verifyToken, aiLimiter, authorizeRoles('ADM', 'TRN', 'CLI'), consultAi);
router.post(
  '/generate-routine',
  verifyToken,
  aiLimiter,
  authorizeRoles('ADM', 'TRN', 'CLI'),
  generateStructuredRoutine
);

module.exports = router;
