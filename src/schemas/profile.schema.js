const { z } = require('zod');

// POST /api/profiles/trainer  (solo TRN)
// user_id se inyecta desde req.user.id en el controller
const createTrainerProfileSchema = z.object({
  specialty: z.enum([
    'HYPERTROPHY',
    'STRENGTH',
    'FAT_LOSS',
    'HEALTH_AND_REHABILITATION',
    'GENERAL_CONDITIONING',
  ]),
  biography:        z.string().optional(),
  years_experience: z.number().int().min(0).max(32767).optional(),
  phone:            z.string().max(20).optional(),
});

// POST /api/profiles/client  (solo CLI)
// user_id se inyecta desde req.user.id en el controller
const createClientProfileSchema = z.object({
  height:                      z.number().positive().max(999.99).optional(),
  initial_body_fat_percentage: z.number().min(0).max(99.99).optional(),
  primary_goal:                z.enum(['HYPERTROPHY', 'STRENGTH', 'FAT_LOSS', 'HEALTH']).optional(),
  experience_level:            z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).optional(),
  medical_condition:           z.string().optional(),
});

module.exports = { createTrainerProfileSchema, createClientProfileSchema };
