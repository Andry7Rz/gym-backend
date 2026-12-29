const prisma = require('../config/prisma');
const { consultAiSchema, generateRoutineAiSchema } = require('../schemas/ai.schema');
const { normalizeGoal, normalizeDifficulty } = require('../schemas/routine.schema');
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

const DAY_NAMES_ES = {
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
  7: 'Domingo',
};

const CONTEXT_BY_TYPE = {
  GENERATE_ROUTINE:
    'Actúa como entrenador personal experto. Genera una rutina de entrenamiento estructurada (días, ejercicios, series, repeticiones y descansos).',
  LOAD_RECOMMENDATION:
    'Actúa como entrenador experto en progresión de cargas. Recomienda pesos, repeticiones y progresión usando RPE/RIR y sobrecarga progresiva.',
  GENERAL_INQUIRY:
    'Actúa como entrenador personal y asistente de gimnasio cercano y experto.',
};

const CATEGORY_GUIDANCE = {
  ROUTINE: 'Enfócate en planificación, distribución de días, volumen y ajustes de rutina.',
  TECHNIQUE: 'Enfócate en técnica de ejecución, postura, rango de movimiento y prevención de lesiones.',
  NUTRITION: 'Enfócate en orientación práctica de alimentación deportiva, proteína, hidratación y recuperación (sin prescribir dietas médicas).',
  GENERAL: 'Responde de forma práctica sobre entrenamiento, hábitos y progreso físico.',
};

const CHAT_STYLE_RULES = [
  'Responde siempre en español natural, directo, cercano y útil.',
  'Formato apto para burbujas de chat móvil: evita markdown crudo excesivo (no uses tablas, no uses encabezados con #, no uses bloques de código ni abuses de asteriscos **).',
  'Usa párrafos breves y, si necesitas enumerar puntos, usa guiones simples (-) o números cortos.',
  'Aprovecha el contexto real del usuario cuando aporte valor, sin repetirlo de forma robótica.',
].join(' ');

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

const formatSessionSummary = (session) => {
  const dateStr = session.session_date
    ? new Date(session.session_date).toISOString().slice(0, 10)
    : 'fecha desconocida';
  const dayName = session.routine_day?.day_name || 'Sesión libre';
  const rpeStr = session.perceived_exertion != null ? `RPE ${session.perceived_exertion}/10` : 'sin RPE';

  const byExercise = new Map();
  for (const s of session.set_record || []) {
    const exName = s.routine_exercise?.exercise?.name || 'Ejercicio';
    const current = byExercise.get(exName) || { sets: 0, maxWeight: null, reps: [] };
    current.sets += 1;
    if (s.weight_kg != null) {
      const w = Number(s.weight_kg);
      if (!Number.isNaN(w) && (current.maxWeight === null || w > current.maxWeight)) {
        current.maxWeight = w;
      }
    }
    if (s.reps_performed != null) current.reps.push(s.reps_performed);
    byExercise.set(exName, current);
  }

  const exercisesText = [...byExercise.entries()]
    .slice(0, 6)
    .map(([name, info]) => {
      const weightPart = info.maxWeight != null ? ` hasta ${info.maxWeight}kg` : '';
      const repsPart = info.reps.length ? ` (${info.reps.join('/')} reps)` : '';
      return `${name}: ${info.sets} series${weightPart}${repsPart}`;
    })
    .join('; ');

  return `${dateStr} - ${dayName} (${rpeStr})${exercisesText ? ` -> ${exercisesText}` : ''}${session.notes ? ` | Nota: ${session.notes}` : ''}`;
};

