const prisma = require('../config/prisma');
const { consultAiSchema } = require('../schemas/ai.schema');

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

const generateAiResponse = async (request_type, prompt) => {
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
              parts: [{ text: `${CONTEXT_BY_TYPE[request_type]}\n\nConsulta del usuario: ${prompt}` }],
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

    const { request_type, prompt_sent } = validation.data;
    const ai_response = await generateAiResponse(request_type, prompt_sent);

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
