const prisma = require('../config/prisma');
const {
  createTrainerProfileSchema,
  createClientProfileSchema,
  updateMyProfileSchema,
} = require('../schemas/profile.schema');
const {
  generateInviteCode,
  ensureTrainerInviteCode,
} = require('../utils/inviteCode');

const calculateAge = (birthDate) => {
  if (!birthDate) return null;
  const dob = new Date(birthDate);
  if (Number.isNaN(dob.getTime())) return null;
  const today = new Date();
  let age = today.getUTCFullYear() - dob.getUTCFullYear();
  const monthDiff = today.getUTCMonth() - dob.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age;
};

const buildFullProfileResponse = async (userId) => {
  const [user, latestHistory] = await Promise.all([
    prisma.users.findUnique({
      where: { id: userId },
      select: {
        id: true,
        first_name: true,
        last_name: true,
        email: true,
        role_code: true,
        avatar_id: true,
        gender: true,
        birth_date: true,
        profile_status: true,
        created_at: true,
        trainer_profile: true,
        client_profile: true,
        trainer_client_trainer_client_client_idTousers: {
          where: { status: { in: ['ACTIVE', 'PENDING'] } },
          orderBy: { assigned_at: 'desc' },
          take: 1,
          select: {
            trainer_id: true,
            status: true,
            assigned_at: true,
            users_trainer_client_trainer_idTousers: {
              select: {
                id: true,
                first_name: true,
                last_name: true,
                email: true,
                avatar_id: true,
                trainer_profile: {
                  select: {
                    specialty: true,
                    invite_code: true,
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.client_history.findFirst({
      where: { client_id: userId },
      orderBy: [{ recorded_date: 'desc' }, { id: 'desc' }],
      select: {
        weight_kg: true,
        body_fat_percentage: true,
        recorded_date: true,
      },
    }),
  ]);

  if (!user) return null;

  const latestWeightKg =
    latestHistory?.weight_kg != null ? Number(latestHistory.weight_kg) : null;

  const clientProfile = user.client_profile
    ? {
        ...user.client_profile,
        height_cm:
          user.client_profile.height != null ? Number(user.client_profile.height) : null,
        weight_kg: latestWeightKg,
        goal: user.client_profile.primary_goal ?? null,
        fitness_level: user.client_profile.experience_level ?? null,
      }
    : null;

  let ensuredInviteCode = user.trainer_profile?.invite_code ?? null;
  if (user.trainer_profile && !ensuredInviteCode) {
    ensuredInviteCode = await ensureTrainerInviteCode(user.trainer_profile);
  }

  const trainerProfile = user.trainer_profile
    ? {
        ...user.trainer_profile,
        invite_code: ensuredInviteCode,
        bio: user.trainer_profile.biography ?? null,
        experience_years: user.trainer_profile.years_experience ?? null,
      }
    : null;

  const rel = user.trainer_client_trainer_client_client_idTousers?.[0] || null;
  const trainerUser = rel?.users_trainer_client_trainer_idTousers || null;
  const linkedTrainer =
    rel && trainerUser
      ? {
          trainer_id: rel.trainer_id,
          first_name: trainerUser.first_name,
          last_name: trainerUser.last_name,
          full_name: `${trainerUser.first_name} ${trainerUser.last_name}`.trim(),
          email: trainerUser.email,
          avatar_id: trainerUser.avatar_id ?? null,
          specialty: trainerUser.trainer_profile?.specialty ?? null,
          status: rel.status,
          assigned_at: rel.assigned_at,
        }
      : null;

  return {
    id: user.id,
    first_name: user.first_name,
    last_name: user.last_name,
    email: user.email,
    role_code: user.role_code,
    avatar_id: user.avatar_id ?? null,
    gender: user.gender,
    birth_date: user.birth_date,
    age: calculateAge(user.birth_date),
    profile_status: user.profile_status,
    created_at: user.created_at,
    client_profile: clientProfile,
    trainer_profile: trainerProfile,
    linked_trainer: linkedTrainer,
  };
};

// POST /api/profiles/trainer  (solo TRN)
const createTrainerProfile = async (req, res) => {
  try {
    const validation = createTrainerProfileSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => i.message),
      });
    }

    // invite_code único COACH-XXXX; reintenta si colisiona
    let profile;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        profile = await prisma.trainer_profile.create({
          data: {
            ...validation.data,
            user_id: req.user.id,
            invite_code: generateInviteCode(),
          },
        });
        break;
      } catch (err) {
        const target = err.meta && err.meta.target;
        const isCodeCollision =
          err.code === 'P2002' && String(Array.isArray(target) ? target.join(',') : target).includes('invite_code');
        if (!isCodeCollision) throw err;
      }
    }
    if (!profile) {
      return res.status(500).json({ error: 'No se pudo generar un código de invitación único' });
    }

    res.status(201).json({ message: 'Perfil de entrenador creado', profile });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Ya tienes un perfil de entrenador' });
    }
    res.status(500).json({ error: 'Error al crear perfil de entrenador' });
  }
};

// POST /api/profiles/client  (solo CLI)
const createClientProfile = async (req, res) => {
  try {
    const validation = createClientProfileSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => i.message),
      });
    }

    const profile = await prisma.client_profile.create({
      data: {
        ...validation.data,
        user_id: req.user.id,
      },
    });

    res.status(201).json({ message: 'Perfil de cliente creado', profile });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Ya tienes un perfil de cliente' });
    }
    res.status(500).json({ error: 'Error al crear perfil de cliente' });
  }
};

