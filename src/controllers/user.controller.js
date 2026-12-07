const bcrypt = require('bcryptjs');
const prisma = require('../config/prisma');
const {
  idParamSchema,
  listUsersQuerySchema,
  changePasswordSchema,
  updateStatusSchema,
  updateRoleSchema,
} = require('../schemas/user.schema');

// Nunca se expone password_hash
const publicSelect = {
  id: true,
  role_code: true,
  first_name: true,
  last_name: true,
  email: true,
  gender: true,
  birth_date: true,
  profile_status: true,
  created_at: true,
  updated_at: true,
  last_login: true,
};

const invalid = (res, error, label = 'Datos inválidos') =>
  res.status(400).json({
    error: label,
    detalles: error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message)),
  });

// PATCH /api/users/me/password
const changeMyPassword = async (req, res) => {
  try {
    const validation = changePasswordSchema.safeParse(req.body);
    if (!validation.success) return invalid(res, validation.error);
    const { current_password, new_password } = validation.data;

    const user = await prisma.users.findUnique({ where: { id: req.user.id } });
    if (!user || user.profile_status !== 'ACTIVE') {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const ok = await bcrypt.compare(current_password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'La contraseña actual es incorrecta' });
    }

    const password_hash = await bcrypt.hash(new_password, 10);
    await prisma.users.update({
      where: { id: user.id },
      data: { password_hash, updated_at: new Date() },
    });

    res.status(200).json({ message: 'Contraseña actualizada correctamente' });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.status(500).json({ error: 'Error al cambiar la contraseña' });
  }
};

// GET /api/users
const getUsers = async (req, res) => {
  try {
    const query = listUsersQuerySchema.safeParse(req.query);
    if (!query.success) return invalid(res, query.error, 'Parámetros inválidos');
    const { role_code, profile_status, page, limit } = query.data;

    const where = {};
    if (role_code) where.role_code = role_code;
    if (profile_status) where.profile_status = profile_status;

    const [total, users] = await Promise.all([
      prisma.users.count({ where }),
      prisma.users.findMany({
        where,
        select: publicSelect,
        orderBy: { id: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.status(200).json({
      page,
      limit,
      total,
      total_pages: Math.ceil(total / limit),
      users,
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener usuarios' });
  }
};

// GET /api/users/:id
const getUserById = async (req, res) => {
  try {
    const params = idParamSchema.safeParse(req.params);
    if (!params.success) return invalid(res, params.error, 'ID inválido');

    const user = await prisma.users.findUnique({
      where: { id: params.data.id },
      select: { ...publicSelect, trainer_profile: true, client_profile: true },
    });
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    res.status(200).json(user);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener el usuario' });
  }
};

// PATCH /api/users/:id/status
const updateUserStatus = async (req, res) => {
  try {
    const params = idParamSchema.safeParse(req.params);
    if (!params.success) return invalid(res, params.error, 'ID inválido');
    const validation = updateStatusSchema.safeParse(req.body);
    if (!validation.success) return invalid(res, validation.error);

    if (params.data.id === req.user.id && validation.data.profile_status !== 'ACTIVE') {
      return res.status(400).json({ error: 'Un administrador no puede desactivar su propia cuenta' });
    }

    const updated = await prisma.users.update({
      where: { id: params.data.id },
      data: { profile_status: validation.data.profile_status, updated_at: new Date() },
      select: publicSelect,
    });
    res.status(200).json({ message: 'Estado actualizado', user: updated });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.status(500).json({ error: 'Error al actualizar el estado' });
  }
};

// PATCH /api/users/:id/role
const updateUserRole = async (req, res) => {
  try {
    const params = idParamSchema.safeParse(req.params);
    if (!params.success) return invalid(res, params.error, 'ID inválido');
    const validation = updateRoleSchema.safeParse(req.body);
    if (!validation.success) return invalid(res, validation.error);

    if (params.data.id === req.user.id) {
      return res.status(400).json({ error: 'Un administrador no puede cambiar su propio rol' });
    }

    const updated = await prisma.users.update({
      where: { id: params.data.id },
      data: { role_code: validation.data.role_code, updated_at: new Date() },
      select: publicSelect,
    });
    res.status(200).json({ message: 'Rol actualizado', user: updated });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    if (error.code === 'P2003') {
      return res.status(400).json({ error: 'Rol inexistente en la tabla role' });
    }
    res.status(500).json({ error: 'Error al actualizar el rol' });
  }
};

module.exports = { changeMyPassword, getUsers, getUserById, updateUserStatus, updateUserRole };
