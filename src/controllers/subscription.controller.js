const prisma = require('../config/prisma');
const { createSubscriptionSchema } = require('../schemas/subscription.schema');

const DAY_MS = 24 * 60 * 60 * 1000;

// Hoy a las 00:00 UTC (las columnas son @db.Date)
const todayUTC = () => {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
};

// POST /api/subscriptions  (TRN, ADM)
const createSubscription = async (req, res) => {
  try {
    const validation = createSubscriptionSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }

    const { client_id, start_date, end_date, amount, payment_notes } = validation.data;
    const trainer_id = req.user.id;

    const relation = await prisma.trainer_client.findUnique({
      where: { trainer_id_client_id: { trainer_id, client_id } },
    });
    if (!relation || relation.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'No existe una relación ACTIVE con este cliente' });
    }

    const subscription = await prisma.client_subscription.create({
      data: {
        trainer_id,
        client_id,
        start_date: new Date(start_date),
        end_date: new Date(end_date),
        amount,
        payment_notes: payment_notes || null,
      },
    });

    res.status(201).json({ message: 'Mensualidad registrada', subscription });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'La suscripción ya existe' });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Registro no encontrado' });
    }
    res.status(500).json({ error: 'Error al crear mensualidad' });
  }
};

// GET /api/subscriptions/trainer/summary  (TRN)
const getTrainerSummary = async (req, res) => {
  try {
    const subs = await prisma.client_subscription.findMany({
      where: { trainer_id: req.user.id },
      orderBy: { end_date: 'asc' },
      include: {
        users_client_subscription_client_idTousers: {
          select: { id: true, first_name: true, last_name: true, email: true },
        },
      },
    });

    const today = todayUTC();
    const limit = new Date(today.getTime() + 5 * DAY_MS);

    const active = [];
    const expiring_soon = [];
    const expired = [];

    for (const s of subs) {
      if (s.status === 'CANCELLED') continue;
      if (s.end_date < today || s.status === 'EXPIRED') {
        expired.push(s);
      } else {
        active.push(s);
        if (s.end_date <= limit) expiring_soon.push(s);
      }
    }

    res.status(200).json({ active, expiring_soon, expired });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener resumen de mensualidades' });
  }
};

// GET /api/subscriptions/me  (CLI)
const getMySubscription = async (req, res) => {
  try {
    const subscription = await prisma.client_subscription.findFirst({
      where: { client_id: req.user.id },
      orderBy: [{ end_date: 'desc' }, { id: 'desc' }],
    });

    if (!subscription) {
      return res.status(404).json({ error: 'No tienes mensualidades registradas' });
    }

    res.status(200).json(subscription);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener mensualidad' });
  }
};

module.exports = { createSubscription, getTrainerSummary, getMySubscription };
