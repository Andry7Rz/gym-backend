const prisma = require('../config/prisma');
const { clientIdParamSchema } = require('../schemas/analytics.schema');

// GET /api/analytics/client/:clientId/summary
const getClientSummary = async (req, res) => {
  try {
    const params = clientIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({
        error: 'ID inválido',
        detalles: params.error.issues.map((i) => i.message),
      });
    }
    const { clientId } = params.data;

    // Anti-IDOR
    if (req.user.role_code === 'CLI' && req.user.id !== clientId) {
      return res.status(403).json({ error: 'Acceso denegado: solo puedes consultar tus propias métricas' });
    }

    const [totalSessions, completedSessions, completedSets] = await Promise.all([
      prisma.workout_session.count({ where: { client_id: clientId } }),
      prisma.workout_session.count({ where: { client_id: clientId, status: 'COMPLETED' } }),
      prisma.set_record.findMany({
        where: { completed: true, workout_session: { client_id: clientId } },
        select: {
          reps_performed: true,
          weight_kg: true,
          routine_exercise: {
            select: { exercise: { select: { id: true, name: true } } },
          },
        },
      }),
    ]);

    const adherence_percentage =
      totalSessions === 0 ? 0 : Math.round((completedSessions / totalSessions) * 10000) / 100;

    let totalVolume = 0;
    const records = new Map();
    for (const s of completedSets) {
      if (s.weight_kg === null) continue;
      const w = Number(s.weight_kg);
      totalVolume += s.reps_performed * w;
      const ex = s.routine_exercise.exercise;
      const current = records.get(ex.id);
      if (!current || w > current.max_weight_kg) {
        records.set(ex.id, { exercise_id: ex.id, exercise_name: ex.name, max_weight_kg: w });
      }
    }

    const personal_records = [...records.values()].sort((a, b) => b.max_weight_kg - a.max_weight_kg);

    res.status(200).json({
      client_id: clientId,
      total_sessions: totalSessions,
      adherence_percentage,
      total_volume_kg: Math.round(totalVolume * 100) / 100,
      personal_records,
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al calcular analítica del cliente' });
  }
};

module.exports = { getClientSummary };
