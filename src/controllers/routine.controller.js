const prisma = require('../config/prisma');
const {
  createRoutineSchema,
  updateRoutineSchema,
  updateRoutineVisibilitySchema,
  publicRoutinesQuerySchema,
  cloneRoutineBodySchema,
  routineIdParamSchema,
} = require('../schemas/routine.schema');

const safeUserSelect = {
  id: true,
  first_name: true,
  last_name: true,
  email: true,
  role_code: true,
};

const publicAuthorSelect = {
  id: true,
  first_name: true,
  last_name: true,
  avatar_id: true,
  role_code: true,
  trainer_profile: {
    select: {
      specialty: true,
    },
  },
};

const routineInclude = {
  users: { select: safeUserSelect },
  created_by: { select: safeUserSelect },
  routine_day: {
    orderBy: [{ day_of_week: 'asc' }, { day_order: 'asc' }],
    include: {
      routine_exercise: {
        orderBy: { exercise_order: 'asc' },
        include: { exercise: true },
      },
    },
  },
};

const parseRepsFields = (ex) => {
  const rawReps = ex.reps_range ?? ex.reps;
  let reps_range = rawReps != null ? String(rawReps).trim() : null;
  let min_reps = ex.min_reps ?? null;
  let max_reps = ex.max_reps ?? null;

  if (reps_range) {
    const rangeMatch = reps_range.match(/^(\d+)\s*-\s*(\d+)$/);
    const singleMatch = reps_range.match(/^(\d+)$/);
    if (rangeMatch) {
      const parsedMin = Number(rangeMatch[1]);
      const parsedMax = Number(rangeMatch[2]);
      if (parsedMin > 0 && parsedMax >= parsedMin && parsedMax <= 32767) {
        min_reps = min_reps ?? parsedMin;
        max_reps = max_reps ?? parsedMax;
      }
    } else if (singleMatch) {
      const parsed = Number(singleMatch[1]);
      if (parsed > 0 && parsed <= 32767) {
        min_reps = min_reps ?? parsed;
        max_reps = max_reps ?? parsed;
      }
    }
  } else if (min_reps != null && max_reps != null) {
    reps_range = min_reps === max_reps ? `${min_reps}` : `${min_reps}-${max_reps}`;
  } else if (min_reps != null) {
    reps_range = `${min_reps}`;
  } else if (max_reps != null) {
    reps_range = `${max_reps}`;
  } else {
    reps_range = '10-12';
  }

  return { reps_range, min_reps, max_reps };
};

const buildDaysCreateInput = (days) =>
  days.map((day, dayIdx) => {
    const dayOrder = day.day_number ?? day.day_order ?? dayIdx + 1;
    const dayName = (day.name ?? day.day_name).trim();

    // Normalizar orden de ejercicios garantizando enteros >= 1 sin duplicados (constraint exercise_order > 0)
    const rawOrders = day.exercises.map((ex) => ex.order_index ?? ex.exercise_order);
    const hasZero = rawOrders.some((o) => o === 0);
    const shifted = rawOrders.map((o, idx) => (o == null ? idx + 1 : hasZero ? o + 1 : o));
    const hasDupOrInvalid =
      new Set(shifted).size !== shifted.length || shifted.some((o) => o < 1);

    return {
      day_name: dayName,
      day_order: dayOrder > 0 ? dayOrder : dayIdx + 1,
      day_of_week: day.day_of_week ?? null,
      routine_exercise: {
        create: day.exercises.map((ex, exIdx) => {
          const { reps_range, min_reps, max_reps } = parseRepsFields(ex);
          const restVal = ex.rest_seconds ?? ex.rest_time_seconds ?? 90;
          const exerciseOrder = hasDupOrInvalid ? exIdx + 1 : shifted[exIdx];

          return {
            exercise_id: ex.exercise_id,
            exercise_order: exerciseOrder,
            sets: ex.sets,
            min_reps,
            max_reps,
            reps_range,
            target_weight_kg: ex.target_weight_kg ?? null,
            rest_time_seconds: restVal,
            rest_seconds: restVal,
            target_rpe: ex.target_rpe ?? null,
            notes: ex.notes ?? null,
          };
        }),
      },
    };
  });

