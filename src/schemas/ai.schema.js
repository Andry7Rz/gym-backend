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
});

module.exports = { consultAiSchema, REQUEST_TYPES };
