const { z } = require('zod');
const { normalizeInviteCode } = require('../utils/inviteCode');

// POST /api/trainer-client  (TRN, ADM)
// - TRN: trainer_id se toma de req.user.id, ignorar del body
// - ADM: debe enviar trainer_id en body; el controller valida que sea TRN
const createTrainerClientSchema = z.object({
  trainer_id: z.coerce.number().int().positive().optional(),
  client_id: z.coerce.number().int().positive('client_id es requerido'),
});

const requestTrainerSchema = z.object({
  invite_code: z
    .string({ required_error: 'invite_code es requerido' })
    .transform((val) => normalizeInviteCode(val).compact)
    .refine((val) => val.length >= 4 && val.length <= 16, {
      message: 'invite_code debe tener entre 4 y 16 caracteres alfanuméricos',
    }),
});

const clientIdParamSchema = z.object({
  clientId: z.coerce.number().int().positive('clientId inválido'),
});

const userIdParamSchema = z.object({
  userId: z.coerce.number().int().positive('userId inválido'),
});

const updateStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'REJECTED'], { message: 'status debe ser ACTIVE o REJECTED' }),
});

module.exports = {
  createTrainerClientSchema,
  requestTrainerSchema,
  clientIdParamSchema,
  userIdParamSchema,
  updateStatusSchema,
};
