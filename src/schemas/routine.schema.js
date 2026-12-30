const { z } = require('zod');

const smallInt = z.coerce.number().int().min(1).max(32767);

const stripAccents = (str) =>
  str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const normalizeGoal = (val) => {
  if (typeof val !== 'string') return val;
  const upper = val.trim().toUpperCase();
  if (['HYPERTROPHY', 'STRENGTH', 'FAT_LOSS', 'HEALTH'].includes(upper)) return upper;

  const clean = stripAccents(val);
  if (clean.includes('hipertrof') || clean.includes('volumen') || clean.includes('masa') || clean.includes('muscul')) {
    return 'HYPERTROPHY';
  }
  if (clean.includes('fuerza') || clean.includes('potencia') || clean.includes('power')) {
    return 'STRENGTH';
  }
  if (
    clean.includes('grasa') ||
    clean.includes('perdid') ||
    clean.includes('peso') ||
    clean.includes('definici') ||
    clean.includes('adelgaz') ||
    clean.includes('quema')
  ) {
    return 'FAT_LOSS';
  }
  if (
    clean.includes('salud') ||
    clean.includes('resisten') ||
    clean.includes('cardio') ||
    clean.includes('acondicion') ||
    clean.includes('mantenim') ||
    clean.includes('general') ||
    clean.includes('movilidad')
  ) {
    return 'HEALTH';
  }
  return val;
};

const normalizeDifficulty = (val) => {
  if (val == null || val === '') return 'INTERMEDIATE';
  if (typeof val !== 'string') return val;
  const upper = val.trim().toUpperCase();
  if (['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].includes(upper)) return upper;

  const clean = stripAccents(val);
  if (clean.includes('principi') || clean.includes('basic') || clean.includes('novat')) return 'BEGINNER';
  if (clean.includes('intermedi') || clean.includes('medio')) return 'INTERMEDIATE';
  if (clean.includes('avanzad') || clean.includes('expert')) return 'ADVANCED';
  return val;
};

const goalSchema = z.preprocess(
  normalizeGoal,
  z.enum(['HYPERTROPHY', 'STRENGTH', 'FAT_LOSS', 'HEALTH'], {
    error: 'goal debe ser HYPERTROPHY, STRENGTH, FAT_LOSS o HEALTH (o su equivalente en español)',
  })
);

const difficultySchema = z
  .preprocess(normalizeDifficulty, z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']))
  .default('INTERMEDIATE');

const routineExerciseSchema = z
  .object({
    id: z.coerce.number().int().positive().optional(),
    exercise_id: z.coerce.number().int().positive(),
    order_index: z.coerce.number().int().min(0).max(32767).optional(),
    exercise_order: z.coerce.number().int().min(1).max(32767).optional(),
    sets: smallInt,
    reps: z.union([z.string().trim().min(1).max(30), z.number().int().positive()]).nullable().optional(),
    reps_range: z.union([z.string().trim().min(1).max(30), z.number().int().positive()]).nullable().optional(),
    min_reps: smallInt.nullable().optional(),
    max_reps: smallInt.nullable().optional(),
    target_weight_kg: z.coerce.number().min(0).max(999.99).nullable().optional(),
    rest_seconds: z.coerce.number().int().min(0).max(32767).nullable().optional(),
    rest_time_seconds: z.coerce.number().int().min(0).max(32767).nullable().optional(),
    target_rpe: z
      .preprocess(
        (v) => (v == null || v === '' ? null : Math.round(Number(v))),
        z.number().int().min(1).max(10).nullable()
      )
      .optional(),
    notes: z.string().trim().max(255).nullable().optional(),
  })
  .refine(
    (ex) => ex.min_reps == null || ex.max_reps == null || ex.max_reps >= ex.min_reps,
    { message: 'max_reps debe ser mayor o igual a min_reps', path: ['max_reps'] }
  );

const routineDaySchema = z
  .object({
    id: z.coerce.number().int().positive().optional(),
    name: z.string().trim().min(2).max(100).optional(),
    day_name: z.string().trim().min(2).max(100).optional(),
    day_number: smallInt.optional(),
    day_order: smallInt.optional(),
    day_of_week: z.coerce.number().int().min(1).max(7).nullable().optional(),
    exercises: z.array(routineExerciseSchema).min(1, 'Cada día debe tener al menos 1 ejercicio'),
  })
  .refine((day) => Boolean(day.name || day.day_name), {
    message: 'Cada día debe incluir name (o day_name) con al menos 2 caracteres',
    path: ['name'],
  });

const createRoutineSchema = z.object({
  name: z.string().trim().min(3, 'El nombre debe tener al menos 3 caracteres').max(100),
  description: z.string().trim().nullable().optional(),
  goal: goalSchema,
  difficulty_level: difficultySchema,
  estimated_duration_weeks: smallInt.nullable().optional(),
  origin: z.enum(['TRAINER', 'AI', 'CLIENT']).optional(),
  is_public: z.boolean().optional(),
  activate: z.boolean().optional().default(false),
  days: z.array(routineDaySchema).min(1, 'La rutina debe tener al menos 1 día'),
});

const updateRoutineSchema = createRoutineSchema;

const updateRoutineVisibilitySchema = z.object({
  is_public: z.boolean({ error: 'is_public debe ser un valor booleano' }),
});

const publicRoutinesQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  goal: z
    .preprocess(
      (v) => (v == null || v === '' ? undefined : normalizeGoal(v)),
      z.enum(['HYPERTROPHY', 'STRENGTH', 'FAT_LOSS', 'HEALTH']).optional()
    ),
  difficulty: z
    .preprocess(
      (v) => (v == null || v === '' ? undefined : normalizeDifficulty(v)),
      z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).optional()
    ),
  days: z
    .preprocess(
      (v) => (v == null || v === '' ? undefined : Number(v)),
      z.number().int().min(1).max(14).optional()
    ),
});

const cloneRoutineBodySchema = z
  .object({
    name: z.string().trim().min(3).max(100).optional(),
    activate: z.boolean().optional().default(false),
  })
  .optional()
  .default({ activate: false });

const routineIdParamSchema = z.object({
  id: z.coerce.number().int().positive('El ID de rutina debe ser un entero positivo'),
});

module.exports = {
  createRoutineSchema,
  updateRoutineSchema,
  updateRoutineVisibilitySchema,
  publicRoutinesQuerySchema,
  cloneRoutineBodySchema,
  routineIdParamSchema,
  normalizeGoal,
  normalizeDifficulty,
};