const ensureExercisesExist = async (days) => {
  const exerciseIds = [...new Set(days.flatMap((d) => d.exercises.map((e) => e.exercise_id)))];
  const found = await prisma.exercise.findMany({
    where: { id: { in: exerciseIds } },
    select: { id: true },
  });
  const foundIds = new Set(found.map((e) => e.id));
  return exerciseIds.filter((id) => !foundIds.has(id));
};

const getAssignmentDateRange = (durationWeeks) => {
  const now = new Date();
  const start_date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const weeks = durationWeeks && durationWeeks > 0 ? durationWeeks : 12;
  const end_date = new Date(start_date);
  end_date.setUTCDate(end_date.getUTCDate() + weeks * 7);
  return { start_date, end_date };
};

// Activa una rutina para un cliente dentro de una transacción Prisma
const activateRoutineForClientTx = async (tx, { clientId, routine }) => {
  await tx.routine_assignment.updateMany({
    where: { client_id: clientId, status: 'ACTIVE' },
    data: { status: 'COMPLETED' },
  });

  const existing = await tx.routine_assignment.findFirst({
    where: {
      client_id: clientId,
      routine_id: routine.id,
      status: { not: 'CANCELLED' },
    },
    orderBy: [{ id: 'desc' }],
  });

  const { start_date, end_date } = getAssignmentDateRange(routine.estimated_duration_weeks);

  if (existing) {
    const validEndDate = existing.end_date >= start_date ? existing.end_date : end_date;
    return tx.routine_assignment.update({
      where: { id: existing.id },
      data: {
        status: 'ACTIVE',
        end_date: validEndDate,
      },
    });
  }

  return tx.routine_assignment.create({
    data: {
      routine_id: routine.id,
      client_id: clientId,
      trainer_id: routine.trainer_id ?? null,
      start_date,
      end_date,
      status: 'ACTIVE',
    },
  });
};

const formatExerciseDetail = (ex) => ({
  id: ex.id,
  name: ex.name,
  muscle_group: ex.muscle_group,
  primary_muscle: ex.primary_muscle ?? null,
  equipment: ex.equipment ?? ex.equipment_required,
  equipment_required: ex.equipment_required,
  difficulty: ex.difficulty ?? ex.difficulty_level,
  difficulty_level: ex.difficulty_level,
  video_url: ex.video_url ?? null,
  description: ex.description ?? null,
  instructions: ex.instructions ?? null,
});

const formatRoutineForMobile = (routine, { is_active = false, assignment_id = null, trainerOverride = null } = {}) => {
  const sortedDays = [...(routine.routine_day || [])].sort(
    (a, b) => (a.day_of_week ?? 99) - (b.day_of_week ?? 99) || a.day_order - b.day_order
  );

  const trainerUser =
    trainerOverride ||
    (routine.users && (routine.origin === 'TRAINER' || routine.users.role_code === 'TRN')
      ? routine.users
      : null);

  const trainer = trainerUser
    ? {
        id: trainerUser.id,
        first_name: trainerUser.first_name,
        last_name: trainerUser.last_name,
        email: trainerUser.email,
      }
    : null;

  return {
    id: routine.id,
    name: routine.name,
    description: routine.description ?? null,
    goal: routine.goal,
    difficulty_level: routine.difficulty_level,
    estimated_duration_weeks: routine.estimated_duration_weeks ?? null,
    origin: routine.origin || 'TRAINER',
    is_public: Boolean(routine.is_public),
    saves_count: routine.saves_count ?? 0,
    trainer_id: routine.trainer_id ?? null,
    created_by_user_id: routine.created_by_user_id ?? null,
    is_active: Boolean(is_active),
    assignment_id,
    trainer,
    days: sortedDays.map((day) => {
      const sortedExercises = [...(day.routine_exercise || [])].sort(
        (a, b) => a.exercise_order - b.exercise_order
      );
      return {
        id: day.id,
        routine_id: day.routine_id,
        day_number: day.day_order,
        day_of_week: day.day_of_week ?? null,
        name: day.day_name,
        exercises: sortedExercises.map((re) => {
          const derivedRepsRange =
            re.reps_range ??
            (re.min_reps != null && re.max_reps != null
              ? re.min_reps === re.max_reps
                ? `${re.min_reps}`
                : `${re.min_reps}-${re.max_reps}`
              : re.min_reps != null
                ? `${re.min_reps}`
                : null);

          return {
            id: re.id,
            routine_day_id: re.routine_day_id,
            exercise_id: re.exercise_id,
            order_index: re.exercise_order,
            sets: re.sets,
            reps_range: derivedRepsRange,
            min_reps: re.min_reps ?? null,
            max_reps: re.max_reps ?? null,
            target_weight_kg: re.target_weight_kg != null ? Number(re.target_weight_kg) : null,
            rest_seconds: re.rest_seconds ?? re.rest_time_seconds ?? 90,
            target_rpe: re.target_rpe ?? null,
            notes: re.notes ?? null,
            exercise: re.exercise ? formatExerciseDetail(re.exercise) : null,
          };
        }),
      };
    }),
  };
};

