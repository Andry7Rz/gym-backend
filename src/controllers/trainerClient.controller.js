const prisma = require('../config/prisma');
const { createTrainerClientSchema } = require('../schemas/trainerClient.schema');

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
    res.status(500).json({ error: 'Error al crear vinculación', detalle: error.message });
  }
};

// GET /api/trainer-client/my-clients  (solo TRN)
const getMyClients = async (req, res) => {
  try {
    const links = await prisma.trainer_client.findMany({
      where: {
        trainer_id: req.user.id,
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
    res.status(500).json({ error: 'Error al obtener clientes', detalle: error.message });
  }
};

module.exports = { createTrainerClient, getMyClients };
