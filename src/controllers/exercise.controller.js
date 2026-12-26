const prisma = require('../config/prisma');
const { z } = require('zod');
const { createExerciseSchema, updateExerciseSchema } = require('../schemas/exercise.schema');

const idParamSchema = z.object({ id: z.coerce.number().int().positive('ID inválido') });

const formatExercise = (ex) => ({
  ...ex,
  difficulty: ex.difficulty ?? ex.difficulty_level,
});

const syncDifficultyFields = (data) => {
  const resolved = data.difficulty ?? data.difficulty_level;
  if (!resolved) return data;
  return {
    ...data,
    difficulty: resolved,
    difficulty_level: resolved,
  };
};

// Solo el creador o un ADM puede modificar/eliminar un ejercicio
const checkOwnership = async (id, user) => {
  const ex = await prisma.exercise.findUnique({ where: { id }, select: { created_by_id: true } });
  if (!ex) return { status: 404, error: 'Ejercicio no encontrado' };
  if (user.role_code !== 'ADM' && ex.created_by_id !== user.id) {
    return { status: 403, error: 'Solo el creador o un administrador puede modificar este ejercicio' };
  }
  return null;
};

// operacion get
const getExercises = async (req, res) => {
  try {
    const exercises = await prisma.exercise.findMany({
      orderBy: { id: 'asc' },
    });
    res.status(200).json(exercises.map(formatExercise));
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener ejercicios' });
  }
};

// GET /api/exercises/:id
const getExerciseById = async (req, res) => {
  try {
    const params = idParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({ error: 'ID inválido', detalles: params.error.issues.map((i) => i.message) });
    }
    const exercise = await prisma.exercise.findUnique({ where: { id: params.data.id } });
    if (!exercise) return res.status(404).json({ error: 'Ejercicio no encontrado' });
    res.status(200).json(formatExercise(exercise));
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener ejercicio' });
  }
};

// POST para ejerciciosssssss
const createExercise = async (req, res) => {
  try {
    const validation = createExerciseSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => i.message),
      });
    }

    const newExercise = await prisma.exercise.create({
      data: {
        ...syncDifficultyFields(validation.data),
        created_by_id: req.user.id,
      },
    });

    res.status(201).json({
      message: 'Ejercicio creado',
      exercise: formatExercise(newExercise),
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al crear ejercicio' });
  }
};


// PUT /api/exercises/:id
const updateExercise = async (req, res) => {
  try {
    const params = idParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({ error: 'ID inválido', detalles: params.error.issues.map((i) => i.message) });
    }
    const validation = updateExerciseSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }
    if (Object.keys(validation.data).length === 0) {
      return res.status(400).json({ error: 'Debe enviar al menos un campo para actualizar' });
    }
    const denied = await checkOwnership(params.data.id, req.user);
    if (denied) return res.status(denied.status).json({ error: denied.error });

    const updated = await prisma.exercise.update({
      where: { id: params.data.id },
      data: syncDifficultyFields(validation.data),
    });
    res.status(200).json({ message: 'Ejercicio actualizado', exercise: formatExercise(updated) });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Ejercicio no encontrado' });
    }
    res.status(500).json({ error: 'Error al actualizar ejercicio' });
  }
};

// DELETE /api/exercises/:id
const deleteExercise = async (req, res) => {
  try {
    const params = idParamSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({ error: 'ID inválido', detalles: params.error.issues.map((i) => i.message) });
    }
    const denied = await checkOwnership(params.data.id, req.user);
    if (denied) return res.status(denied.status).json({ error: denied.error });

    await prisma.exercise.delete({
      where: { id: params.data.id },
    });
    res.status(200).json({ message: 'Ejercicio eliminado correctamente' });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Ejercicio no encontrado' });
    }
    if (error.code === 'P2003') {
      return res.status(409).json({ error: 'No se puede eliminar: el ejercicio está siendo usado en una o más rutinas' });
    }
    res.status(500).json({ error: 'Error al eliminar ejercicio' });
  }
};

module.exports = { getExercises, getExerciseById, createExercise, updateExercise, deleteExercise };