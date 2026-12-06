const { z } = require('zod');

const clientIdParamSchema = z.object({
  clientId: z.coerce.number().int().positive('clientId inválido'),
});

module.exports = { clientIdParamSchema };
