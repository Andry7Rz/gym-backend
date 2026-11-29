const prisma = require('../config/prisma');
const { createTrainerProfileSchema, createClientProfileSchema } = require('../schemas/profile.schema');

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

    const profile = await prisma.trainer_profile.create({
      data: {
        ...validation.data,
        user_id: req.user.id,
      },
    });

    res.status(201).json({ message: 'Perfil de entrenador creado', profile });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Ya tienes un perfil de entrenador' });
    }
    res.status(500).json({ error: 'Error al crear perfil de entrenador', detalle: error.message });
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
    res.status(500).json({ error: 'Error al crear perfil de cliente', detalle: error.message });
  }
};

// GET /api/profiles/me  (autenticado)
const getMyProfile = async (req, res) => {
  try {
    const user = await prisma.users.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        first_name: true,
        last_name: true,
        email: true,
        gender: true,
        birth_date: true,
        role_code: true,
        profile_status: true,
        created_at: true,
        trainer_profile: true,
        client_profile: true,
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    res.status(200).json(user);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener perfil', detalle: error.message });
  }
};

module.exports = { createTrainerProfile, createClientProfile, getMyProfile };
