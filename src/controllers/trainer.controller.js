const prisma = require('../config/prisma');
const {
  listTrainersQuerySchema,
  trainerIdParamSchema,
  myClientsQuerySchema,
  clientIdParamSchema,
  updateClientNotesSchema,
} = require('../schemas/trainer.schema');

const mapRelationshipStatus = (status) => {
  if (status === 'ACTIVE' || status === 'PENDING') return status;
  return null;
};

// GET /api/trainers  (CLI, TRN, ADM)
const listTrainers = async (req, res) => {
  try {
    const query = listTrainersQuerySchema.safeParse(req.query);
    if (!query.success) {
      return res.status(400).json({
        error: 'Filtros inválidos',
        detalles: query.error.issues.map((i) => i.message),
      });
    }

    const { search, specialty } = query.data;

    const where = {
      role_code: 'TRN',
      profile_status: 'ACTIVE',
      trainer_profile: {
        is: {
          ...(specialty ? { specialty } : {}),
        },
      },
    };

    if (search) {
      const tokens = search.split(/\s+/).filter(Boolean);
      const orConditions = [
        { first_name: { contains: search, mode: 'insensitive' } },
        { last_name: { contains: search, mode: 'insensitive' } },
        { trainer_profile: { is: { biography: { contains: search, mode: 'insensitive' } } } },
      ];

      if (tokens.length > 1) {
        orConditions.push({
          AND: tokens.map((token) => ({
            OR: [
              { first_name: { contains: token, mode: 'insensitive' } },
              { last_name: { contains: token, mode: 'insensitive' } },
            ],
          })),
        });
      }

      where.OR = orConditions;
    }

    const trainers = await prisma.users.findMany({
      where,
      orderBy: [{ first_name: 'asc' }, { last_name: 'asc' }],
      select: {
        id: true,
        first_name: true,
        last_name: true,
        avatar_id: true,
        trainer_profile: {
          select: {
            specialty: true,
            biography: true,
            years_experience: true,
            status: true,
          },
        },
        _count: {
          select: {
            trainer_client_trainer_client_trainer_idTousers: {
              where: { status: 'ACTIVE' },
            },
          },
        },
        ...(req.user.role_code === 'CLI'
          ? {
              trainer_client_trainer_client_trainer_idTousers: {
                where: { client_id: req.user.id },
                select: { status: true },
                take: 1,
              },
            }
          : {}),
      },
    });

    const directory = trainers.map((t) => {
      const rel = t.trainer_client_trainer_client_trainer_idTousers?.[0];
      return {
        trainer_id: t.id,
        first_name: t.first_name,
        last_name: t.last_name,
        full_name: `${t.first_name} ${t.last_name}`.trim(),
        avatar_id: t.avatar_id ?? null,
        specialty: t.trainer_profile?.specialty ?? null,
        bio: t.trainer_profile?.biography ?? null,
        experience_years: t.trainer_profile?.years_experience ?? null,
        status: t.trainer_profile?.status ?? 'AVAILABLE',
        active_clients_count: t._count.trainer_client_trainer_client_trainer_idTousers,
        relationship_status:
          req.user.role_code === 'CLI' ? mapRelationshipStatus(rel?.status) : null,
      };
    });

    res.status(200).json(directory);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener el directorio de entrenadores' });
  }
};