// Construye contexto real y conciso desde PostgreSQL según request_type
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

  const sessionsToFetch = request_type === 'LOAD_RECOMMENDATION' ? 3 : 1;

  const [profile, latestHistory, assignment, sessions] = await Promise.all([
    prisma.client_profile.findUnique({
      where: { user_id: subjectId },
      select: {
        primary_goal: true,
        experience_level: true,
        height: true,
        initial_body_fat_percentage: true,
        medical_condition: true,
      },
    }),
    prisma.client_history.findFirst({
      where: { client_id: subjectId },
      orderBy: [{ recorded_date: 'desc' }, { id: 'desc' }],
      select: { weight_kg: true, body_fat_percentage: true, recorded_date: true },
    }),
    prisma.routine_assignment.findFirst({
      where: { client_id: subjectId, status: 'ACTIVE' },
      orderBy: [{ start_date: 'desc' }, { id: 'desc' }],
      select: {
        routine: {
          select: {
            name: true,
            goal: true,
            difficulty_level: true,
            routine_day: {
              orderBy: { day_order: 'asc' },
              select: {
                day_name: true,
                day_of_week: true,
                routine_exercise: {
                  orderBy: { exercise_order: 'asc' },
                  select: {
                    sets: true,
                    reps_range: true,
                    min_reps: true,
                    max_reps: true,
                    exercise: { select: { name: true } },
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.workout_session.findMany({
      where: { client_id: subjectId },
      orderBy: [{ session_date: 'desc' }, { id: 'desc' }],
      take: sessionsToFetch,
      select: {
        session_date: true,
        perceived_exertion: true,
        status: true,
        notes: true,
        routine_day: { select: { day_name: true } },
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
    }),
  ]);

  const lines = [];

  if (profile || latestHistory) {
    const parts = [];
    if (profile?.primary_goal) parts.push(`objetivo=${profile.primary_goal}`);
    if (profile?.experience_level) parts.push(`nivel=${profile.experience_level}`);
    if (latestHistory?.weight_kg != null) parts.push(`peso=${Number(latestHistory.weight_kg)}kg`);
    if (profile?.height != null) parts.push(`estatura=${Number(profile.height)}cm`);
    if (profile?.medical_condition) parts.push(`condición médica=${profile.medical_condition}`);
    if (parts.length) lines.push(`Perfil del usuario: ${parts.join(', ')}.`);
  }

  if (assignment?.routine) {
    const r = assignment.routine;
    const daysSummary = (r.routine_day || [])
      .map((d) => {
        const dow = d.day_of_week && DAY_NAMES_ES[d.day_of_week] ? `${DAY_NAMES_ES[d.day_of_week]}: ` : '';
        const exNames = (d.routine_exercise || [])
          .slice(0, 5)
          .map((re) => re.exercise?.name)
          .filter(Boolean)
          .join(', ');
        return `${dow}${d.day_name}${exNames ? ` [${exNames}]` : ''}`;
      })
      .join(' | ');
    lines.push(
      `Rutina activa: "${r.name}" (objetivo=${r.goal}, nivel=${r.difficulty_level}, ${r.routine_day.length} días). Días: ${daysSummary || 'sin días'}.`
    );
  } else {
    lines.push('Rutina activa: ninguna asignada actualmente.');
  }

  if (sessions && sessions.length > 0) {
    const label = sessions.length === 1 ? 'Última sesión registrada' : `Últimas ${sessions.length} sesiones`;
    lines.push(`${label}: ${sessions.map(formatSessionSummary).join(' || ')}.`);
  } else {
    lines.push('Sesiones registradas: aún no ha registrado entrenamientos.');
  }

  return lines.join('\n');
};

const DEFAULT_GEMINI_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isRetiredGeminiModel = (model) => {
  if (typeof model !== 'string') return false;
  const normalized = model.trim().toLowerCase().replace(/^models\//, '');
  if (!normalized) return false;
  return (
    normalized === 'gemini-pro' ||
    normalized === 'gemini-pro-vision' ||
    /^gemini-1(\.0|\.5)?-/.test(normalized) ||
    /^gemini-2\.0-/.test(normalized)
  );
};

const getCandidateGeminiModels = () => {
  const rawEnvModel = process.env.GEMINI_MODEL && process.env.GEMINI_MODEL.trim();
  let envModel = null;

  if (rawEnvModel) {
    if (isRetiredGeminiModel(rawEnvModel)) {
      console.warn('[AI_CONSULT_WARN] Modelo retirado en GEMINI_MODEL ignorado:', rawEnvModel);
    } else {
      envModel = rawEnvModel.replace(/^models\//i, '');
    }
  }

  return [...new Set([envModel, ...DEFAULT_GEMINI_MODELS].filter(Boolean))];
};

const truncateForContext = (text, maxLen = 450) => {
  if (typeof text !== 'string') return '';
  const clean = text.trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}...` : clean;
};

const sanitizeErrorMessage = (msg, apiKey) => {
  let text = typeof msg === 'string' ? msg : String(msg || 'Unknown error');
  if (apiKey) {
    text = text.split(apiKey).join('[REDACTED]');
  }
  return text.replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]').slice(0, 500);
};

const buildValidMultiTurnContents = (recentChat, cleanPrompt, isRoutineJson) => {
  const contents = [];

  if (!isRoutineJson && Array.isArray(recentChat) && recentChat.length > 0) {
    for (const turn of recentChat) {
      const userText = truncateForContext(turn?.prompt_sent, 350);
      const modelText = truncateForContext(turn?.ai_response, 450);
      if (userText.length > 0 && modelText.length > 0) {
        contents.push({ role: 'user', parts: [{ text: userText }] });
        contents.push({ role: 'model', parts: [{ text: modelText }] });
      }
    }
  }

  contents.push({ role: 'user', parts: [{ text: cleanPrompt }] });
  return contents;
};

const buildSingleTurnContents = (recentChat, cleanPrompt, isRoutineJson) => {
  if (isRoutineJson || !Array.isArray(recentChat) || recentChat.length === 0) {
    return [{ role: 'user', parts: [{ text: cleanPrompt }] }];
  }

  const summaryLines = [];
  for (const turn of recentChat) {
    const userText = truncateForContext(turn?.prompt_sent, 200);
    const modelText = truncateForContext(turn?.ai_response, 250);
    if (userText.length > 0 && modelText.length > 0) {
      summaryLines.push(`Usuario: ${userText}`);
      summaryLines.push(`Asistente: ${modelText}`);
    }
  }

  const text =
    summaryLines.length > 0
      ? `Resumen de conversación previa:\n${summaryLines.join('\n')}\n\nNueva consulta del usuario:\n${cleanPrompt}`
      : cleanPrompt;

  return [{ role: 'user', parts: [{ text }] }];
};

const callGeminiGenerateContent = async ({ apiKey, model, systemText, contents, temperature }) => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const payload = {
    contents,
    generationConfig: {
      temperature,
    },
  };

  if (systemText && systemText.trim().length > 0) {
    payload.systemInstruction = {
      parts: [{ text: systemText.trim() }],
    };
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    const rawBody = await response.text().catch(() => '');
    let detail = rawBody;
    try {
      const parsed = JSON.parse(rawBody);
      detail = parsed?.error?.message || rawBody;
    } catch (_) {
      // Mantener rawBody si no es JSON
    }
    const err = new Error(detail || `HTTP ${response.status} ${response.statusText}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const parts = data?.candidates?.[0]?.content?.parts;
  const text = Array.isArray(parts)
    ? parts
        .map((p) => (typeof p?.text === 'string' ? p.text : ''))
        .join('')
        .trim()
    : '';

  if (!text) {
    const finishReason = data?.candidates?.[0]?.finishReason || 'EMPTY_RESPONSE';
    const err = new Error(`Gemini devolvió respuesta vacía (${finishReason})`);
    err.status = 502;
    throw err;
  }

  return text;
};

const generateAiResponse = async ({
  request_type,
  prompt,
  dbContext,
  category = 'GENERAL',
  recentChat = [],
}) => {
  const apiKey = process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim();
  const cleanPrompt = typeof prompt === 'string' ? prompt.trim() : '';

  if (!apiKey) {
    console.error('[AI_CONSULT_ERROR]', {
      model: null,
      status: null,
      message: 'GEMINI_API_KEY no configurada en el entorno',
    });
    return { text: buildFallbackResponse(request_type, prompt), source: 'FALLBACK' };
  }

  if (!cleanPrompt) {
    return { text: buildFallbackResponse(request_type, prompt), source: 'FALLBACK' };
  }

  const isRoutineJson = request_type === 'GENERATE_ROUTINE';
  const systemParts = [CONTEXT_BY_TYPE[request_type] || CONTEXT_BY_TYPE.GENERAL_INQUIRY];
  if (!isRoutineJson) {
    if (CATEGORY_GUIDANCE[category]) systemParts.push(CATEGORY_GUIDANCE[category]);
    systemParts.push(CHAT_STYLE_RULES);
  }
  if (dbContext && typeof dbContext === 'string' && dbContext.trim().length > 0) {
    systemParts.push(`Contexto real del usuario en base de datos:\n${dbContext.trim()}`);
  }
  const systemText = systemParts.join('\n\n');
  const temperature = isRoutineJson ? 0.4 : 0.65;

  const multiTurnContents = buildValidMultiTurnContents(recentChat, cleanPrompt, isRoutineJson);
  const singleTurnContents = buildSingleTurnContents(recentChat, cleanPrompt, isRoutineJson);

  for (const model of getCandidateGeminiModels()) {
    try {
      const text = await callGeminiGenerateContent({
        apiKey,
        model,
        systemText,
        contents: multiTurnContents,
        temperature,
      });
      return { text, source: 'GEMINI' };
    } catch (error) {
      console.error('[AI_CONSULT_ERROR]', {
        model,
        mode: multiTurnContents.length > 1 ? 'multi-turn' : 'single-turn',
        status: error.status ?? null,
        message: sanitizeErrorMessage(error.message, apiKey),
      });

      // Si falló por alta demanda transitoria (503/429), reintentar brevemente una vez antes de pasar al siguiente modelo
      if (error.status === 503 || error.status === 429) {
        try {
          await sleep(1200);
          const retryText = await callGeminiGenerateContent({
            apiKey,
            model,
            systemText,
            contents: multiTurnContents,
            temperature,
          });
          return { text: retryText, source: 'GEMINI' };
        } catch (retryError) {
          console.error('[AI_CONSULT_ERROR]', {
            model,
            mode: 'transient-retry',
            status: retryError.status ?? null,
            message: sanitizeErrorMessage(retryError.message, apiKey),
          });
        }
      }

      // Si falló por formato en multi-turno (400), reintentar limpio en un solo mensaje user
      if (error.status === 400 && multiTurnContents.length > 1) {
        try {
          const retryText = await callGeminiGenerateContent({
            apiKey,
            model,
            systemText,
            contents: singleTurnContents,
            temperature,
          });
          return { text: retryText, source: 'GEMINI' };
        } catch (retryError) {
          console.error('[AI_CONSULT_ERROR]', {
            model,
            mode: 'single-turn-retry',
            status: retryError.status ?? null,
            message: sanitizeErrorMessage(retryError.message, apiKey),
          });
        }
      }
    }
  }

  return { text: buildFallbackResponse(request_type, prompt), source: 'FALLBACK' };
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

    const { request_type, prompt_sent, category, target_client_id } = validation.data;

    let subjectId = req.user.id;
    if (target_client_id && req.user.role_code !== 'CLI') {
      if (!(await canAccessClient(req.user, target_client_id))) {
        return res.status(403).json({ error: 'El cliente indicado no está vinculado a este entrenador' });
      }
      subjectId = target_client_id;
    }

    const shouldLoadClientContext = req.user.role_code === 'CLI' || Boolean(target_client_id) || request_type === 'GENERATE_ROUTINE';

    let dbContext = '';
    let recentChat = [];
    try {
      const [ctxResult, chatResult] = await Promise.all([
        shouldLoadClientContext ? buildDbContext(request_type, subjectId) : Promise.resolve(''),
        request_type !== 'GENERATE_ROUTINE'
          ? prisma.ai_history.findMany({
              where: {
                user_id: req.user.id,
                request_type: { not: 'GENERATE_ROUTINE' },
              },
              orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
              take: 4,
              select: { prompt_sent: true, ai_response: true },
            })
          : Promise.resolve([]),
      ]);
      dbContext = ctxResult;
      recentChat = chatResult.reverse();
    } catch (ctxErr) {
      dbContext = '';
      recentChat = [];
    }

    const { text: ai_response, source } = await generateAiResponse({
      request_type,
      prompt: prompt_sent,
      dbContext,
      category,
      recentChat,
    });

    const newRecord = await prisma.ai_history.create({
      data: {
        user_id: req.user.id,
        request_type,
        prompt_sent,
        ai_response,
      },
      include: aiHistoryInclude,
    });

    res.status(201).json({
      message: 'Consulta de IA registrada',
      source,
      category,
      id: newRecord.id,
      prompt: newRecord.prompt_sent,
      response: newRecord.ai_response,
      created_at: newRecord.created_at,
      consultation: {
        ...newRecord,
        prompt: newRecord.prompt_sent,
        response: newRecord.ai_response,
      },
    });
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
    const onlyChatParam = req.query.onlyChat;
    const includeRoutinesParam = req.query.includeRoutines;
    const onlyChat =
      onlyChatParam !== undefined
        ? String(onlyChatParam).toLowerCase() !== 'false'
        : String(includeRoutinesParam).toLowerCase() !== 'true';

    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
    const order = String(req.query.order || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';

    const where = {
      user_id: req.user.id,
      ...(onlyChat ? { request_type: { not: 'GENERATE_ROUTINE' } } : {}),
    };

    const records = await prisma.ai_history.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: limit,
      include: aiHistoryInclude,
    });

    const ordered = order === 'asc' ? records.reverse() : records;

    const formatted = ordered.map((item) => ({
      id: item.id,
      user_id: item.user_id,
      request_type: item.request_type,
      prompt: item.prompt_sent,
      response: item.ai_response,
      prompt_sent: item.prompt_sent,
      ai_response: item.ai_response,
      created_at: item.created_at,
      users: item.users,
    }));

    res.status(200).json(formatted);
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Historial de IA no encontrado' });
    }
    res.status(500).json({ error: 'Error al obtener el historial de consultas de IA' });
  }
};

// DELETE /api/ai/history
const clearAiHistory = async (req, res) => {
  try {
    const deleteAll = String(req.query.all || 'false').toLowerCase() === 'true';
    const where = {
      user_id: req.user.id,
      ...(deleteAll ? {} : { request_type: { not: 'GENERATE_ROUTINE' } }),
    };

    const result = await prisma.ai_history.deleteMany({ where });

    res.status(200).json({
      message: 'Historial de chat eliminado',
      deleted_count: result.count,
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al limpiar el historial de IA' });
  }
};

const cleanJsonText = (raw) => {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
};

const formatExercisePreview = (ex) => ({
  id: ex.id,
  name: ex.name,
  muscle_group: ex.muscle_group,
  primary_muscle: ex.primary_muscle ?? null,
  equipment: ex.equipment ?? ex.equipment_required,
  difficulty: ex.difficulty ?? ex.difficulty_level,
  video_url: ex.video_url ?? null,
  description: ex.description ?? null,
  instructions: ex.instructions ?? null,
});

// Respaldo determinístico usando exclusivamente ejercicios reales de Neon
const buildStructuredFallbackDraft = ({
  daysOfWeek,
  sessionDuration,
  normalizedGoal,
  goalText,
  equipmentText,
  focusArea,
  exercises,
}) => {
  const eqLower = equipmentText.toLowerCase();
  let pool = exercises;

  if (eqLower.includes('corporal') || eqLower.includes('bodyweight') || eqLower.includes('sin equipo')) {
    const filtered = exercises.filter((e) => e.equipment_required === 'BODYWEIGHT');
    if (filtered.length >= 4) pool = filtered;
  } else if (eqLower.includes('mancuerna') || eqLower.includes('casa')) {
    const filtered = exercises.filter((e) =>
      ['DUMBBELLS', 'BODYWEIGHT', 'RESISTANCE_BAND', 'KETTLEBELL'].includes(e.equipment_required)
    );
    if (filtered.length >= 6) pool = filtered;
  }

  const exercisesPerDay = sessionDuration <= 40 ? 4 : sessionDuration <= 65 ? 5 : 6;
  const presetByGoal = {
    STRENGTH: { sets: 4, reps_range: '4-6', rest_seconds: 150, target_rpe: 8 },
    HYPERTROPHY: { sets: 4, reps_range: '8-12', rest_seconds: 90, target_rpe: 8 },
    FAT_LOSS: { sets: 3, reps_range: '12-15', rest_seconds: 60, target_rpe: 8 },
    HEALTH: { sets: 3, reps_range: '10-15', rest_seconds: 75, target_rpe: 7 },
  };
  const preset = presetByGoal[normalizedGoal] || presetByGoal.HYPERTROPHY;

  const splitTemplates = [
    { name: 'Empuje (Pecho, Hombro y Tríceps)', groups: ['CHEST', 'SHOULDERS', 'ARMS'] },
    { name: 'Tirón (Espalda, Bíceps y Core)', groups: ['BACK', 'ARMS', 'CORE'] },
    { name: 'Tren Inferior (Cuádriceps e Isquios)', groups: ['QUADRICEPS', 'HAMSTRINGS', 'CORE'] },
    { name: 'Torso Completo', groups: ['CHEST', 'BACK', 'SHOULDERS', 'ARMS'] },
    { name: 'Pierna y Core', groups: ['HAMSTRINGS', 'QUADRICEPS', 'CORE'] },
    { name: 'Full Body Metabólico', groups: ['QUADRICEPS', 'CHEST', 'BACK', 'SHOULDERS', 'CORE'] },
  ];

  const days = daysOfWeek.map((dow, dayIdx) => {
    const tpl =
      daysOfWeek.length <= 2
        ? { name: `Full Body Día ${dayIdx + 1}`, groups: ['QUADRICEPS', 'CHEST', 'BACK', 'SHOULDERS', 'HAMSTRINGS', 'CORE'] }
        : splitTemplates[dayIdx % splitTemplates.length];

    const matching = pool.filter((e) => tpl.groups.includes(e.muscle_group));
    const sourceList = matching.length >= exercisesPerDay ? matching : pool;
    const selected = [];
    for (let i = 0; i < Math.min(exercisesPerDay, sourceList.length); i += 1) {
      const candidate = sourceList[(i + dayIdx * 2) % sourceList.length];
      if (!selected.some((s) => s.id === candidate.id)) {
        selected.push(candidate);
      }
    }
    // Completar si hubo colisiones por módulo
    for (const ex of sourceList) {
      if (selected.length >= exercisesPerDay) break;
      if (!selected.some((s) => s.id === ex.id)) selected.push(ex);
    }

    return {
      day_number: dayIdx + 1,
      day_of_week: dow,
      name: tpl.name,
      exercises: selected.map((ex, idx) => ({
        exercise_id: ex.id,
        order_index: idx + 1,
        sets: preset.sets,
        reps_range: ex.muscle_group === 'CORE' ? '15-20' : preset.reps_range,
        rest_seconds: preset.rest_seconds,
        target_rpe: preset.target_rpe,
        notes: 'Mantén técnica controlada y rango completo de movimiento.',
      })),
    };
  });

  return {
    name: `Plan ${goalText}${focusArea ? ` - ${focusArea}` : ''} (${daysOfWeek.length}d)`.slice(0, 100),
    description: `Rutina estructurada de ${daysOfWeek.length} días/semana (${sessionDuration} min por sesión) adaptada a ${equipmentText}.`,
    goal: normalizedGoal,
    difficulty_level: 'INTERMEDIATE',
    days,
  };
};

// POST /api/ai/generate-routine (CLI, TRN, ADM)
const generateStructuredRoutine = async (req, res) => {
  try {
    const validation = generateRoutineAiSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }

    const {
      days_of_week,
      session_duration_minutes,
      goal,
      equipment,
      focus_area,
      notes,
    } = validation.data;

    const uniqueSortedDays = [...new Set(days_of_week)].sort((a, b) => a - b);
    const normalizedGoal = ['HYPERTROPHY', 'STRENGTH', 'FAT_LOSS', 'HEALTH'].includes(
      normalizeGoal(goal)
    )
      ? normalizeGoal(goal)
      : 'HYPERTROPHY';

    const [profile, exercises] = await Promise.all([
      prisma.client_profile.findUnique({ where: { user_id: req.user.id } }),
      prisma.exercise.findMany({ orderBy: { id: 'asc' } }),
    ]);

    if (!exercises || exercises.length === 0) {
      return res.status(404).json({
        error: 'No hay ejercicios registrados en el catálogo para generar la rutina',
      });
    }

    const exerciseMap = new Map(exercises.map((e) => [e.id, e]));
    const catalogForPrompt = exercises.map((e) => ({
      id: e.id,
      name: e.name,
      muscle_group: e.muscle_group,
      primary_muscle: e.primary_muscle,
      equipment: e.equipment ?? e.equipment_required,
      difficulty: e.difficulty ?? e.difficulty_level,
    }));

    const daysHuman = uniqueSortedDays.map((d) => `${d} (${DAY_NAMES_ES[d]})`).join(', ');
    const targetExercisesCount =
      session_duration_minutes <= 40
        ? '3 a 4'
        : session_duration_minutes <= 65
          ? '5 a 6'
          : '6 a 7';

    const promptText = [
      'Eres un Arquitecto de Entrenamiento Deportivo de élite. Diseña una rutina semanal personalizada.',
      '',
      'PARÁMETROS DEL USUARIO:',
      `- Días de entrenamiento seleccionados (day_of_week): [${daysHuman}]`,
      `- Duración por sesión: ${session_duration_minutes} minutos (incluye aprox. ${targetExercisesCount} ejercicios por día)`,
      `- Objetivo principal: "${goal}" (mapea goal en el JSON a uno de: "HYPERTROPHY", "STRENGTH", "FAT_LOSS", "HEALTH")`,
      `- Equipamiento disponible: "${equipment}"`,
      `- Enfoque muscular (focus_area): "${focus_area || 'Balanceado'}"`,
      `- Notas adicionales del usuario: "${notes || 'Ninguna'}"`,
      `- Perfil registrado del usuario: ${profile ? JSON.stringify({ experience_level: profile.experience_level, primary_goal: profile.primary_goal, medical_condition: profile.medical_condition, height: profile.height, initial_body_fat_percentage: profile.initial_body_fat_percentage }) : 'No especificado'}`,
      '',
      'CATÁLOGO EXCLUSIVO DE EJERCICIOS REALES (PROHIBIDO inventar IDs fuera de esta lista):',
      JSON.stringify(catalogForPrompt),
      '',
      'INSTRUCCIONES DE SALIDA ESTRICTAS:',
      '1. Devuelve ÚNICAMENTE un objeto JSON válido, sin bloques markdown, sin comentarios ni texto extra.',
      `2. El arreglo "days" debe tener EXACTAMENTE ${uniqueSortedDays.length} elementos correspondientes a day_of_week: ${JSON.stringify(uniqueSortedDays)} en ese orden.`,
      '3. En cada día, usa EXCLUSIVAMENTE valores de "exercise_id" existentes en el catálogo enviado y compatibles con el equipamiento indicado. No repitas el mismo exercise_id dentro del mismo día.',
      '4. Estructura JSON exacta requerida:',
      JSON.stringify({
        name: 'Nombre atractivo de la rutina (máx 80 caracteres)',
        description: 'Explicación breve de la distribución y progresión',
        goal: normalizedGoal,
        difficulty_level: profile?.experience_level || 'INTERMEDIATE',
        days: [
          {
            day_number: 1,
            day_of_week: uniqueSortedDays[0],
            name: 'Nombre del día (ej. Empuje - Pecho y Hombro)',
            exercises: [
              {
                exercise_id: catalogForPrompt[0].id,
                order_index: 1,
                sets: 4,
                reps_range: '8-12',
                rest_seconds: 90,
                target_rpe: 8,
                notes: 'Consejo técnico breve (máx 120 caracteres)',
              },
            ],
          },
        ],
      }),
    ].join('\n');

    let parsedDraft = null;
    let source = 'FALLBACK';
    const apiKey = process.env.GEMINI_API_KEY;

    if (apiKey && apiKey.trim() !== '') {
      for (const model of getCandidateGeminiModels()) {
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
          const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptText }] }],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.4,
              },
            }),
            signal: AbortSignal.timeout(25000),
          });

          if (response.ok) {
            const data = await response.json();
            const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
            const cleaned = cleanJsonText(rawText);
            if (cleaned) {
              parsedDraft = JSON.parse(cleaned);
              source = 'GEMINI';
              break;
            }
          }
          if (response.status !== 404) break;
        } catch (aiErr) {
          parsedDraft = null;
          break;
        }
      }
    }

    const fallbackDraft = buildStructuredFallbackDraft({
      daysOfWeek: uniqueSortedDays,
      sessionDuration: session_duration_minutes,
      normalizedGoal,
      goalText: goal,
      equipmentText: equipment,
      focusArea: focus_area,
      exercises,
    });

    const baseDraft = parsedDraft && typeof parsedDraft === 'object' ? parsedDraft : fallbackDraft;

    // Validar y filtrar estrictamente cada día y cada exercise_id contra Neon
    const rawDays = Array.isArray(baseDraft.days) ? baseDraft.days : [];
    const validatedDays = uniqueSortedDays.map((dow, idx) => {
      const candidateDay =
        rawDays.find((d) => Number(d?.day_of_week) === dow) || rawDays[idx] || null;
      const fallbackDay = fallbackDraft.days[idx];

      const seenInDay = new Set();
      const rawExercises = Array.isArray(candidateDay?.exercises) ? candidateDay.exercises : [];

      const validExercises = [];
      for (const item of rawExercises) {
        const exId = Number(item?.exercise_id);
        if (!Number.isInteger(exId) || !exerciseMap.has(exId) || seenInDay.has(exId)) {
          continue;
        }
        seenInDay.add(exId);
        const realEx = exerciseMap.get(exId);

        const setsNum = Math.min(10, Math.max(1, Math.round(Number(item.sets) || 3)));
        const rawReps = item.reps_range ?? item.reps ?? '8-12';
        const repsRange = String(rawReps).trim().slice(0, 30) || '8-12';
        const restSec = Math.min(
          600,
          Math.max(15, Math.round(Number(item.rest_seconds ?? item.rest_time_seconds ?? 90)))
        );
        const rpeVal =
          item.target_rpe != null && !Number.isNaN(Number(item.target_rpe))
            ? Math.min(10, Math.max(1, Math.round(Number(item.target_rpe))))
            : 8;
        const notesVal =
          typeof item.notes === 'string' && item.notes.trim() !== ''
            ? item.notes.trim().slice(0, 255)
            : null;

        validExercises.push({
          exercise_id: exId,
          order_index: validExercises.length + 1,
          sets: setsNum,
          reps_range: repsRange,
          rest_seconds: restSec,
          target_rpe: rpeVal,
          notes: notesVal,
          exercise: formatExercisePreview(realEx),
        });
      }

      // Si el día quedó vacío tras filtrar IDs inválidos, rellenar desde el respaldo real
      if (validExercises.length === 0 && fallbackDay) {
        for (const fbEx of fallbackDay.exercises) {
          const realEx = exerciseMap.get(fbEx.exercise_id);
          if (!realEx) continue;
          validExercises.push({
            ...fbEx,
            order_index: validExercises.length + 1,
            exercise: formatExercisePreview(realEx),
          });
        }
      }

      const dayName =
        typeof (candidateDay?.name ?? candidateDay?.day_name) === 'string' &&
        (candidateDay.name ?? candidateDay.day_name).trim().length >= 2
          ? (candidateDay.name ?? candidateDay.day_name).trim().slice(0, 100)
          : fallbackDay.name;

      return {
        day_number: idx + 1,
        day_of_week: dow,
        name: dayName,
        exercises: validExercises,
      };
    });

    const resolvedGoalCandidate = normalizeGoal(baseDraft.goal);
    const finalGoal = ['HYPERTROPHY', 'STRENGTH', 'FAT_LOSS', 'HEALTH'].includes(
      resolvedGoalCandidate
    )
      ? resolvedGoalCandidate
      : normalizedGoal;

    const resolvedDiffCandidate = normalizeDifficulty(
      baseDraft.difficulty_level || profile?.experience_level
    );
    const finalDifficulty = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].includes(resolvedDiffCandidate)
      ? resolvedDiffCandidate
      : 'INTERMEDIATE';

    const routineDraft = {
      name:
        typeof baseDraft.name === 'string' && baseDraft.name.trim().length >= 3
          ? baseDraft.name.trim().slice(0, 100)
          : fallbackDraft.name,
      description:
        typeof baseDraft.description === 'string' && baseDraft.description.trim() !== ''
          ? baseDraft.description.trim()
          : fallbackDraft.description,
      goal: finalGoal,
      difficulty_level: finalDifficulty,
      origin: req.user.role_code === 'TRN' ? 'TRAINER' : 'AI',
      days: validatedDays,
    };

    // Guardar en ai_history sin romper la respuesta ante cualquier detalle secundario
    let ai_history_id = null;
    try {
      const historyRecord = await prisma.ai_history.create({
        data: {
          user_id: req.user.id,
          request_type: 'GENERATE_ROUTINE',
          prompt_sent: JSON.stringify({
            days_of_week: uniqueSortedDays,
            session_duration_minutes,
            goal,
            equipment,
            focus_area: focus_area ?? null,
            notes: notes ?? null,
          }),
          ai_response: JSON.stringify(routineDraft),
        },
        select: { id: true },
      });
      ai_history_id = historyRecord.id;
    } catch (historyErr) {
      ai_history_id = null;
    }

    res.status(200).json({
      message: 'Borrador de rutina generado exitosamente',
      source,
      ai_history_id,
      routine: routineDraft,
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al generar la rutina con IA' });
  }
};

module.exports = { consultAi, getAiHistory, clearAiHistory, generateStructuredRoutine };
