const { z } = require('zod');

const registerSchema = z.object({
  first_name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres').max(50),
  last_name: z.string().min(2, 'El apellido debe tener al menos 2 caracteres').max(50),
  email: z.string().email('Formato de correo electrónico inválido').max(40),
  password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres'),
  birth_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de nacimiento inválida (usa formato YYYY-MM-DD)')
    .refine((val) => {
      const d = new Date(`${val}T00:00:00.000Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val && d < new Date();
    }, 'Fecha de nacimiento inválida o futura'),
  // El registro público NO permite crear administradores
  role_code: z.enum(['TRN', 'CLI'], {
    message: 'El código de rol debe ser TRN o CLI',
  }),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
});

const loginSchema = z.object({
  email: z.string().email('Formato de correo inválido'),
  password: z.string().min(1, 'La contraseña es requerida'),
});

const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, 'La contraseña actual es requerida'),
    new_password: z.string().min(8, 'La nueva contraseña debe tener al menos 8 caracteres'),
  })
  .refine((d) => d.new_password !== d.current_password, {
    message: 'La nueva contraseña debe ser distinta a la actual',
    path: ['new_password'],
  });

module.exports = { registerSchema, loginSchema, changePasswordSchema };