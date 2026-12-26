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

const DEFAULT_GEMINI_MODELS = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite'];

const getCandidateGeminiModels = () => {
  const envModel = process.env.GEMINI_MODEL && process.env.GEMINI_MODEL.trim();
  return [...new Set([envModel, ...DEFAULT_GEMINI_MODELS].filter(Boolean))];
};

const generateAiResponse = async (request_type, prompt, dbContext) => {
  const apiKey = process.env.GEMINI_API_KEY;

  if (apiKey && apiKey.trim() !== '') {
    for (const model of getCandidateGeminiModels()) {
      try {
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
          signal: AbortSignal.timeout(15000),
        });

        if (response.ok) {
          const data = await response.json();
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (typeof text === 'string' && text.trim() !== '') {
            return text.trim();
          }
        }
        if (response.status !== 404) break;
      } catch (err) {
        break;
      }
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

module.exports = { consultAi, getAiHistory, generateStructuredRoutine };
