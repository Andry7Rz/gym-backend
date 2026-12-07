const { Router } = require('express');
const { recoverPassword } = require('../controllers/recoverPassword.controller');
const { recoverPasswordLimiter } = require('../middlewares/rateLimit.middleware');

const router = Router();

// Ruta pública: el usuario no tiene token porque olvidó su contraseña
router.post('/recover-password', recoverPasswordLimiter, recoverPassword);

module.exports = router;
