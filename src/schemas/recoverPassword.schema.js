const { z } = require('zod');

const recoverPasswordSchema = z.object({
  email: z
    .string({ error: 'El email es obligatorio' })
    .trim()
    .toLowerCase()
    .min(1, 'El email es obligatorio')
    .max(40, 'El email no puede superar 40 caracteres')
    .email('Formato de email inválido'),
});

module.exports = { recoverPasswordSchema };
