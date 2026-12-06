const prisma = require('../config/prisma');
const { consultAiSchema } = require('../schemas/ai.schema');
const { canAccessClient } = require('../middlewares/access.helper');

const safeUserSelect = {
  id: true,
  first_name: true,
  last_name: true,
  email: true,
  role_code: true,
};

const aiHistoryInclude = {
  users: { select: safeUserSelect },
};

const CONTEXT_BY_TYPE = {
  GENERATE_ROUTINE:
    'Actúa como entrenador personal experto. Genera una rutina de entrenamiento estructurada (días, ejercicios, series, repeticiones y descansos).',
  LOAD_RECOMMENDATION:
    'Actúa como entrenador experto en progresión de cargas. Recomienda pesos, repeticiones y progresión usando RPE/RIR y sobrecarga progresiva.',
  GENERAL_INQUIRY:
    'Actúa como asistente técnico de entrenamiento físico. Responde de forma clara, segura y concisa.',
};

const buildFallbackResponse = (request_type, prompt) => {
  switch (request_type) {
    case 'GENERATE_ROUTINE':
      return [
        `Propuesta de rutina (respuesta técnica de respaldo) para: "${prompt}"`,
        '1. Calentamiento (8-10 min): movilidad articular y 2 series de aproximación.',
        '2. Bloque principal: 2-3 ejercicios multiarticulares, 3-4 series x 6-10 repeticiones, descanso 90-150 s.',
        '3. Bloque accesorio: 2-3 ejercicios de aislamiento, 3 series x 10-15 repeticiones, descanso 60-90 s.',
        '4. Core y enfriamiento (5-10 min): trabajo abdominal y estiramientos.',
        'Frecuencia sugerida: 3-5 días/semana con al menos 48 h de recuperación por grupo muscular. Ajusta con tu entrenador.',
      ].join('\n');
    case 'LOAD_RECOMMENDATION':
      return [
        `Recomendación de cargas (respuesta técnica de respaldo) para: "${prompt}"`,
        '- Elige un peso con el que termines las series con 1-3 repeticiones en reserva (RIR 1-3, RPE 7-9).',
        '- Si completas todas las series en el rango alto de repeticiones, aumenta la carga entre 2.5% y 5%.',
        '- Si no alcanzas el rango mínimo, reduce la carga entre 5% y 10%.',
        '- Programa una semana de descarga (60-70% del volumen) cada 4-8 semanas.',
      ].join('\n');
    default:
      return [
        `Orientación general (respuesta técnica de respaldo) sobre: "${prompt}"`,
        '- Prioriza la técnica correcta antes de aumentar la carga.',
        '- Mantén progresión gradual, alimentación adecuada y 7-9 h de sueño.',
        '- Ante dolor persistente o condiciones médicas, consulta a un profesional de salud o a tu entrenador.',
      ].join('\n');
  }
};