// GET /api/trainers/:trainerId  (CLI, TRN, ADM)
const getTrainerPublicProfile = async (req, res) => {
  try {
    const params = trainerIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID de entrenador inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }

    const { trainerId } = params.data;

    const trainer = await prisma.users.findFirst({
      where: {
        id: trainerId,
        role_code: 'TRN',
        profile_status: 'ACTIVE',
        trainer_profile: { isNot: null },
      },
      select: {
        id: true,
        first_name: true,
        last_name: true,
        email: true,
        avatar_id: true,
        trainer_profile: {
          select: {
            specialty: true,
            biography: true,
            years_experience: true,
            phone: true,
            status: true,
          },
        },
        _count: {
          select: {
            trainer_client_trainer_client_trainer_idTousers: {
              where: { status: 'ACTIVE' },
            },
          },
        },
        ...(req.user.role_code === 'CLI'
          ? {
              trainer_client_trainer_client_trainer_idTousers: {
                where: { client_id: req.user.id },
                select: { status: true },
                take: 1,
              },
            }
          : {}),
      },
    });

    if (!trainer) {
      return res.status(404).json({ error: 'Entrenador no encontrado' });
    }

    const rel = trainer.trainer_client_trainer_client_trainer_idTousers?.[0];
    const relationshipStatus =
      req.user.role_code === 'CLI' ? mapRelationshipStatus(rel?.status) : null;

    const canSeeContact =
      relationshipStatus === 'ACTIVE' ||
      req.user.id === trainer.id ||
      req.user.role_code === 'ADM';

    res.status(200).json({
      trainer_id: trainer.id,
      first_name: trainer.first_name,
      last_name: trainer.last_name,
      full_name: `${trainer.first_name} ${trainer.last_name}`.trim(),
      avatar_id: trainer.avatar_id ?? null,
      specialty: trainer.trainer_profile?.specialty ?? null,
      bio: trainer.trainer_profile?.biography ?? null,
      experience_years: trainer.trainer_profile?.years_experience ?? null,
      status: trainer.trainer_profile?.status ?? 'AVAILABLE',
      active_clients_count: trainer._count.trainer_client_trainer_client_trainer_idTousers,
      relationship_status: relationshipStatus,
      email: canSeeContact ? trainer.email : null,
      phone: canSeeContact ? trainer.trainer_profile?.phone ?? null : null,
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener el perfil del entrenador' });
  }
};

// POST /api/trainers/:trainerId/request  (solo CLI)
const requestTrainerById = async (req, res) => {
  try {
    const params = trainerIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID de entrenador inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }

    const { trainerId } = params.data;

    const trainer = await prisma.users.findFirst({
      where: {
        id: trainerId,
        role_code: 'TRN',
        profile_status: 'ACTIVE',
        trainer_profile: { isNot: null },
      },
      select: { id: true },
    });

    if (!trainer) {
      return res.status(404).json({ error: 'Entrenador no encontrado' });
    }

    const existing = await prisma.trainer_client.findUnique({
      where: {
        trainer_id_client_id: {
          trainer_id: trainerId,
          client_id: req.user.id,
        },
      },
    });

    if (existing) {
      if (existing.status === 'ACTIVE') {
        return res.status(409).json({ error: 'Ya estás vinculado con este entrenador' });
      }
      if (existing.status === 'PENDING') {
        return res.status(409).json({ error: 'Ya tienes una solicitud pendiente con este entrenador' });
      }

      const link = await prisma.trainer_client.update({
        where: {
          trainer_id_client_id: {
            trainer_id: trainerId,
            client_id: req.user.id,
          },
        },
        data: {
          status: 'PENDING',
          assigned_at: new Date(),
        },
      });
      return res.status(201).json({ message: 'Solicitud enviada', link });
    }

    const link = await prisma.trainer_client.create({
      data: {
        trainer_id: trainerId,
        client_id: req.user.id,
        status: 'PENDING',
      },
    });

    res.status(201).json({ message: 'Solicitud enviada', link });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Ya existe una solicitud o vinculación con este entrenador' });
    }
    res.status(500).json({ error: 'Error al enviar solicitud de vinculación' });
  }
};

