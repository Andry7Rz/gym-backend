const prisma = require('../config/prisma');
const {
  otherUserIdParamSchema,
  getMessagesQuerySchema,
  sendMessageSchema,
} = require('../schemas/message.schema');

const hasActiveRelationship = async (userAId, userBId) => {
  if (userAId === userBId) return false;

  const relation = await prisma.trainer_client.findFirst({
    where: {
      status: 'ACTIVE',
      OR: [
        { trainer_id: userAId, client_id: userBId },
        { trainer_id: userBId, client_id: userAId },
      ],
    },
    select: { trainer_id: true, client_id: true },
  });

  return Boolean(relation);
};

// GET /api/messages/conversations  (CLI, TRN, ADM)
const getConversations = async (req, res) => {
  try {
    const userId = req.user.id;

    const activeLinks = await prisma.trainer_client.findMany({
      where: {
        status: 'ACTIVE',
        OR: [{ trainer_id: userId }, { client_id: userId }],
      },
      orderBy: { assigned_at: 'desc' },
      include: {
        users_trainer_client_trainer_idTousers: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            avatar_id: true,
            role_code: true,
          },
        },
        users_trainer_client_client_idTousers: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            avatar_id: true,
            role_code: true,
          },
        },
      },
    });

    const conversations = await Promise.all(
      activeLinks.map(async (link) => {
        const other =
          link.trainer_id === userId
            ? link.users_trainer_client_client_idTousers
            : link.users_trainer_client_trainer_idTousers;

        const [lastMessage, unreadCount] = await Promise.all([
          prisma.direct_message.findFirst({
            where: {
              OR: [
                { sender_id: userId, receiver_id: other.id },
                { sender_id: other.id, receiver_id: userId },
              ],
            },
            orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
            select: {
              id: true,
              sender_id: true,
              receiver_id: true,
              content: true,
              is_read: true,
              created_at: true,
            },
          }),
          prisma.direct_message.count({
            where: {
              sender_id: other.id,
              receiver_id: userId,
              is_read: false,
            },
          }),
        ]);

        return {
          other_user: {
            id: other.id,
            first_name: other.first_name,
            last_name: other.last_name,
            full_name: `${other.first_name} ${other.last_name}`.trim(),
            avatar_id: other.avatar_id ?? null,
            role_code: other.role_code,
          },
          last_message: lastMessage,
          unread_count: unreadCount,
          _sort_ts: lastMessage
            ? new Date(lastMessage.created_at).getTime()
            : link.assigned_at
              ? new Date(link.assigned_at).getTime()
              : 0,
        };
      })
    );

    conversations.sort((a, b) => b._sort_ts - a._sort_ts);

    res.status(200).json(
      conversations.map(({ _sort_ts, ...conv }) => conv)
    );
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener conversaciones' });
  }
};

// GET /api/messages/:otherUserId  (CLI, TRN, ADM)
const getMessageHistory = async (req, res) => {
  try {
    const params = otherUserIdParamSchema.safeParse(req.params);
    const query = getMessagesQuerySchema.safeParse(req.query);
    if (!params.success || !query.success) {
      const issues = [
        ...(params.success ? [] : params.error.issues),
        ...(query.success ? [] : query.error.issues),
      ];
      return res.status(400).json({
        error: 'Parámetros inválidos',
        detalles: issues.map((i) => i.message),
      });
    }

    const userId = req.user.id;
    const { otherUserId } = params.data;
    const { limit } = query.data;

    const isLinked = await hasActiveRelationship(userId, otherUserId);
    if (!isLinked) {
      return res.status(403).json({
        error: 'Solo puedes consultar mensajes con usuarios vinculados activamente',
      });
    }

    await prisma.direct_message.updateMany({
      where: {
        sender_id: otherUserId,
        receiver_id: userId,
        is_read: false,
      },
      data: { is_read: true },
    });

    const [otherUser, latestMessages] = await Promise.all([
      prisma.users.findUnique({
        where: { id: otherUserId },
        select: {
          id: true,
          first_name: true,
          last_name: true,
          avatar_id: true,
          role_code: true,
        },
      }),
      prisma.direct_message.findMany({
        where: {
          OR: [
            { sender_id: userId, receiver_id: otherUserId },
            { sender_id: otherUserId, receiver_id: userId },
          ],
        },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: limit,
        select: {
          id: true,
          sender_id: true,
          receiver_id: true,
          content: true,
          is_read: true,
          created_at: true,
        },
      }),
    ]);

    const messages = latestMessages.reverse();

    res.status(200).json({
      other_user: otherUser
        ? {
            id: otherUser.id,
            first_name: otherUser.first_name,
            last_name: otherUser.last_name,
            full_name: `${otherUser.first_name} ${otherUser.last_name}`.trim(),
            avatar_id: otherUser.avatar_id ?? null,
            role_code: otherUser.role_code,
          }
        : null,
      messages,
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener historial de mensajes' });
  }
};

// POST /api/messages/:otherUserId  (CLI, TRN, ADM)
const sendMessage = async (req, res) => {
  try {
    const params = otherUserIdParamSchema.safeParse(req.params);
    const body = sendMessageSchema.safeParse(req.body);
    if (!params.success || !body.success) {
      const issues = [
        ...(params.success ? [] : params.error.issues),
        ...(body.success ? [] : body.error.issues),
      ];
      return res.status(400).json({
        error: 'Datos inválidos',
        detalles: issues.map((i) => i.message),
      });
    }

    const userId = req.user.id;
    const { otherUserId } = params.data;
    const { content } = body.data;

    const isLinked = await hasActiveRelationship(userId, otherUserId);
    if (!isLinked) {
      return res.status(403).json({
        error: 'Solo puedes enviar mensajes a usuarios vinculados activamente',
      });
    }

    const created = await prisma.direct_message.create({
      data: {
        sender_id: userId,
        receiver_id: otherUserId,
        content,
      },
      select: {
        id: true,
        sender_id: true,
        receiver_id: true,
        content: true,
        is_read: true,
        created_at: true,
      },
    });

    res.status(201).json(created);
  } catch (error) {
    if (error.code === 'P2003') {
      return res.status(404).json({ error: 'Usuario destinatario no encontrado' });
    }
    res.status(500).json({ error: 'Error al enviar mensaje' });
  }
};

module.exports = {
  getConversations,
  getMessageHistory,
  sendMessage,
};