// POST /api/routines (CLI, TRN, ADM)
const createRoutine = async (req, res) => {
  try {
    const validation = createRoutineSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }

    const {
      name,
      description,
      goal,
      difficulty_level,
      estimated_duration_weeks,
      origin: requestedOrigin,
      is_public: requestedIsPublic,
      activate,
      days,
    } = validation.data;

    let origin = 'TRAINER';
    let trainer_id = req.user.id;
    const is_public = req.user.role_code === 'CLI' ? false : Boolean(requestedIsPublic);

    if (req.user.role_code === 'CLI') {
      if (requestedOrigin === 'TRAINER') {
        return res.status(403).json({
          error: 'Un cliente no puede crear rutinas con origen TRAINER',
        });
      }
      origin = requestedOrigin || 'CLIENT';
      trainer_id = null;
    } else if (req.user.role_code === 'TRN') {
      if (requestedOrigin === 'CLIENT') {
        return res.status(403).json({
          error: 'Un entrenador no puede crear rutinas con origen CLIENT',
        });
      }
      origin = 'TRAINER';
      trainer_id = req.user.id;
    } else {
      origin = requestedOrigin || 'TRAINER';
      trainer_id = origin === 'TRAINER' ? req.user.id : null;
    }

    const missing = await ensureExercisesExist(days);
    if (missing.length > 0) {
      return res.status(404).json({
        error: 'Ejercicios no encontrados',
        exercise_ids: missing,
      });
    }

    // Evitar day_order duplicado cuando vienen explícitos; si se omitieron, se numeran 1..N
    const normalisedDaysInput = days.map((d, idx) => ({
      ...d,
      day_number: d.day_number ?? d.day_order ?? idx + 1,
    }));
    const dayOrders = normalisedDaysInput.map((d) => d.day_number);
    if (new Set(dayOrders).size !== dayOrders.length) {
      normalisedDaysInput.forEach((d, idx) => {
        d.day_number = idx + 1;
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const created = await tx.routine.create({
        data: {
          trainer_id,
          created_by_user_id: req.user.id,
          origin,
          name,
          description: description ?? null,
          goal,
          difficulty_level,
          estimated_duration_weeks: estimated_duration_weeks ?? null,
          is_public,
          routine_day: {
            create: buildDaysCreateInput(normalisedDaysInput),
          },
        },
        include: routineInclude,
      });

      let assignment = null;
      if (req.user.role_code === 'CLI' && activate) {
        assignment = await activateRoutineForClientTx(tx, {
          clientId: req.user.id,
          routine: created,
        });
      }

      return { created, assignment };
    });

    const formatted = formatRoutineForMobile(result.created, {
      is_active: Boolean(result.assignment),
      assignment_id: result.assignment?.id ?? null,
    });

    res.status(201).json({
      message: 'Rutina creada',
      routine: {
        ...result.created,
        is_active: formatted.is_active,
        assignment_id: formatted.assignment_id,
        trainer: formatted.trainer,
        days: formatted.days,
      },
    });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Registro duplicado' });
    }
    if (error.code === 'P2003') {
      return res.status(400).json({ error: 'Referencia inválida (exercise_id o user_id)' });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Registro relacionado no encontrado' });
    }
    res.status(500).json({ error: 'Error al crear rutina' });
  }
};