// DELETE /api/trainers/:trainerId/link  (solo CLI)
const unlinkFromTrainer = async (req, res) => {
  try {
    const params = trainerIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID de entrenador inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }

    const trainer_id = params.data.trainerId;
    const client_id = req.user.id;

    const existing = await prisma.trainer_client.findUnique({
      where: { trainer_id_client_id: { trainer_id, client_id } },
    });

    if (!existing || !['ACTIVE', 'PENDING'].includes(existing.status)) {
      return res.status(404).json({ error: 'No existe una solicitud pendiente o vinculación activa con este entrenador' });
    }

    if (existing.status === 'PENDING') {
      await prisma.trainer_client.delete({
        where: { trainer_id_client_id: { trainer_id, client_id } },
      });
      return res.status(200).json({
        message: 'Solicitud cancelada',
        action: 'CANCELLED',
        trainer_id,
        client_id,
      });
    }

    await prisma.trainer_client.update({
      where: { trainer_id_client_id: { trainer_id, client_id } },
      data: { status: 'INACTIVE' },
    });

    res.status(200).json({
      message: 'Vinculación finalizada',
      action: 'UNLINKED',
      trainer_id,
      client_id,
    });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Vinculación no encontrada' });
    }
    res.status(500).json({ error: 'Error al cancelar o finalizar la vinculación' });
  }
};

// GET /api/trainers/me/clients  (solo TRN)
const getMyClientsOverview = async (req, res) => {
  try {
    const query = myClientsQuerySchema.safeParse(req.query);
    if (!query.success) {
      return res.status(400).json({
        error: 'Filtro inválido',
        detalles: query.error.issues.map((i) => i.message),
      });
    }

    const statusFilter = query.data.status
      ? query.data.status
      : { in: ['ACTIVE', 'PENDING'] };

    const links = await prisma.trainer_client.findMany({
      where: {
        trainer_id: req.user.id,
        status: statusFilter,
      },
      orderBy: { assigned_at: 'desc' },
      include: {
        users_trainer_client_client_idTousers: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
            avatar_id: true,
            client_profile: {
              select: {
                primary_goal: true,
                experience_level: true,
              },
            },
            routine_assignment_routine_assignment_client_idTousers: {
              where: {
                trainer_id: req.user.id,
                status: 'ACTIVE',
              },
              orderBy: [{ start_date: 'desc' }, { id: 'desc' }],
              take: 1,
              select: {
                id: true,
                routine_id: true,
                start_date: true,
                end_date: true,
                routine: {
                  select: {
                    name: true,
                  },
                },
              },
            },
            workout_session: {
              where: { status: 'COMPLETED' },
              orderBy: [{ session_date: 'desc' }, { id: 'desc' }],
              take: 1,
              select: {
                session_date: true,
              },
            },
          },
        },
      },
    });

    const clients = links
      .map((link) => {
        const client = link.users_trainer_client_client_idTousers;
        const activeAssignment =
          client.routine_assignment_routine_assignment_client_idTousers?.[0] || null;
        const latestSession = client.workout_session?.[0] || null;

        return {
          client_id: client.id,
          first_name: client.first_name,
          last_name: client.last_name,
          full_name: `${client.first_name} ${client.last_name}`.trim(),
          avatar_id: client.avatar_id ?? null,
          email: client.email,
          status: link.status,
          goal: client.client_profile?.primary_goal ?? null,
          fitness_level: client.client_profile?.experience_level ?? null,
          assigned_at: link.assigned_at,
          trainer_notes: link.trainer_notes ?? null,
          last_session_date: latestSession?.session_date ?? null,
          has_active_routine: Boolean(activeAssignment),
          active_routine: activeAssignment
            ? {
                assignment_id: activeAssignment.id,
                routine_id: activeAssignment.routine_id,
                routine_name: activeAssignment.routine?.name ?? null,
                start_date: activeAssignment.start_date,
                end_date: activeAssignment.end_date,
              }
            : null,
        };
      })
      .sort((a, b) => {
        if (a.status === 'PENDING' && b.status !== 'PENDING') return -1;
        if (a.status !== 'PENDING' && b.status === 'PENDING') return 1;
        return 0;
      });

    res.status(200).json(clients);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener la lista de clientes' });
  }
};

