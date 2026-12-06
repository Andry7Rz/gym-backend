const { Router } = require('express');
const { register, login, changePassword } = require('../controllers/auth.controller');
const { verifyToken } = require('../middlewares/auth.middleware');

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.patch('/change-password', verifyToken, changePassword);

module.exports = router;