// GET /api/routines/my-routines (CLI)
const getMyRoutines = async (req, res) => {
  try {
    const clientId = req.user.id;

    const [ownRoutines, assignments] = await Promise.all([
      prisma.routine.findMany({
        where: { created_by_user_id: clientId },
        orderBy: { id: 'desc' },
        include: routineInclude,
      }),
      prisma.routine_assignment.findMany({
        where: {
          client_id: clientId,
          status: { not: 'CANCELLED' },
        },
        orderBy: [{ id: 'desc' }],
        include: {
          users_routine_assignment_trainer_idTousers: { select: safeUserSelect },
          routine: { include: routineInclude },
        },
      }),
    ]);

    const routineMap = new Map();

    // Primero registrar asignaciones (del entrenador o auto-asignadas al activar)
    for (const assignment of assignments) {
      if (!assignment.routine) continue;
      const rId = assignment.routine.id;
      const existingEntry = routineMap.get(rId);
      const isThisActive = assignment.status === 'ACTIVE';

      if (!existingEntry) {
        routineMap.set(rId, {
          routine: assignment.routine,
          is_active: isThisActive,
          assignment_id: assignment.id,
          trainerOverride: assignment.users_routine_assignment_trainer_idTousers ?? null,
        });
      } else {
        if (isThisActive) {
          existingEntry.is_active = true;
          existingEntry.assignment_id = assignment.id;
        }
        if (!existingEntry.trainerOverride && assignment.users_routine_assignment_trainer_idTousers) {
          existingEntry.trainerOverride = assignment.users_routine_assignment_trainer_idTousers;
        }
      }
    }

    // Agregar rutinas propias del cliente que aún no hayan sido activadas nunca
    for (const own of ownRoutines) {
      if (!routineMap.has(own.id)) {
        routineMap.set(own.id, {
          routine: own,
          is_active: false,
          assignment_id: null,
          trainerOverride: null,
        });
      }
    }

    const formattedList = Array.from(routineMap.values())
      .map((entry) =>
        formatRoutineForMobile(entry.routine, {
          is_active: entry.is_active,
          assignment_id: entry.assignment_id,
          trainerOverride: entry.trainerOverride,
        })
      )
      .sort((a, b) => Number(b.is_active) - Number(a.is_active) || b.id - a.id);

    res.status(200).json(formattedList);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener las rutinas del cliente' });
  }
};

// PATCH /api/routines/:id/activate (CLI)
const activateRoutine = async (req, res) => {
  try {
    const params = routineIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }

    const routineId = params.data.id;
    const clientId = req.user.id;

    const routine = await prisma.routine.findUnique({
      where: { id: routineId },
      include: routineInclude,
    });

    if (!routine) {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }

    const isOwner = routine.created_by_user_id === clientId;
    const existingAssignment = await prisma.routine_assignment.findFirst({
      where: {
        routine_id: routineId,
        client_id: clientId,
        status: { not: 'CANCELLED' },
      },
      include: {
        users_routine_assignment_trainer_idTousers: { select: safeUserSelect },
      },
      orderBy: [{ id: 'desc' }],
    });

    if (!isOwner && !existingAssignment) {
      return res.status(403).json({
        error: 'No tienes permiso para activar una rutina que no te pertenece ni te fue asignada',
      });
    }

    const activeAssignment = await prisma.$transaction((tx) =>
      activateRoutineForClientTx(tx, { clientId, routine })
    );

    const formatted = formatRoutineForMobile(routine, {
      is_active: true,
      assignment_id: activeAssignment.id,
      trainerOverride: existingAssignment?.users_routine_assignment_trainer_idTousers ?? null,
    });

    res.status(200).json({
      message: 'Rutina activada',
      assignment_id: activeAssignment.id,
      routine: formatted,
    });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }
    res.status(500).json({ error: 'Error al activar la rutina' });
  }
};

