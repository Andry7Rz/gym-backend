const prisma = require('../config/prisma');
const { clientIdParamSchema } = require('../schemas/analytics.schema');

const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MS_PER_DAY = 86400000;

const toIsoDate = (date) => new Date(date).toISOString().slice(0, 10);

const formatShortLabel = (date) => {
  const d = new Date(date);
  return `${d.getUTCDate()} ${MONTHS_ES[d.getUTCMonth()]}`;
};

const computeDurationMinutes = (startTime, endTime) => {
  if (!startTime || !endTime) return null;
  const diffMs = new Date(endTime).getTime() - new Date(startTime).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return null;
  return Math.round(diffMs / 60000);
};

const computeStreakDays = (completedDatesSet, todayUtc) => {
  if (completedDatesSet.size === 0) return 0;

  let cursor = new Date(todayUtc.getTime());
  if (!completedDatesSet.has(toIsoDate(cursor))) {
    cursor = new Date(cursor.getTime() - MS_PER_DAY);
    if (!completedDatesSet.has(toIsoDate(cursor))) {
      return 0;
    }
  }

  let streak = 0;
  while (completedDatesSet.has(toIsoDate(cursor))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - MS_PER_DAY);
  }
  return streak;
};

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

    const sessions = await prisma.workout_session.findMany({
      where: { client_id: clientId },
      orderBy: [{ session_date: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        session_date: true,
        start_time: true,
        end_time: true,
        perceived_exertion: true,
        status: true,
        set_record: {
          where: { completed: true },
          select: {
            reps_performed: true,
            weight_kg: true,
            routine_exercise: {
              select: {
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
    });

    const todayUtc = new Date();
    todayUtc.setUTCHours(0, 0, 0, 0);

    const cutoff7 = new Date(todayUtc.getTime() - 7 * MS_PER_DAY);
    const cutoff30 = new Date(todayUtc.getTime() - 30 * MS_PER_DAY);

    // Inicio de la semana actual (lunes 00:00 UTC)
    const dayOfWeek = todayUtc.getUTCDay(); // 0=dom, 1=lun...
    const daysSinceMonday = (dayOfWeek + 6) % 7;
    const startOfWeekUtc = new Date(todayUtc.getTime() - daysSinceMonday * MS_PER_DAY);

    const totalSessions = sessions.length;
    let completedSessions = 0;
    let sessionsLast7Days = 0;
    let sessionsLast30Days = 0;
    let weeklySessionsCompleted = 0;
    let totalVolume = 0;
    let rpeSum = 0;
    let rpeCount = 0;

    const completedDatesSet = new Set();
    const recordsMap = new Map();
    const sessionSummaries = [];

    for (const session of sessions) {
      const sessionDateObj = new Date(session.session_date);
      const dateStr = toIsoDate(sessionDateObj);
      const isCompleted = session.status === 'COMPLETED';

      if (isCompleted) {
        completedSessions += 1;
        completedDatesSet.add(dateStr);
        if (sessionDateObj >= startOfWeekUtc) {
          weeklySessionsCompleted += 1;
        }
      }

      if (sessionDateObj >= cutoff7) {
        sessionsLast7Days += 1;
      }
      if (sessionDateObj >= cutoff30) {
        sessionsLast30Days += 1;
      }

      if (session.perceived_exertion !== null && session.perceived_exertion !== undefined) {
        rpeSum += Number(session.perceived_exertion);
        rpeCount += 1;
      }

      let sessionVolume = 0;

      for (const s of session.set_record) {
        if (s.weight_kg === null || s.weight_kg === undefined) continue;
        const w = Number(s.weight_kg);
        const reps = Number(s.reps_performed) || 0;
        if (!Number.isFinite(w)) continue;

        const setVolume = w * reps;
        sessionVolume += setVolume;
        totalVolume += setVolume;

        const ex = s.routine_exercise?.exercise;
        if (!ex) continue;

        let record = recordsMap.get(ex.id);
        if (!record) {
          record = {
            exercise_id: ex.id,
            exercise_name: ex.name,
            muscle_group: ex.muscle_group,
            max_weight_kg: w,
            best_set_volume: setVolume,
            achieved_at: dateStr,
            historyByDate: new Map(),
          };
          recordsMap.set(ex.id, record);
        } else {
          if (w >= record.max_weight_kg) {
            record.max_weight_kg = w;
            record.achieved_at = dateStr;
          }
          if (setVolume > record.best_set_volume) {
            record.best_set_volume = setVolume;
          }
        }

        const dayEntry = record.historyByDate.get(dateStr);
        if (!dayEntry) {
          record.historyByDate.set(dateStr, {
            date: dateStr,
            max_weight_kg: w,
            volume_kg: setVolume,
          });
        } else {
          if (w > dayEntry.max_weight_kg) {
            dayEntry.max_weight_kg = w;
          }
          dayEntry.volume_kg += setVolume;
        }
      }

      sessionSummaries.push({
        session_id: session.id,
        date: dateStr,
        label: formatShortLabel(sessionDateObj),
        volume_kg: Math.round(sessionVolume * 100) / 100,
        duration_minutes: computeDurationMinutes(session.start_time, session.end_time),
        rpe: session.perceived_exertion ?? null,
      });
    }

    const adherence_percentage =
      totalSessions === 0 ? 0 : Math.round((completedSessions / totalSessions) * 10000) / 100;

    const average_rpe = rpeCount === 0 ? null : Math.round((rpeSum / rpeCount) * 10) / 10;
    const current_streak_days = computeStreakDays(completedDatesSet, todayUtc);
    const volume_by_session = sessionSummaries.slice(-10);

    const personal_records = [...recordsMap.values()]
      .map(({ historyByDate, best_set_volume, ...rest }) => ({
        ...rest,
        best_set_volume: Math.round(best_set_volume * 100) / 100,
        history: [...historyByDate.values()].map((pt) => ({
          date: pt.date,
          max_weight_kg: pt.max_weight_kg,
          volume_kg: Math.round(pt.volume_kg * 100) / 100,
        })),
      }))
      .sort((a, b) => b.max_weight_kg - a.max_weight_kg);

    res.status(200).json({
      client_id: clientId,
      total_sessions: totalSessions,
      sessions_last_7_days: sessionsLast7Days,
      sessions_last_30_days: sessionsLast30Days,
      weekly_sessions_completed: weeklySessionsCompleted,
      current_streak_days,
      adherence_percentage,
      total_volume_kg: Math.round(totalVolume * 100) / 100,
      average_rpe,
      volume_by_session,
      personal_records,
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al calcular analítica del cliente' });
  }
};

module.exports = { getClientSummary };