// Construye contexto real desde PostgreSQL según request_type
const buildDbContext = async (request_type, subjectId) => {
  if (request_type === 'GENERATE_ROUTINE') {
    const [profile, exercises] = await Promise.all([
      prisma.client_profile.findUnique({ where: { user_id: subjectId } }),
      prisma.exercise.findMany({
        select: { id: true, name: true, muscle_group: true, equipment_required: true },
        orderBy: { id: 'asc' },
      }),
    ]);
    return [
      `Perfil del cliente: ${JSON.stringify(profile) || 'sin perfil registrado'}`,
      `Catálogo real de ejercicios (usa SOLO estos exercise_id): ${JSON.stringify(exercises)}`,
      'Devuelve ÚNICAMENTE un borrador JSON válido, sin texto adicional, compatible con POST /api/routines: ' +
        '{"name","description","goal"(HYPERTROPHY|STRENGTH|FAT_LOSS|HEALTH),"difficulty_level"(BEGINNER|INTERMEDIATE|ADVANCED),' +
        '"estimated_duration_weeks","days":[{"day_name","day_order","exercises":[{"exercise_id","exercise_order","sets","min_reps","max_reps","target_weight_kg","rest_time_seconds"}]}]}',
    ].join('\n');
  }

  if (request_type === 'LOAD_RECOMMENDATION') {
    const sessions = await prisma.workout_session.findMany({
      where: { client_id: subjectId },
      orderBy: [{ session_date: 'desc' }, { id: 'desc' }],
      take: 3,
      select: {
        session_date: true,
        perceived_exertion: true,
        status: true,
        set_record: {
          select: {
            set_number: true,
            reps_performed: true,
            weight_kg: true,
            completed: true,
            routine_exercise: { select: { exercise: { select: { name: true } } } },
          },
        },
      },
    });
    return `Últimas 3 sesiones del usuario (con series y esfuerzo percibido): ${JSON.stringify(sessions)}`;
  }

  const assignment = await prisma.routine_assignment.findFirst({
    where: { client_id: subjectId, status: 'ACTIVE' },
    orderBy: [{ start_date: 'desc' }, { id: 'desc' }],
    select: {
      start_date: true,
      end_date: true,
      routine: {
        select: {
          name: true,
          goal: true,
          difficulty_level: true,
          routine_day: {
            orderBy: { day_order: 'asc' },
            select: {
              day_name: true,
              routine_exercise: {
                orderBy: { exercise_order: 'asc' },
                select: {
                  sets: true,
                  min_reps: true,
                  max_reps: true,
                  target_weight_kg: true,
                  exercise: { select: { name: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  return assignment
    ? `Rutina ACTIVE actual del cliente: ${JSON.stringify(assignment)}`
    : 'El cliente no tiene una rutina ACTIVE actualmente.';
};

const generateAiResponse = async (request_type, prompt, dbContext) => {
  const apiKey = process.env.GEMINI_API_KEY;

  if (apiKey && apiKey.trim() !== '') {
    try {
      const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `${CONTEXT_BY_TYPE[request_type]}\n\n${dbContext ? `Contexto de la base de datos:\n${dbContext}\n\n` : ''}Consulta del usuario: ${prompt}`,
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (response.ok) {
        const data = await response.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof text === 'string' && text.trim() !== '') {
          return text.trim();
        }
      }
    } catch (err) {
      // Falla de red/timeout: se usa la respuesta de respaldo
    }
  }

  return buildFallbackResponse(request_type, prompt);
};

// POST /api/ai/consult
const consultAi = async (req, res) => {
  try {
    const validation = consultAiSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }

    const { request_type, prompt_sent, target_client_id } = validation.data;

    // Sujeto del contexto: el propio usuario, o un cliente indicado si consulta un TRN/ADM
    let subjectId = req.user.id;
    if (target_client_id && req.user.role_code !== 'CLI') {
      if (!(await canAccessClient(req.user, target_client_id))) {
        return res.status(403).json({ error: 'El cliente indicado no está vinculado a este entrenador' });
      }
      subjectId = target_client_id;
    }

    let dbContext = '';
    try {
      dbContext = await buildDbContext(request_type, subjectId);
    } catch (ctxErr) {
      dbContext = '';
    }

    const ai_response = await generateAiResponse(request_type, prompt_sent, dbContext);

    const newRecord = await prisma.ai_history.create({
      data: {
        user_id: req.user.id,
        request_type,
        prompt_sent,
        ai_response,
      },
      include: aiHistoryInclude,
    });

    res.status(201).json({ message: 'Consulta de IA registrada', consultation: newRecord });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Registro duplicado' });
    }
    if (error.code === 'P2003') {
      return res.status(400).json({ error: 'Referencia inválida (user_id)' });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Registro relacionado no encontrado' });
    }
    res.status(500).json({ error: 'Error al procesar la consulta de IA' });
  }
};

// GET /api/ai/history
const getAiHistory = async (req, res) => {
  try {
    const history = await prisma.ai_history.findMany({
      where: { user_id: req.user.id },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      include: aiHistoryInclude,
    });

    res.status(200).json(history);
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Historial de IA no encontrado' });
    }
    res.status(500).json({ error: 'Error al obtener el historial de consultas de IA' });
  }
};

module.exports = { consultAi, getAiHistory };
