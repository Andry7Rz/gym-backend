const { z } = require('zod');

const REQUEST_TYPES = ['GENERATE_ROUTINE', 'LOAD_RECOMMENDATION', 'GENERAL_INQUIRY'];
const CHAT_CATEGORIES = ['ROUTINE', 'TECHNIQUE', 'NUTRITION', 'GENERAL'];

const optionalText = z.string().trim().max(2000, 'El mensaje no puede superar 2000 caracteres').optional();

const consultAiSchema = z
  .object({
    request_type: z
      .enum(REQUEST_TYPES, {
        error: `request_type debe ser uno de: ${REQUEST_TYPES.join(', ')}`,
      })
      .optional(),
    prompt_sent: optionalText,
    prompt: optionalText,
    message: optionalText,
    category: z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .refine((val) => CHAT_CATEGORIES.includes(val), {
        message: `category debe ser uno de: ${CHAT_CATEGORIES.join(', ')}`,
      })
      .optional(),
    target_client_id: z.coerce.number().int().positive().optional(),
  })
  .superRefine((data, ctx) => {
    const resolvedPrompt = data.prompt_sent || data.prompt || data.message || '';
    if (resolvedPrompt.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['prompt'],
        message: 'Debes enviar prompt, message o prompt_sent con al menos 2 caracteres',
      });
    }
  })
  .transform((data) => {
    const resolvedPrompt = (data.prompt_sent || data.prompt || data.message).trim();
    const resolvedCategory = data.category || 'GENERAL';
    const resolvedRequestType = data.request_type || 'GENERAL_INQUIRY';

    return {
      request_type: resolvedRequestType,
      prompt_sent: resolvedPrompt,
      category: resolvedCategory,
      target_client_id: data.target_client_id,
    };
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

module.exports = {
  consultAiSchema,
  generateRoutineAiSchema,
  REQUEST_TYPES,
  CHAT_CATEGORIES,
};