// PUT /api/routines/:id (CLI propias CLIENT/AI; TRN propias; ADM cualquiera)
const updateRoutine = async (req, res) => {
  try {
    const params = routineIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }

    const validation = updateRoutineSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }

    const routineId = params.data.id;
    const existing = await prisma.routine.findUnique({
      where: { id: routineId },
      include: { routine_day: { include: { routine_exercise: true } } },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }

    if (req.user.role_code === 'CLI') {
      if (existing.origin === 'TRAINER') {
        return res.status(403).json({
          error: 'No puedes editar una rutina asignada por un entrenador. Clónala primero para personalizarla.',
        });
      }
      if (existing.created_by_user_id !== req.user.id) {
        return res.status(403).json({ error: 'No tienes permiso para editar esta rutina' });
      }
    } else if (req.user.role_code === 'TRN') {
      if (existing.trainer_id !== req.user.id && existing.created_by_user_id !== req.user.id) {
        return res.status(403).json({ error: 'No tienes permiso para editar esta rutina' });
      }
    }

    const {
      name,
      description,
      goal,
      difficulty_level,
      estimated_duration_weeks,
      origin: requestedOrigin,
      is_public: requestedIsPublic,
      activate,
      days,
    } = validation.data;

    const missing = await ensureExercisesExist(days);
    if (missing.length > 0) {
      return res.status(404).json({
        error: 'Ejercicios no encontrados',
        exercise_ids: missing,
      });
    }

    let nextOrigin = existing.origin;
    if (req.user.role_code === 'CLI') {
      if (requestedOrigin === 'TRAINER') {
        return res.status(403).json({ error: 'Un cliente no puede asignar origen TRAINER' });
      }
      if (requestedOrigin) nextOrigin = requestedOrigin;
    } else if (req.user.role_code === 'ADM' && requestedOrigin) {
      nextOrigin = requestedOrigin;
    }

    const nextIsPublic =
      req.user.role_code === 'CLI'
        ? false
        : requestedIsPublic !== undefined
          ? Boolean(requestedIsPublic)
          : existing.is_public;

    const normalisedDaysInput = days.map((d, idx) => ({
      ...d,
      day_number: d.day_number ?? d.day_order ?? idx + 1,
    }));
    const dayOrders = normalisedDaysInput.map((d) => d.day_number);
    if (new Set(dayOrders).size !== dayOrders.length) {
      normalisedDaysInput.forEach((d, idx) => {
        d.day_number = idx + 1;
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const hasLoggedSessions =
        (await tx.workout_session.count({
          where: { routine_day: { routine_id: routineId } },
        })) > 0;

      let updated;
      if (!hasLoggedSessions) {
        await tx.routine_day.deleteMany({ where: { routine_id: routineId } });
        updated = await tx.routine.update({
          where: { id: routineId },
          data: {
            name,
            description: description ?? null,
            goal,
            difficulty_level,
            estimated_duration_weeks: estimated_duration_weeks ?? null,
            origin: nextOrigin,
            is_public: nextIsPublic,
            routine_day: {
              create: buildDaysCreateInput(normalisedDaysInput),
            },
          },
          include: routineInclude,
        });
      } else {
        // Preservar routine_day y routine_exercise existentes para no perder workout_session / set_record por cascada
        const daysPayload = buildDaysCreateInput(normalisedDaysInput);
        const usedDayIds = new Set();

        for (let i = 0; i < daysPayload.length; i += 1) {
          const dayInput = normalisedDaysInput[i];
          const dayData = daysPayload[i];
          const matchedDay =
            (dayInput.id && existing.routine_day.find((ed) => ed.id === dayInput.id && !usedDayIds.has(ed.id))) ||
            existing.routine_day.find(
              (ed) =>
                !usedDayIds.has(ed.id) &&
                ((dayData.day_of_week != null && ed.day_of_week === dayData.day_of_week) ||
                  ed.day_order === dayData.day_order)
            );

          if (!matchedDay) {
            await tx.routine_day.create({
              data: { routine_id: routineId, ...dayData },
            });
          } else {
            usedDayIds.add(matchedDay.id);
            await tx.routine_day.update({
              where: { id: matchedDay.id },
              data: {
                day_name: dayData.day_name,
                day_order: dayData.day_order,
                day_of_week: dayData.day_of_week,
              },
            });

            const usedExIds = new Set();
            const exCreateList = dayData.routine_exercise.create;
            for (let j = 0; j < exCreateList.length; j += 1) {
              const rawEx = dayInput.exercises[j];
              const exData = exCreateList[j];
              const matchedEx =
                (rawEx.id &&
                  matchedDay.routine_exercise.find((ee) => ee.id === rawEx.id && !usedExIds.has(ee.id))) ||
                matchedDay.routine_exercise.find(
                  (ee) => !usedExIds.has(ee.id) && ee.exercise_id === exData.exercise_id
                );

              if (matchedEx) {
                usedExIds.add(matchedEx.id);
                await tx.routine_exercise.update({
                  where: { id: matchedEx.id },
                  data: exData,
                });
              } else {
                await tx.routine_exercise.create({
                  data: { routine_day_id: matchedDay.id, ...exData },
                });
              }
            }

            const exToDelete = matchedDay.routine_exercise
              .filter((ee) => !usedExIds.has(ee.id))
              .map((ee) => ee.id);
            if (exToDelete.length > 0) {
              await tx.routine_exercise.deleteMany({ where: { id: { in: exToDelete } } });
            }
          }
        }

        const daysToDelete = existing.routine_day
          .filter((ed) => !usedDayIds.has(ed.id))
          .map((ed) => ed.id);
        if (daysToDelete.length > 0) {
          await tx.routine_day.deleteMany({ where: { id: { in: daysToDelete } } });
        }

        updated = await tx.routine.update({
          where: { id: routineId },
          data: {
            name,
            description: description ?? null,
            goal,
            difficulty_level,
            estimated_duration_weeks: estimated_duration_weeks ?? null,
            origin: nextOrigin,
            is_public: nextIsPublic,
          },
          include: routineInclude,
        });
      }

      let assignment = null;
      if (req.user.role_code === 'CLI') {
        if (activate) {
          assignment = await activateRoutineForClientTx(tx, {
            clientId: req.user.id,
            routine: updated,
          });
        } else {
          assignment = await tx.routine_assignment.findFirst({
            where: { client_id: req.user.id, routine_id: routineId, status: 'ACTIVE' },
          });
        }
      }

      return { updated, assignment };
    });

    const formatted = formatRoutineForMobile(result.updated, {
      is_active: Boolean(result.assignment),
      assignment_id: result.assignment?.id ?? null,
    });

    res.status(200).json({
      message: 'Rutina actualizada',
      routine: formatted,
    });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Registro duplicado' });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }
    res.status(500).json({ error: 'Error al actualizar la rutina' });
  }
};

