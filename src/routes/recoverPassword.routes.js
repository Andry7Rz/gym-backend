const { Router } = require('express');
const { recoverPassword } = require('../controllers/recoverPassword.controller');

const router = Router();

// Ruta pública: el usuario no tiene token porque olvidó su contraseña
router.post('/recover-password', recoverPassword);

module.exports = router;
