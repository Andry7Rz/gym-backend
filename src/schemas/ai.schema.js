const { z } = require('zod');

const REQUEST_TYPES = ['GENERATE_ROUTINE', 'LOAD_RECOMMENDATION', 'GENERAL_INQUIRY'];

const consultAiSchema = z.object({
  request_type: z.enum(REQUEST_TYPES, {
    error: `request_type debe ser uno de: ${REQUEST_TYPES.join(', ')}`,
  }),
  prompt_sent: z
    .string({ error: 'prompt_sent es obligatorio y debe ser texto' })
    .trim()
    .min(5, 'El prompt debe tener al menos 5 caracteres'),
  target_client_id: z.coerce.number().int().positive().optional(),
});

const generateRoutineAiSchema = z.object({
  days_of_week: z
    .array(z.coerce.number().int().min(1).max(7))
    .min(1, 'Debes seleccionar al menos 1 día de la semana (1-7)')
    .max(7, 'No puedes seleccionar más de 7 días'),
  session_duration_minutes: z.coerce
    .number()
    .int()
    .min(15, 'La duración mínima de sesión es 15 minutos')
    .max(240, 'La duración máxima de sesión es 240 minutos'),
  goal: z.string().trim().min(2, 'goal es obligatorio').max(100),
  equipment: z.string().trim().min(2, 'equipment es obligatorio').max(150),
  focus_area: z.string().trim().max(150).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

module.exports = { consultAiSchema, generateRoutineAiSchema, REQUEST_TYPES };
