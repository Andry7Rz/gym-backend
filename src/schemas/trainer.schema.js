const { z } = require('zod');

const SPECIALTIES = [
  'HYPERTROPHY',
  'STRENGTH',
  'FAT_LOSS',
  'HEALTH_AND_REHABILITATION',
  'GENERAL_CONDITIONING',
];

const listTrainersQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  specialty: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .refine((v) => !v || SPECIALTIES.includes(v), {
      message: `specialty debe ser uno de: ${SPECIALTIES.join(', ')}`,
    }),
});

const trainerIdParamSchema = z.object({
  trainerId: z.coerce.number().int().positive('trainerId inválido'),
});

const myClientsQuerySchema = z.object({
  status: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .refine((v) => !v || ['ACTIVE', 'PENDING'].includes(v), {
      message: 'status debe ser ACTIVE o PENDING',
    }),
});

const clientIdParamSchema = z.object({
  clientId: z.coerce.number().int().positive('clientId inválido'),
});

const updateClientNotesSchema = z.object({
  trainer_notes: z
    .string()
    .max(1000, 'trainer_notes no puede superar los 1000 caracteres')
    .nullable()
    .transform((v) => {
      if (v === null) return null;
      const trimmed = v.trim();
      return trimmed.length > 0 ? trimmed : null;
    }),
});

module.exports = {
  listTrainersQuerySchema,
  trainerIdParamSchema,
  myClientsQuerySchema,
  clientIdParamSchema,
  updateClientNotesSchema,
};
