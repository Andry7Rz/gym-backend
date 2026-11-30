const prisma = require('../config/prisma');

// Un CLI solo accede a sus datos; un TRN solo a clientes vinculados (ACTIVE); ADM a todos.
const canAccessClient = async (user, clientId) => {
  if (user.role_code === 'ADM') return true;
  if (user.role_code === 'CLI') return user.id === clientId;
  if (user.role_code === 'TRN') {
    const link = await prisma.trainer_client.findFirst({
      where: { trainer_id: user.id, client_id: clientId, status: 'ACTIVE' },
      select: { client_id: true },
    });
    return !!link;
  }
  return false;
};

module.exports = { canAccessClient };
