const { z } = require('zod');

const SPECIALTIES = [
  'HYPERTROPHY',
  'STRENGTH',
  'FAT_LOSS',
  'HEALTH_AND_REHABILITATION',
  'GENERAL_CONDITIONING',
];

const GOALS = ['HYPERTROPHY', 'STRENGTH', 'FAT_LOSS', 'HEALTH'];
const LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];
const GENDERS = ['MALE', 'FEMALE', 'OTHER'];
const TRAINER_STATUSES = ['AVAILABLE', 'BUSY'];

// POST /api/profiles/trainer  (solo TRN)
// user_id se inyecta desde req.user.id en el controller
const createTrainerProfileSchema = z.object({
  specialty: z.enum(SPECIALTIES),
  biography:        z.string().optional(),
  years_experience: z.number().int().min(0).max(32767).optional(),
  phone:            z.string().max(20).optional(),
});

// POST /api/profiles/client  (solo CLI)
// user_id se inyecta desde req.user.id en el controller
const createClientProfileSchema = z.object({
  height:                      z.number().positive().max(999.99).optional(),
  initial_body_fat_percentage: z.number().min(0).max(99.99).optional(),
  primary_goal:                z.enum(GOALS).optional(),
  experience_level:            z.enum(LEVELS).optional(),
  medical_condition:           z.string().optional(),
});

// PATCH /api/profiles/me  (autenticado: CLI, TRN, ADM)
const updateMyProfileSchema = z
  .object({
    // Campos base de users
    first_name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(50).optional(),
    last_name: z.string().trim().min(2, 'El apellido debe tener al menos 2 caracteres').max(50).optional(),
    avatar_id: z
      .string()
      .trim()
      .min(1, 'avatar_id no puede estar vacío')
      .max(50, 'avatar_id no puede superar 50 caracteres')
      .nullable()
      .optional(),
    gender: z.enum(GENDERS).nullable().optional(),
    birth_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de nacimiento inválida (usa formato YYYY-MM-DD)')
      .refine((val) => {
        const d = new Date(`${val}T00:00:00.000Z`);
        return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val && d < new Date();
      }, 'Fecha de nacimiento inválida o futura')
      .optional(),

    // Campos de client_profile (y alias amigables para móvil)
    height: z.coerce.number().positive('La estatura debe ser positiva').max(300).optional(),
    height_cm: z.coerce.number().positive('La estatura debe ser positiva').max(300).optional(),
    weight_kg: z.coerce.number().positive('El peso debe ser positivo').max(500).optional(),
    initial_body_fat_percentage: z.coerce.number().min(0).max(99.99).optional(),
    primary_goal: z.enum(GOALS).optional(),
    goal: z.enum(GOALS).optional(),
    experience_level: z.enum(LEVELS).optional(),
    fitness_level: z.enum(LEVELS).optional(),
    medical_condition: z.string().trim().max(500).nullable().optional(),

    // Campos de trainer_profile (y alias amigables)
    specialty: z.enum(SPECIALTIES).optional(),
    biography: z.string().trim().max(1000).nullable().optional(),
    bio: z.string().trim().max(1000).nullable().optional(),
    years_experience: z.coerce.number().int().min(0).max(80).optional(),
    experience_years: z.coerce.number().int().min(0).max(80).optional(),
    phone: z.string().trim().max(20).nullable().optional(),
    status: z.enum(TRAINER_STATUSES).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Debes enviar al menos un campo para actualizar',
  });

module.exports = {
  createTrainerProfileSchema,
  createClientProfileSchema,
  updateMyProfileSchema,
};