// GET /api/trainers/me/activity  (solo TRN)
const getMyActivity = async (req, res) => {
  try {
    const trainerId = req.user.id;

    const activeLinks = await prisma.trainer_client.findMany({
      where: {
        trainer_id: trainerId,
        status: 'ACTIVE',
      },
      include: {
        users_trainer_client_client_idTousers: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            avatar_id: true,
            routine_assignment_routine_assignment_client_idTousers: {
              where: {
                trainer_id: trainerId,
                status: 'ACTIVE',
              },
              take: 1,
              select: { id: true },
            },
            workout_session: {
              where: { status: 'COMPLETED' },
              orderBy: [{ session_date: 'desc' }, { id: 'desc' }],
              take: 1,
              select: {
                id: true,
                session_date: true,
                perceived_exertion: true,
                routine_day: {
                  select: { day_name: true },
                },
              },
            },
          },
        },
      },
    });

    if (activeLinks.length === 0) {
      return res.status(200).json({
        summary: {
          pending_reviews_count: 0,
          active_clients_count: 0,
          inactive_clients_count: 0,
          high_rpe_count: 0,
          clients_without_routine_count: 0,
        },
        alerts: [],
        recent_sessions: [],
      });
    }

    const activeClientIds = activeLinks.map((l) => l.client_id);

    const [recentSessionsRaw, pendingReviewsCount] = await Promise.all([
      prisma.workout_session.findMany({
        where: {
          client_id: { in: activeClientIds },
          status: 'COMPLETED',
        },
        orderBy: [{ session_date: 'desc' }, { id: 'desc' }],
        take: 20,
        include: {
          users: {
            select: {
              id: true,
              first_name: true,
              last_name: true,
              avatar_id: true,
            },
          },
          routine_day: {
            include: {
              routine: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
          set_record: {
            orderBy: [{ routine_exercise_id: 'asc' }, { set_number: 'asc' }],
            include: {
              routine_exercise: {
                select: {
                  id: true,
                  exercise_id: true,
                  exercise: {
                    select: {
                      id: true,
                      name: true,
                      muscle_group: true,
                    },
                  },
                },
              },
            },
          },
        },
      }),
      prisma.workout_session.count({
        where: {
          client_id: { in: activeClientIds },
          status: 'COMPLETED',
          trainer_reviewed_at: null,
        },
      }),
    ]);

    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

    const diffDaysFromToday = (dateValue) => {
      if (!dateValue) return null;
      const d = new Date(dateValue);
      if (Number.isNaN(d.getTime())) return null;
      const targetUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      return Math.max(0, Math.floor((todayUtc - targetUtc) / MS_PER_DAY));
    };

    const inactiveAlerts = [];
    const highRpeAlerts = [];
    const noRoutineAlerts = [];

    for (const link of activeLinks) {
      const client = link.users_trainer_client_client_idTousers;
      const fullName = `${client.first_name} ${client.last_name}`.trim();
      const avatarId = client.avatar_id ?? null;
      const hasActiveRoutine =
        (client.routine_assignment_routine_assignment_client_idTousers?.length ?? 0) > 0;
      const lastSession = client.workout_session?.[0] ?? null;
      const daysSinceLast = lastSession ? diffDaysFromToday(lastSession.session_date) : null;

      if (!lastSession) {
        inactiveAlerts.push({
          client_id: client.id,
          full_name: fullName,
          avatar_id: avatarId,
          reason: 'INACTIVE',
          detail: 'Aún no ha registrado entrenamientos',
        });
      } else if (daysSinceLast !== null && daysSinceLast >= 5) {
        inactiveAlerts.push({
          client_id: client.id,
          full_name: fullName,
          avatar_id: avatarId,
          reason: 'INACTIVE',
          detail: `Lleva ${daysSinceLast} días sin entrenar`,
        });
      }

      if (
        lastSession &&
        lastSession.perceived_exertion !== null &&
        lastSession.perceived_exertion >= 9 &&
        (daysSinceLast === null || daysSinceLast <= 14)
      ) {
        const dayLabel = lastSession.routine_day?.day_name || 'su última sesión';
        highRpeAlerts.push({
          client_id: client.id,
          full_name: fullName,
          avatar_id: avatarId,
          reason: 'HIGH_RPE',
          detail: `RPE ${lastSession.perceived_exertion}/10 en ${dayLabel}`,
        });
      }

      if (!hasActiveRoutine) {
        noRoutineAlerts.push({
          client_id: client.id,
          full_name: fullName,
          avatar_id: avatarId,
          reason: 'NO_ROUTINE',
          detail: 'Sin rutina activa asignada',
        });
      }
    }

    const recentSessions = recentSessionsRaw.map((session) => {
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
        const diffMs =
          new Date(session.end_time).getTime() - new Date(session.start_time).getTime();
        if (Number.isFinite(diffMs) && diffMs >= 0) {
          durationMinutes = Math.round(diffMs / 60000);
        }
      }

      return {
        id: session.id,
        client: {
          id: session.users.id,
          full_name: `${session.users.first_name} ${session.users.last_name}`.trim(),
          avatar_id: session.users.avatar_id ?? null,
        },
        routine_name: session.routine_day?.routine?.name ?? null,
        day_name: session.routine_day?.day_name ?? null,
        session_date: session.session_date,
        duration_minutes: durationMinutes,
        total_volume_kg: Math.round(totalVolume * 100) / 100,
        completed_sets_count: completedSetsCount,
        perceived_exertion: session.perceived_exertion ?? null,
        notes: session.notes ?? null,
        trainer_reviewed_at: session.trainer_reviewed_at ?? null,
        trainer_feedback: session.trainer_feedback ?? null,
        set_record: session.set_record.map((s) => ({
          id: s.id,
          routine_exercise_id: s.routine_exercise_id,
          set_number: s.set_number,
          reps_performed: s.reps_performed,
          weight_kg:
            s.weight_kg !== null && s.weight_kg !== undefined ? Number(s.weight_kg) : null,
          completed: s.completed !== false,
          routine_exercise: s.routine_exercise
            ? {
                id: s.routine_exercise.id,
                exercise_id: s.routine_exercise.exercise_id,
                exercise: s.routine_exercise.exercise
                  ? {
                      id: s.routine_exercise.exercise.id,
                      name: s.routine_exercise.exercise.name,
                      muscle_group: s.routine_exercise.exercise.muscle_group,
                    }
                  : null,
              }
            : null,
        })),
      };
    });

    res.status(200).json({
      summary: {
        pending_reviews_count: pendingReviewsCount,
        active_clients_count: activeLinks.length,
        inactive_clients_count: inactiveAlerts.length,
        high_rpe_count: highRpeAlerts.length,
        clients_without_routine_count: noRoutineAlerts.length,
      },
      alerts: [...highRpeAlerts, ...inactiveAlerts, ...noRoutineAlerts],
      recent_sessions: recentSessions,
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener la actividad del entrenador' });
  }
};

// PATCH /api/trainers/me/clients/:clientId/notes  (solo TRN)
const updateClientNotes = async (req, res) => {
  try {
    const params = clientIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID de cliente inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }

    const body = updateClientNotesSchema.safeParse(req.body ?? {});
    if (!body.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: body.error.issues.map((i) => i.message),
      });
    }

    const trainer_id = req.user.id;
    const client_id = params.data.clientId;

    const existing = await prisma.trainer_client.findUnique({
      where: { trainer_id_client_id: { trainer_id, client_id } },
      select: { status: true },
    });

    if (!existing || !['ACTIVE', 'PENDING'].includes(existing.status)) {
      return res.status(404).json({
        error: 'No existe una relación ACTIVE o PENDING con este alumno',
      });
    }

    const updated = await prisma.trainer_client.update({
      where: { trainer_id_client_id: { trainer_id, client_id } },
      data: { trainer_notes: body.data.trainer_notes },
      select: {
        trainer_id: true,
        client_id: true,
        status: true,
        trainer_notes: true,
      },
    });

    res.status(200).json({
      message: 'Notas del alumno actualizadas',
      client_id: updated.client_id,
      trainer_notes: updated.trainer_notes,
    });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Relación con el alumno no encontrada' });
    }
    res.status(500).json({ error: 'Error al guardar las notas del alumno' });
  }
};

module.exports = {
  listTrainers,
  getTrainerPublicProfile,
  requestTrainerById,
  unlinkFromTrainer,
  getMyClientsOverview,
  getMyActivity,
  updateClientNotes,
};
