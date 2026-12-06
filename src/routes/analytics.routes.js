const { Router } = require('express');
const { getClientSummary } = require('../controllers/analytics.controller');
const { verifyToken } = require('../middlewares/auth.middleware');

const router = Router();

router.get('/client/:clientId/summary', verifyToken, getClientSummary);

module.exports = router;