// DELETE /api/routines/:id (CLI propias CLIENT/AI; TRN propias; ADM cualquiera)
const deleteRoutine = async (req, res) => {
  try {
    const params = routineIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }

    const routineId = params.data.id;
    const existing = await prisma.routine.findUnique({ where: { id: routineId } });
    if (!existing) {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }

    if (req.user.role_code === 'CLI') {
      if (existing.origin === 'TRAINER') {
        return res.status(403).json({
          error: 'No puedes eliminar una rutina asignada por un entrenador',
        });
      }
      if (existing.created_by_user_id !== req.user.id) {
        return res.status(403).json({ error: 'No tienes permiso para eliminar esta rutina' });
      }
    } else if (req.user.role_code === 'TRN') {
      if (existing.trainer_id !== req.user.id && existing.created_by_user_id !== req.user.id) {
        return res.status(403).json({ error: 'No tienes permiso para eliminar esta rutina' });
      }
    }

    await prisma.routine.delete({ where: { id: routineId } });
    res.status(200).json({ message: 'Rutina eliminada exitosamente', id: routineId });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }
    res.status(500).json({ error: 'Error al eliminar la rutina' });
  }
};

// POST /api/routines/:id/clone (CLI, TRN, ADM)
const cloneRoutine = async (req, res) => {
  try {
    const params = routineIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }

    const bodyValidation = cloneRoutineBodySchema.safeParse(req.body ?? {});
    if (!bodyValidation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: bodyValidation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }

    const sourceId = params.data.id;
    const source = await prisma.routine.findUnique({
      where: { id: sourceId },
      include: routineInclude,
    });

    if (!source) {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }

    // Si un CLI intenta clonar una rutina privada de OTRO cliente, bloquear (anti-IDOR)
    if (
      req.user.role_code === 'CLI' &&
      !source.is_public &&
      source.origin !== 'TRAINER' &&
      source.created_by_user_id != null &&
      source.created_by_user_id !== req.user.id
    ) {
      return res.status(403).json({
        error: 'No tienes permiso para clonar la rutina privada de otro cliente',
      });
    }

    const isClient = req.user.role_code === 'CLI';
    const clonedName =
      bodyValidation.data.name || `${source.name} (Copia)`.slice(0, 100);
    const activate = Boolean(bodyValidation.data.activate);

    const result = await prisma.$transaction(async (tx) => {
      if (source.is_public) {
        await tx.routine.update({
          where: { id: source.id },
          data: { saves_count: { increment: 1 } },
        });
      }

      const cloned = await tx.routine.create({
        data: {
          trainer_id: isClient ? null : req.user.id,
          created_by_user_id: req.user.id,
          origin: isClient ? 'CLIENT' : 'TRAINER',
          name: clonedName,
          description: source.description,
          goal: source.goal,
          difficulty_level: source.difficulty_level,
          estimated_duration_weeks: source.estimated_duration_weeks,
          is_public: false,
          saves_count: 0,
          routine_day: {
            create: source.routine_day.map((day) => ({
              day_name: day.day_name,
              day_order: day.day_order,
              day_of_week: day.day_of_week,
              routine_exercise: {
                create: day.routine_exercise.map((re) => ({
                  exercise_id: re.exercise_id,
                  exercise_order: re.exercise_order,
                  sets: re.sets,
                  min_reps: re.min_reps,
                  max_reps: re.max_reps,
                  reps_range: re.reps_range,
                  target_weight_kg: re.target_weight_kg,
                  rest_time_seconds: re.rest_time_seconds ?? re.rest_seconds ?? 90,
                  rest_seconds: re.rest_seconds ?? re.rest_time_seconds ?? 90,
                  target_rpe: re.target_rpe,
                  notes: re.notes,
                })),
              },
            })),
          },
        },
        include: routineInclude,
      });

      let assignment = null;
      if (isClient && activate) {
        assignment = await activateRoutineForClientTx(tx, {
          clientId: req.user.id,
          routine: cloned,
        });
      }

      return { cloned, assignment };
    });

    const formatted = formatRoutineForMobile(result.cloned, {
      is_active: Boolean(result.assignment),
      assignment_id: result.assignment?.id ?? null,
    });

    res.status(201).json({
      message: 'Rutina clonada exitosamente',
      routine: formatted,
    });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }
    res.status(500).json({ error: 'Error al clonar la rutina' });
  }
};

