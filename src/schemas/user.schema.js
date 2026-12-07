const { z } = require('zod');

const idParamSchema = z.object({
  id: z.coerce.number().int().positive('ID inválido'),
});

const listUsersQuerySchema = z.object({
  role_code: z.enum(['ADM', 'TRN', 'CLI']).optional(),
  profile_status: z.enum(['ACTIVE', 'INACTIVE', 'DELETED']).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

const changePasswordSchema = z
  .object({
    current_password: z.string({ error: 'La contraseña actual es requerida' }).min(1, 'La contraseña actual es requerida'),
    new_password: z
      .string({ error: 'La nueva contraseña es requerida' })
      .min(6, 'La nueva contraseña debe tener al menos 6 caracteres')
      .max(72, 'La nueva contraseña no puede superar 72 caracteres'),
  })
  .refine((d) => d.current_password !== d.new_password, {
    message: 'La nueva contraseña debe ser distinta de la actual',
    path: ['new_password'],
  });

const updateStatusSchema = z.object({
  profile_status: z.enum(['ACTIVE', 'INACTIVE', 'DELETED'], {
    message: 'El estado debe ser ACTIVE, INACTIVE o DELETED',
  }),
});

const updateRoleSchema = z.object({
  role_code: z.enum(['ADM', 'TRN', 'CLI'], {
    message: 'El código de rol debe ser ADM, TRN o CLI',
  }),
});

module.exports = {
  idParamSchema,
  listUsersQuerySchema,
  changePasswordSchema,
  updateStatusSchema,
  updateRoleSchema,
};
