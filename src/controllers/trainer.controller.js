const prisma = require('../config/prisma');
const {
  listTrainersQuerySchema,
  trainerIdParamSchema,
  myClientsQuerySchema,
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
          },
        },
      },
    });

    const clients = links
      .map((link) => {
        const client = link.users_trainer_client_client_idTousers;
        const activeAssignment =
          client.routine_assignment_routine_assignment_client_idTousers?.[0] || null;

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

module.exports = {
  listTrainers,
  getTrainerPublicProfile,
  requestTrainerById,
  unlinkFromTrainer,
  getMyClientsOverview,
};