// GET /api/routines (TRN ve sus rutinas creadas; ADM ve todas)
const getRoutines = async (req, res) => {
  try {
    const isTrainer = req.user.role_code === 'TRN';
    const where = isTrainer
      ? {
          OR: [
            { trainer_id: req.user.id },
            { created_by_user_id: req.user.id },
          ],
        }
      : {};

    const include = isTrainer
      ? {
          ...routineInclude,
          _count: {
            select: {
              routine_assignment: {
                where: {
                  status: 'ACTIVE',
                  users_routine_assignment_client_idTousers: {
                    trainer_client_trainer_client_client_idTousers: {
                      some: {
                        trainer_id: req.user.id,
                        status: 'ACTIVE',
                      },
                    },
                  },
                },
              },
            },
          },
        }
      : routineInclude;

    const routines = await prisma.routine.findMany({
      where,
      orderBy: { id: 'desc' },
      include,
    });

    const formatted = routines.map((routine) => {
      const mobile = formatRoutineForMobile(routine);
      const { _count, ...routineData } = routine;
      return {
        ...routineData,
        is_public: Boolean(routineData.is_public),
        saves_count: routineData.saves_count ?? 0,
        ...(isTrainer
          ? { assigned_clients_count: _count?.routine_assignment ?? 0 }
          : {}),
        trainer: mobile.trainer,
        days: mobile.days,
      };
    });

    res.status(200).json(formatted);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener rutinas' });
  }
};

