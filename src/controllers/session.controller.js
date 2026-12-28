const prisma = require('../config/prisma');
const {
  createSessionSchema,
  clientIdParamSchema,
  sessionIdParamSchema,
  reviewSessionSchema,
} = require('../schemas/session.schema');
const { canAccessClient } = require('../middlewares/access.helper');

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
      start_time,
      end_time,
      status,
      perceived_exertion,
      notes,
      sets,
    } = validation.data;

    const resolvedSessionDate = session_date
      ? new Date(session_date)
      : new Date((start_time || new Date().toISOString()).slice(0, 10));

    const session = await prisma.$transaction(async (tx) => {
      const assignment = await tx.routine_assignment.findUnique({
        where: { id: assignment_id },
        select: { id: true, client_id: true, routine_id: true, status: true },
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

      if (assignment.status !== 'ACTIVE') {
        const err = new Error('La asignación no está ACTIVE');
        err.statusCode = 409;
        throw err;
      }

      const day = await tx.routine_day.findUnique({
        where: { id: routine_day_id },
        select: { routine_id: true },
      });
      if (!day || day.routine_id !== assignment.routine_id) {
        const err = new Error('El día indicado no pertenece a la rutina de la asignación');
        err.statusCode = 400;
        throw err;
      }

      const reIds = [...new Set(sets.map((s) => s.routine_exercise_id))];
      const validEx = await tx.routine_exercise.findMany({
        where: { id: { in: reIds }, routine_day_id },
        select: { id: true },
      });
      if (validEx.length !== reIds.length) {
        const err = new Error('Algún routine_exercise_id no pertenece al día indicado');
        err.statusCode = 400;
        throw err;
      }

      const created = await tx.workout_session.create({
        data: {
          assignment_id,
          routine_day_id,
          client_id: req.user.id,
          session_date: resolvedSessionDate,
          start_time: start_time ? new Date(start_time) : undefined,
          end_time: end_time ? new Date(end_time) : undefined,
          status: status || 'COMPLETED',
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

    // Anti-IDOR: CLI solo lo propio; TRN solo clientes vinculados
    if (!(await canAccessClient(req.user, clientId))) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }

    const sessions = await prisma.workout_session.findMany({
      where: { client_id: clientId },
      orderBy: [{ session_date: 'desc' }, { id: 'desc' }],
      include: {
        routine_day: {
          include: {
            routine: {
              select: { id: true, name: true, goal: true, origin: true },
            },
          },
        },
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

    const enrichedSessions = sessions.map((session) => {
      let totalVolume = 0;
      let completedSetsCount = 0;

      for (const s of session.set_record) {
        if (s.completed === false) continue;
        completedSetsCount += 1;
        if (s.weight_kg !== null && s.weight_kg !== undefined) {
          const w = Number(s.weight_kg);
          if (Number.isFinite(w)) {
            totalVolume += w * (Number(s.reps_performed) || 0);
          }
        }
      }

      let durationMinutes = null;
      if (session.start_time && session.end_time) {
        const diffMs = new Date(session.end_time).getTime() - new Date(session.start_time).getTime();
        if (Number.isFinite(diffMs) && diffMs >= 0) {
          durationMinutes = Math.round(diffMs / 60000);
        }
      }

      return {
        ...session,
        routine_name: session.routine_day?.routine?.name ?? null,
        day_name: session.routine_day?.day_name ?? null,
        total_volume_kg: Math.round(totalVolume * 100) / 100,
        duration_minutes: durationMinutes,
        completed_sets_count: completedSetsCount,
        total_sets_count: session.set_record.length,
      };
    });

    res.status(200).json(enrichedSessions);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener sesiones' });
  }
};

// PATCH /api/sessions/:sessionId/review  (solo TRN)
const reviewSession = async (req, res) => {
  try {
    const paramValidation = sessionIdParamSchema.safeParse(req.params);
    if (!paramValidation.success) {
      return res.status(400).json({
        error: 'ID de sesión inválido',
        detalles: paramValidation.error.issues.map((i) => i.message),
      });
    }

    const bodyValidation = reviewSessionSchema.safeParse(req.body ?? {});
    if (!bodyValidation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: bodyValidation.error.issues.map((i) => i.message),
      });
    }

    const { sessionId } = paramValidation.data;
    const { feedback, send_to_chat } = bodyValidation.data;

    const existingSession = await prisma.workout_session.findUnique({
      where: { id: sessionId },
      include: {
        routine_day: {
          select: {
            day_name: true,
            routine: { select: { name: true } },
          },
        },
      },
    });

    if (!existingSession) {
      return res.status(404).json({ error: 'Sesión no encontrada' });
    }

    const relation = await prisma.trainer_client.findUnique({
      where: {
        trainer_id_client_id: {
          trainer_id: req.user.id,
          client_id: existingSession.client_id,
        },
      },
      select: { status: true },
    });

    if (!relation || relation.status !== 'ACTIVE') {
      return res.status(403).json({
        error: 'Acceso denegado: el cliente no tiene una relación ACTIVE contigo',
      });
    }

    const hasFeedbackText = typeof feedback === 'string' && feedback.length > 0;
    const shouldSendToChat = hasFeedbackText && send_to_chat !== false;
    const nextFeedback =
      req.body && Object.prototype.hasOwnProperty.call(req.body, 'feedback')
        ? feedback ?? null
        : existingSession.trainer_feedback ?? null;

    const result = await prisma.$transaction(async (tx) => {
      const updatedSession = await tx.workout_session.update({
        where: { id: sessionId },
        data: {
          trainer_reviewed_at: new Date(),
          trainer_feedback: nextFeedback,
        },
        select: {
          id: true,
          client_id: true,
          routine_day_id: true,
          session_date: true,
          status: true,
          perceived_exertion: true,
          notes: true,
          trainer_reviewed_at: true,
          trainer_feedback: true,
        },
      });

      let chatMessage = null;
      if (shouldSendToChat) {
        const dayLabel = existingSession.routine_day?.day_name || 'Sesión';
        chatMessage = await tx.direct_message.create({
          data: {
            sender_id: req.user.id,
            receiver_id: existingSession.client_id,
            content: `[Revisión · ${dayLabel}] ${feedback}`,
          },
          select: {
            id: true,
            sender_id: true,
            receiver_id: true,
            content: true,
            is_read: true,
            created_at: true,
          },
        });
      }

      return { updatedSession, chatMessage };
    });

    res.status(200).json({
      message: 'Sesión revisada',
      session: result.updatedSession,
      chat_message: result.chatMessage,
    });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Sesión no encontrada' });
    }
    res.status(500).json({ error: 'Error al registrar la revisión de la sesión' });
  }
};

module.exports = { createSession, getClientSessions, reviewSession };
