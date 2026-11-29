const prisma = require('../config/prisma');
const { createSessionSchema, clientIdParamSchema } = require('../schemas/session.schema');

// POST /api/sessions
const createSession = async (req, res) => {
  try {
    const validation = createSessionSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => i.message),
      });
    }

    const {
      assignment_id,
      routine_day_id,
      session_date,
      perceived_exertion,
      notes,
      sets,
    } = validation.data;

    const session = await prisma.$transaction(async (tx) => {
      const assignment = await tx.routine_assignment.findUnique({
        where: { id: assignment_id },
        select: { id: true, client_id: true },
      });

      if (!assignment) {
        const err = new Error('Asignación no encontrada');
        err.statusCode = 404;
        throw err;
      }

      if (assignment.client_id !== req.user.id) {
        const err = new Error('No puedes registrar sesiones para una asignación de otro cliente');
        err.statusCode = 403;
        throw err;
      }

      const created = await tx.workout_session.create({
        data: {
          assignment_id,
          routine_day_id,
          client_id: req.user.id,
          session_date: new Date(session_date),
          perceived_exertion,
          notes,
        },
      });

      await tx.set_record.createMany({
        data: sets.map((s) => ({
          session_id: created.id,
          routine_exercise_id: s.routine_exercise_id,
          set_number: s.set_number,
          reps_performed: s.reps_performed,
          weight_kg: s.weight_kg,
          completed: s.completed,
        })),
      });

      return tx.workout_session.findUnique({
        where: { id: created.id },
        include: {
          set_record: {
            orderBy: [{ routine_exercise_id: 'asc' }, { set_number: 'asc' }],
          },
        },
      });
    });

    res.status(201).json({
      message: 'Sesión registrada',
      session,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    if (error.code === 'P2002') {
      return res.status(409).json({
        error: 'Serie duplicada para esta sesión y ejercicio',
      });
    }
    if (error.code === 'P2003' || error.code === 'P2025') {
      return res.status(404).json({
        error: 'Referencia no encontrada (routine_day o routine_exercise)',
      });
    }
    res.status(500).json({ error: 'Error al registrar sesión' });
  }
};

// GET /api/sessions/client/:clientId
const getClientSessions = async (req, res) => {
  try {
    const paramValidation = clientIdParamSchema.safeParse(req.params);
    if (!paramValidation.success) {
      return res.status(400).json({
        error: 'Parámetro inválido',
        detalles: paramValidation.error.issues.map((i) => i.message),
      });
    }

    const { clientId } = paramValidation.data;

    // Anti-IDOR: un cliente solo puede consultar sus propias sesiones
    if (req.user.role_code === 'CLI' && req.user.id !== clientId) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const sessions = await prisma.workout_session.findMany({
      where: { client_id: clientId },
      orderBy: [{ session_date: 'desc' }, { id: 'desc' }],
      include: {
        routine_day: true,
        set_record: {
          orderBy: [{ routine_exercise_id: 'asc' }, { set_number: 'asc' }],
          include: {
            routine_exercise: {
              include: { exercise: true },
            },
          },
        },
      },
    });

    res.status(200).json(sessions);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener sesiones' });
  }
};

module.exports = { createSession, getClientSessions };