// GET /api/routines/public (CLI, TRN, ADM)
const getPublicRoutines = async (req, res) => {
  try {
    const queryValidation = publicRoutinesQuerySchema.safeParse(req.query);
    if (!queryValidation.success) {
      return res.status(400).json({
        error: 'Parámetros de búsqueda inválidos',
        detalles: queryValidation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }

    const { search, goal, difficulty, days } = queryValidation.data;

    const where = {
      is_public: true,
      AND: [
        {
          OR: [
            { created_by: { role_code: { in: ['TRN', 'ADM'] } } },
            {
              created_by_user_id: null,
              users: { role_code: { in: ['TRN', 'ADM'] } },
            },
          ],
        },
      ],
    };

    if (search) {
      where.AND.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
        ],
      });
    }

    if (goal) {
      where.goal = goal;
    }

    if (difficulty) {
      where.difficulty_level = difficulty;
    }

    const routines = await prisma.routine.findMany({
      where,
      orderBy: [{ saves_count: 'desc' }, { id: 'desc' }],
      include: {
        users: { select: publicAuthorSelect },
        created_by: { select: publicAuthorSelect },
        routine_day: {
          orderBy: [{ day_of_week: 'asc' }, { day_order: 'asc' }],
          include: {
            routine_exercise: {
              orderBy: { exercise_order: 'asc' },
              include: { exercise: true },
            },
          },
        },
      },
    });

    const filtered =
      days != null
        ? routines.filter((r) => (r.routine_day?.length ?? 0) === days)
        : routines;

    const formatted = filtered.map((routine) => {
      const mobile = formatRoutineForMobile(routine);
      const authorUser = routine.created_by || routine.users;
      const author = authorUser
        ? {
            id: authorUser.id,
            first_name: authorUser.first_name,
            last_name: authorUser.last_name,
            full_name: `${authorUser.first_name} ${authorUser.last_name}`.trim(),
            avatar_id: authorUser.avatar_id ?? null,
            role_code: authorUser.role_code,
            specialty: authorUser.trainer_profile?.specialty ?? null,
          }
        : null;

      const days_count = mobile.days.length;
      const exercises_count = mobile.days.reduce((sum, d) => sum + d.exercises.length, 0);

      return {
        id: routine.id,
        name: routine.name,
        description: routine.description ?? null,
        goal: routine.goal,
        difficulty_level: routine.difficulty_level,
        origin: routine.origin || 'TRAINER',
        is_public: Boolean(routine.is_public),
        saves_count: routine.saves_count ?? 0,
        days_count,
        exercises_count,
        author,
        days: mobile.days,
      };
    });

    res.status(200).json(formatted);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener la biblioteca pública de rutinas' });
  }
};

// PATCH /api/routines/:id/visibility (TRN propias, ADM cualquiera)
const updateRoutineVisibility = async (req, res) => {
  try {
    if (req.user.role_code === 'CLI') {
      return res.status(403).json({
        error: 'Solo entrenadores y administradores pueden cambiar la visibilidad de una rutina',
      });
    }

    const params = routineIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }

    const validation = updateRoutineVisibilitySchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }

    const routineId = params.data.id;
    const existing = await prisma.routine.findUnique({ where: { id: routineId } });
    if (!existing) {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }

    if (
      req.user.role_code === 'TRN' &&
      existing.trainer_id !== req.user.id &&
      existing.created_by_user_id !== req.user.id
    ) {
      return res.status(403).json({
        error: 'No tienes permiso para cambiar la visibilidad de esta rutina',
      });
    }

    const updated = await prisma.routine.update({
      where: { id: routineId },
      data: { is_public: validation.data.is_public },
      select: {
        id: true,
        name: true,
        is_public: true,
        saves_count: true,
      },
    });

    res.status(200).json({
      message: updated.is_public
        ? 'Rutina publicada en la biblioteca pública'
        : 'Rutina ocultada de la biblioteca pública',
      routine: updated,
    });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }
    res.status(500).json({ error: 'Error al actualizar la visibilidad de la rutina' });
  }
};

// GET /api/routines/:id
const getRoutineById = async (req, res) => {
  try {
    const params = routineIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }

    const routine = await prisma.routine.findUnique({
      where: { id: params.data.id },
      include: routineInclude,
    });
    if (!routine) {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }

    const formatted = formatRoutineForMobile(routine);
    res.status(200).json({
      ...routine,
      is_public: Boolean(routine.is_public),
      saves_count: routine.saves_count ?? 0,
      trainer: formatted.trainer,
      days: formatted.days,
    });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Rutina no encontrada' });
    }
    res.status(500).json({ error: 'Error al obtener la rutina' });
  }
};

module.exports = {
  createRoutine,
  getMyRoutines,
  getPublicRoutines,
  activateRoutine,
  updateRoutine,
  updateRoutineVisibility,
  deleteRoutine,
  cloneRoutine,
  getRoutines,
  getRoutineById,
};
