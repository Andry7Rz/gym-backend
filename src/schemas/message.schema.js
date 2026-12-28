const { z } = require('zod');

const otherUserIdParamSchema = z.object({
  otherUserId: z.coerce.number().int().positive('otherUserId inválido'),
});

const getMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const sendMessageSchema = z.object({
  content: z
    .string({ required_error: 'El contenido del mensaje es requerido' })
    .trim()
    .min(1, 'El mensaje no puede estar vacío')
    .max(1000, 'El mensaje no puede superar los 1000 caracteres'),
});

module.exports = {
  otherUserIdParamSchema,
  getMessagesQuerySchema,
  sendMessageSchema,
};
