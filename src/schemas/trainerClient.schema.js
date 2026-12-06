const { z } = require('zod');

// POST /api/trainer-client  (TRN, ADM)
// - TRN: trainer_id se toma de req.user.id, ignorar del body
// - ADM: debe enviar trainer_id en body; el controller valida que sea TRN
const createTrainerClientSchema = z.object({
  trainer_id: z.coerce.number().int().positive().optional(),
  client_id:  z.coerce.number().int().positive('client_id es requerido'),
});

const requestTrainerSchema = z.object({
  invite_code: z.string().trim().toUpperCase().min(1, 'invite_code es requerido').max(12),
});

const clientIdParamSchema = z.object({
  clientId: z.coerce.number().int().positive('clientId inválido'),
});

const updateStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'REJECTED'], { message: 'status debe ser ACTIVE o REJECTED' }),
});

module.exports = { createTrainerClientSchema, requestTrainerSchema, clientIdParamSchema, updateStatusSchema };
