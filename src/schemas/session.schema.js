const { z } = require('zod');

const setSchema = z.object({
  routine_exercise_id: z.number().int().positive('routine_exercise_id debe ser un entero positivo'),
  set_number: z.number().int().min(1, 'set_number debe ser >= 1').max(32767),
  reps_performed: z.number().int().min(0, 'reps_performed debe ser >= 0').max(32767),
  weight_kg: z
    .number()
    .nonnegative('weight_kg no puede ser negativo')
    .max(999.99, 'weight_kg excede el límite permitido')
    .nullable()
    .optional(),
  completed: z.boolean().optional(),
});

const createSessionSchema = z
  .object({
    assignment_id: z.number().int().positive('assignment_id debe ser un entero positivo'),
    routine_day_id: z.number().int().positive('routine_day_id debe ser un entero positivo'),
    session_date: z.iso.date('session_date debe tener formato YYYY-MM-DD').optional(),
    start_time: z.iso
      .datetime({ offset: true, message: 'start_time debe tener formato ISO 8601 válido' })
      .nullable()
      .optional(),
    end_time: z.iso
      .datetime({ offset: true, message: 'end_time debe tener formato ISO 8601 válido' })
      .nullable()
      .optional(),
    status: z.enum(['COMPLETED', 'SKIPPED', 'IN_PROGRESS']).optional(),
    perceived_exertion: z
      .number()
      .int()
      .min(1, 'perceived_exertion mínimo es 1')
      .max(10, 'perceived_exertion máximo es 10')
      .nullable()
      .optional(),
    notes: z.string().max(1000).nullable().optional(),
    sets: z.array(setSchema).min(1, 'Debe incluir al menos 1 serie'),
  })
  .refine(
    (data) => {
      if (data.start_time && data.end_time) {
        return new Date(data.end_time) >= new Date(data.start_time);
      }
      return true;
    },
    {
      message: 'end_time no puede ser anterior a start_time',
      path: ['end_time'],
    }
  );

const clientIdParamSchema = z.object({
  clientId: z.coerce.number().int().positive('clientId debe ser un entero positivo'),
});

const sessionIdParamSchema = z.object({
  sessionId: z.coerce.number().int().positive('sessionId debe ser un entero positivo'),
});

const reviewSessionSchema = z.object({
  feedback: z
    .string()
    .trim()
    .max(1000, 'feedback no puede superar los 1000 caracteres')
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  send_to_chat: z.boolean().optional(),
});

module.exports = {
  createSessionSchema,
  clientIdParamSchema,
  sessionIdParamSchema,
  reviewSessionSchema,
};
