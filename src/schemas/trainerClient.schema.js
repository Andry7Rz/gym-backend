const { z } = require('zod');

// POST /api/trainer-client  (TRN, ADM)
// - TRN: trainer_id se toma de req.user.id, ignorar del body
// - ADM: debe enviar trainer_id en body; el controller valida que sea TRN
const createTrainerClientSchema = z.object({
  trainer_id: z.coerce.number().int().positive().optional(),
  client_id:  z.coerce.number().int().positive('client_id es requerido'),
});

module.exports = { createTrainerClientSchema };
