const { z } = require('zod');

const setSchema = z.object({
  routine_exercise_id: z.number().int().positive('routine_exercise_id debe ser un entero positivo'),
  set_number: z.number().int().min(1, 'set_number debe ser >= 1').max(32767),
  reps_performed: z.number().int().min(0, 'reps_performed debe ser >= 0').max(32767),
  weight_kg: z
    .number()
    .nonnegative('weight_kg no puede ser negativo')
    .max(999.99, 'weight_kg excede el límite permitido')
    .optional(),
  completed: z.boolean().optional(),
});

const createSessionSchema = z.object({
  assignment_id: z.number().int().positive('assignment_id debe ser un entero positivo'),
  routine_day_id: z.number().int().positive('routine_day_id debe ser un entero positivo'),
  session_date: z.iso.date('session_date debe tener formato YYYY-MM-DD'),
  perceived_exertion: z
    .number()
    .int()
    .min(1, 'perceived_exertion mínimo es 1')
    .max(10, 'perceived_exertion máximo es 10')
    .optional(),
  notes: z.string().max(1000).optional(),
  sets: z.array(setSchema).min(1, 'Debe incluir al menos 1 serie'),
});

const clientIdParamSchema = z.object({
  clientId: z.coerce.number().int().positive('clientId debe ser un entero positivo'),
});

module.exports = { createSessionSchema, clientIdParamSchema };