// GET /api/profiles/me  (autenticado)
const getMyProfile = async (req, res) => {
  try {
    const profile = await buildFullProfileResponse(req.user.id);

    if (!profile) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    res.status(200).json(profile);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener perfil' });
  }
};

// PATCH /api/profiles/me  (autenticado)
const updateMyProfile = async (req, res) => {
  try {
    const validation = updateMyProfileSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }

    const data = validation.data;
    const userId = req.user.id;
    const roleCode = req.user.role_code;

    const userUpdate = {};
    if (data.first_name !== undefined) userUpdate.first_name = data.first_name;
    if (data.last_name !== undefined) userUpdate.last_name = data.last_name;
    if (data.avatar_id !== undefined) userUpdate.avatar_id = data.avatar_id;
    if (data.gender !== undefined) userUpdate.gender = data.gender;
    if (data.birth_date !== undefined) userUpdate.birth_date = new Date(`${data.birth_date}T00:00:00.000Z`);

    const clientUpdate = {};
    const resolvedHeight = data.height !== undefined ? data.height : data.height_cm;
    const resolvedGoal = data.primary_goal !== undefined ? data.primary_goal : data.goal;
    const resolvedLevel =
      data.experience_level !== undefined ? data.experience_level : data.fitness_level;

    if (resolvedHeight !== undefined) clientUpdate.height = resolvedHeight;
    if (data.initial_body_fat_percentage !== undefined) {
      clientUpdate.initial_body_fat_percentage = data.initial_body_fat_percentage;
    }
    if (resolvedGoal !== undefined) clientUpdate.primary_goal = resolvedGoal;
    if (resolvedLevel !== undefined) clientUpdate.experience_level = resolvedLevel;
    if (data.medical_condition !== undefined) clientUpdate.medical_condition = data.medical_condition;

    const trainerUpdate = {};
    const resolvedBio = data.biography !== undefined ? data.biography : data.bio;
    const resolvedYears =
      data.years_experience !== undefined ? data.years_experience : data.experience_years;

    if (data.specialty !== undefined) trainerUpdate.specialty = data.specialty;
    if (resolvedBio !== undefined) trainerUpdate.biography = resolvedBio;
    if (resolvedYears !== undefined) trainerUpdate.years_experience = resolvedYears;
    if (data.phone !== undefined) trainerUpdate.phone = data.phone;
    if (data.status !== undefined) trainerUpdate.status = data.status;

    await prisma.$transaction(async (tx) => {
      if (Object.keys(userUpdate).length > 0) {
        await tx.users.update({
          where: { id: userId },
          data: {
            ...userUpdate,
            updated_at: new Date(),
          },
        });
      }

      if (roleCode === 'CLI' && Object.keys(clientUpdate).length > 0) {
        await tx.client_profile.upsert({
          where: { user_id: userId },
          update: clientUpdate,
          create: {
            user_id: userId,
            ...clientUpdate,
          },
        });
      }

      if (roleCode === 'CLI' && data.weight_kg !== undefined) {
        const todayStr = new Date().toISOString().slice(0, 10);
        const todayDate = new Date(`${todayStr}T00:00:00.000Z`);
        const existingToday = await tx.client_history.findFirst({
          where: { client_id: userId, recorded_date: todayDate },
          orderBy: { id: 'desc' },
          select: { id: true },
        });

        if (existingToday) {
          await tx.client_history.update({
            where: { id: existingToday.id },
            data: { weight_kg: data.weight_kg },
          });
        } else {
          await tx.client_history.create({
            data: {
              client_id: userId,
              recorded_date: todayDate,
              weight_kg: data.weight_kg,
            },
          });
        }
      }

      if (roleCode === 'TRN' && Object.keys(trainerUpdate).length > 0) {
        const existingTrainer = await tx.trainer_profile.findUnique({
          where: { user_id: userId },
          select: { id: true, invite_code: true },
        });

        if (existingTrainer) {
          await tx.trainer_profile.update({
            where: { user_id: userId },
            data: {
              ...trainerUpdate,
              ...(existingTrainer.invite_code ? {} : { invite_code: generateInviteCode() }),
            },
          });
        } else if (trainerUpdate.specialty) {
          await tx.trainer_profile.create({
            data: {
              user_id: userId,
              ...trainerUpdate,
              invite_code: generateInviteCode(),
            },
          });
        } else {
          const err = new Error('MISSING_TRAINER_SPECIALTY');
          err.statusCode = 400;
          throw err;
        }
      }
    });

    const updatedProfile = await buildFullProfileResponse(userId);
    res.status(200).json({
      message: 'Perfil actualizado',
      user: updatedProfile,
    });
  } catch (error) {
    if (error.message === 'MISSING_TRAINER_SPECIALTY') {
      return res.status(400).json({
        error: 'Para crear el perfil de entrenador por primera vez debes incluir specialty',
      });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.status(500).json({ error: 'Error al actualizar perfil' });
  }
};

module.exports = {
  createTrainerProfile,
  createClientProfile,
  getMyProfile,
  updateMyProfile,
};
