const prisma = require('../config/prisma');
const {
  createTrainerClientSchema,
  requestTrainerSchema,
  clientIdParamSchema,
  updateStatusSchema,
} = require('../schemas/trainerClient.schema');

// POST /api/trainer-client  (TRN, ADM)
const createTrainerClient = async (req, res) => {
  try {
    const validation = createTrainerClientSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => i.message),
      });
    }

    // Resolver trainer_id según el rol del usuario autenticado
    let trainer_id;
    if (req.user.role_code === 'TRN') {
      trainer_id = req.user.id;
    } else {
      // ADM debe enviar trainer_id en el body
      if (!validation.data.trainer_id) {
        return res.status(400).json({ error: 'trainer_id es requerido para administradores' });
      }
      trainer_id = validation.data.trainer_id;
    }

    // Validar que trainer_id exista y tenga rol TRN
    const trainer = await prisma.users.findUnique({ where: { id: trainer_id } });
    if (!trainer) {
      return res.status(404).json({ error: 'Entrenador no encontrado' });
    }
    if (trainer.role_code !== 'TRN') {
      return res.status(400).json({ error: 'El usuario no tiene rol de entrenador' });
    }

    // Validar que client_id exista y tenga rol CLI
    const client = await prisma.users.findUnique({ where: { id: validation.data.client_id } });
    if (!client) {
      return res.status(404).json({ error: 'Cliente no encontrado' });
    }
    if (client.role_code !== 'CLI') {
      return res.status(400).json({ error: 'El usuario no tiene rol de cliente' });
    }

    const link = await prisma.trainer_client.create({
      data: {
        trainer_id,
        client_id: validation.data.client_id,
      },
    });

    res.status(201).json({ message: 'Vinculación creada', link });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Esta vinculación ya existe' });
    }
    res.status(500).json({ error: 'Error al crear vinculación' });
  }
};

// GET /api/trainer-client/my-clients  (solo TRN)
const getMyClients = async (req, res) => {
  try {
    const links = await prisma.trainer_client.findMany({
      where: {
        ...(req.user.role_code === 'TRN' ? { trainer_id: req.user.id } : {}),
        status: 'ACTIVE',
      },
      include: {
        users_trainer_client_client_idTousers: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
            gender: true,
            birth_date: true,
            client_profile: true,
          },
        },
      },
    });

    res.status(200).json(links);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener clientes' });
  }
};

// POST /api/trainer-client/request  (solo CLI)
const requestTrainer = async (req, res) => {
  try {
    const validation = requestTrainerSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => i.message),
      });
    }

    const trainerProfile = await prisma.trainer_profile.findUnique({
      where: { invite_code: validation.data.invite_code },
    });
    if (!trainerProfile) {
      return res.status(404).json({ error: 'Código de invitación no válido' });
    }

    const clientProfile = await prisma.client_profile.findUnique({ where: { user_id: req.user.id } });
    if (!clientProfile) {
      return res.status(400).json({ error: 'Debes crear tu perfil de cliente antes de solicitar un entrenador' });
    }

    const link = await prisma.trainer_client.create({
      data: {
        trainer_id: trainerProfile.user_id,
        client_id: req.user.id,
        status: 'PENDING',
      },
    });

    res.status(201).json({ message: 'Solicitud enviada', link });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Ya existe una solicitud o vinculación con este entrenador' });
    }
    res.status(500).json({ error: 'Error al enviar solicitud' });
  }
};

// GET /api/trainer-client/pending  (solo TRN)
const getPendingRequests = async (req, res) => {
  try {
    const requests = await prisma.trainer_client.findMany({
      where: { trainer_id: req.user.id, status: 'PENDING' },
      orderBy: { assigned_at: 'desc' },
      include: {
        users_trainer_client_client_idTousers: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
            gender: true,
            birth_date: true,
            client_profile: true,
          },
        },
      },
    });

    res.status(200).json(requests);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener solicitudes pendientes' });
  }
};

// PATCH /api/trainer-client/:clientId/status  (solo TRN)
const updateRequestStatus = async (req, res) => {
  try {
    const params = clientIdParamSchema.safeParse(req.params);
    const body = updateStatusSchema.safeParse(req.body);
    if (!params.success || !body.success) {
      const issues = [...(params.success ? [] : params.error.issues), ...(body.success ? [] : body.error.issues)];
      return res.status(400).json({ error: 'Datos inválidos', detalles: issues.map((i) => i.message) });
    }

    const link = await prisma.trainer_client.update({
      where: {
        trainer_id_client_id: { trainer_id: req.user.id, client_id: params.data.clientId },
      },
      data: { status: body.data.status },
    });

    res.status(200).json({ message: 'Estado actualizado', link });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Solicitud no encontrada para este entrenador' });
    }
    res.status(500).json({ error: 'Error al actualizar estado' });
  }
};

module.exports = { createTrainerClient, getMyClients, requestTrainer, getPendingRequests, updateRequestStatus };
