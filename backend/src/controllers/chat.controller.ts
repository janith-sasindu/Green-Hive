import { Response } from 'express';
import { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db';
import { MarketplaceRequest } from '../middleware/marketplaceAuth';
import { emitToConversation, emitToUser, isUserOnline } from '../realtime/chatSocket';
import { ensureChatSchema } from '../utils/chatHelpers';

type ChatRole = 'farmer' | 'seller';

const MAX_MESSAGE_LENGTH = 4000;
const ALLOWED_MESSAGE_TYPES = new Set(['text', 'image', 'file']);

function toPositiveInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function sanitizeMessageText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n').trim();
}

function formatAdContext(row: RowDataPacket) {
  if (row.ad_id && row.ad_title) {
    return {
      kind: 'product' as const,
      id: Number(row.ad_id),
      title: String(row.ad_title),
      category: row.ad_category ? String(row.ad_category) : null,
      pricePerKg: Number(row.ad_price_per_kg ?? 0),
      quantityAvailable: Number(row.ad_quantity_available ?? 0),
      unit: String(row.ad_unit || 'kg'),
      location: row.ad_location ? String(row.ad_location) : null,
      imageUrl: row.ad_image_url ? String(row.ad_image_url) : null,
    };
  }
  if (row.req_id && row.req_title) {
    return {
      kind: 'requirement' as const,
      id: Number(row.req_id),
      title: String(row.req_title),
      category: row.req_category ? String(row.req_category) : null,
      pricePerKg: Number(row.req_price_per_kg ?? 0),
      quantityAvailable: Number(row.req_quantity_required ?? 0),
      unit: String(row.req_unit || 'kg'),
      location: row.req_location ? String(row.req_location) : null,
      imageUrl: null,
    };
  }
  return null;
}

function formatMessageRow(row: RowDataPacket) {
  return {
    id: Number(row.id),
    conversationId: Number(row.conversation_id),
    senderId: Number(row.sender_id),
    receiverId: Number(row.receiver_id),
    clientMessageId: row.client_message_id ?? null,
    messageText: String(row.message_text ?? ''),
    messageType: (row.message_type || 'text') as 'text' | 'image' | 'file',
    attachmentUrl: row.attachment_url ?? null,
    adContext: formatAdContext(row),
    isRead: Boolean(row.is_read),
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  };
}

const AD_SELECT_COLUMNS = `
  sad.id AS ad_id,
  sad.title AS ad_title,
  sad.category AS ad_category,
  sad.price_per_kg AS ad_price_per_kg,
  sad.quantity_available AS ad_quantity_available,
  sad.unit AS ad_unit,
  sad.location AS ad_location,
  CASE
    WHEN sad.image_url LIKE 'data:image/%' THEN CONCAT('/farmer/products/', sad.id, '/image?v=', UNIX_TIMESTAMP(sad.updated_at))
    ELSE sad.image_url
  END AS ad_image_url,
  rad.id AS req_id,
  rad.title AS req_title,
  rad.category AS req_category,
  rad.target_price_per_kg AS req_price_per_kg,
  rad.quantity_required AS req_quantity_required,
  rad.unit AS req_unit,
  rad.location AS req_location
`;

async function resolveValidFarmerAdId(
  executor: Pick<PoolConnection, 'execute'>,
  adId: number | null,
  farmerId: number
): Promise<number | null> {
  if (!adId) return null;
  const [rows] = await executor.execute<RowDataPacket[]>(
    'SELECT id FROM selling_ads WHERE id = ? AND farmer_id = ? LIMIT 1',
    [adId, farmerId]
  );
  return rows.length > 0 ? Number(rows[0].id) : null;
}

async function resolveValidSellerRequirementId(
  executor: Pick<PoolConnection, 'execute'>,
  requirementId: number | null,
  sellerId: number
): Promise<number | null> {
  if (!requirementId) return null;
  const [rows] = await executor.execute<RowDataPacket[]>(
    'SELECT id FROM requirement_ads WHERE id = ? AND seller_id = ? LIMIT 1',
    [requirementId, sellerId]
  );
  return rows.length > 0 ? Number(rows[0].id) : null;
}

async function fetchConversationSummaryForUser(
  executor: Pick<PoolConnection, 'query' | 'execute'>,
  conversationId: number,
  userId: number
) {
  const [rows] = await executor.execute<RowDataPacket[]>(
    `SELECT
       c.id,
       c.farmer_id,
       c.seller_id,
       c.created_at,
       c.updated_at,
       c.last_message_at,
       other.id AS other_id,
       other.name AS other_name,
       other.role AS other_role,
       other.location AS other_location,
       CASE
         WHEN other.role = 'farmer' THEN fp.avatar_url
         ELSE sp.avatar_url
       END AS other_avatar_url,
       COALESCE(p.is_online, 0) AS presence_online,
       p.last_seen_at,
       COALESCE(cus.is_deleted, 0) AS is_deleted,
       COALESCE(cus.cleared_before_message_id, 0) AS cleared_before_id,
       lm.id AS last_msg_id,
       lm.message_text AS last_msg_text,
       lm.sender_id AS last_msg_sender_id,
       lm.is_read AS last_msg_is_read,
       lm.created_at AS last_msg_created_at,
       ${AD_SELECT_COLUMNS},
       (
         SELECT COUNT(*)
         FROM messages um
         WHERE um.conversation_id = c.id
           AND um.receiver_id = ?
           AND um.is_read = 0
           AND um.id > COALESCE(cus.cleared_before_message_id, 0)
       ) AS unread_count
     FROM conversations c
     JOIN users other
       ON other.id = CASE WHEN c.farmer_id = ? THEN c.seller_id ELSE c.farmer_id END
     LEFT JOIN farmer_profiles fp ON fp.user_id = other.id
     LEFT JOIN seller_profiles sp ON sp.seller_id = other.id
     LEFT JOIN chat_user_presence p ON p.user_id = other.id
     LEFT JOIN conversation_user_settings cus
       ON cus.conversation_id = c.id AND cus.user_id = ?
     LEFT JOIN (
       SELECT c2.id AS conversation_id, MAX(m2.id) AS last_msg_id
       FROM conversations c2
       LEFT JOIN conversation_user_settings cus2
         ON cus2.conversation_id = c2.id AND cus2.user_id = ?
       JOIN messages m2
         ON m2.conversation_id = c2.id
        AND m2.id > COALESCE(cus2.cleared_before_message_id, 0)
       WHERE c2.id = ?
       GROUP BY c2.id
     ) lm_ref ON lm_ref.conversation_id = c.id
     LEFT JOIN messages lm ON lm.id = lm_ref.last_msg_id
     LEFT JOIN selling_ads sad ON sad.id = c.selling_ad_id
     LEFT JOIN requirement_ads rad ON rad.id = c.requirement_ad_id
     WHERE c.id = ?
       AND (c.farmer_id = ? OR c.seller_id = ?)
     LIMIT 1`,
    [userId, userId, userId, userId, conversationId, conversationId, userId, userId]
  );

  const r = rows[0];
  if (!r) return null;

  const otherId = Number(r.other_id);
  const online = isUserOnline(otherId) || Boolean(r.presence_online);

  return {
    id: Number(r.id),
    farmerId: Number(r.farmer_id),
    sellerId: Number(r.seller_id),
    participant: {
      id: otherId,
      name: String(r.other_name || 'User'),
      role: (String(r.other_role || 'farmer') === 'seller' ? 'seller' : 'farmer') as ChatRole,
      location: r.other_location ?? null,
      avatarUrl: r.other_avatar_url ?? null,
      isOnline: online,
      lastSeenAt: online
        ? null
        : r.last_seen_at
          ? new Date(r.last_seen_at).toISOString()
          : null,
    },
    lastMessage: r.last_msg_id
      ? {
          id: Number(r.last_msg_id),
          text: String(r.last_msg_text ?? ''),
          senderId: Number(r.last_msg_sender_id),
          isRead: Boolean(r.last_msg_is_read),
          createdAt: new Date(r.last_msg_created_at).toISOString(),
        }
      : null,
    unreadCount: Number(r.unread_count ?? 0),
    isDeleted: Boolean(r.is_deleted),
    adContext: formatAdContext(r),
    lastMessageAt: r.last_msg_created_at
      ? new Date(r.last_msg_created_at).toISOString()
      : r.last_message_at
        ? new Date(r.last_message_at).toISOString()
        : new Date(r.created_at).toISOString(),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

/**
 * GET /api/chat/conversations
 * Lists active (non-deleted) conversations for the authenticated farmer or seller, sorted newest first.
 */
export const listConversations = async (req: MarketplaceRequest, res: Response) => {
  try {
    await ensureChatSchema();
    const userId = req.user!.id;

    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT
         c.id,
         c.farmer_id,
         c.seller_id,
         c.created_at,
         c.last_message_at,
         other.id AS other_id,
         other.name AS other_name,
         other.role AS other_role,
         other.location AS other_location,
         CASE
           WHEN other.role = 'farmer' THEN fp.avatar_url
           ELSE sp.avatar_url
         END AS other_avatar_url,
         COALESCE(p.is_online, 0) AS presence_online,
         p.last_seen_at,
         lm.id AS last_msg_id,
         lm.message_text AS last_msg_text,
         lm.sender_id AS last_msg_sender_id,
         lm.is_read AS last_msg_is_read,
         lm.created_at AS last_msg_created_at,
         ${AD_SELECT_COLUMNS},
         (
           SELECT COUNT(*)
           FROM messages um
           WHERE um.conversation_id = c.id
             AND um.receiver_id = ?
             AND um.is_read = 0
             AND um.id > COALESCE(cus.cleared_before_message_id, 0)
         ) AS unread_count
       FROM conversations c
       JOIN users other
         ON other.id = CASE WHEN c.farmer_id = ? THEN c.seller_id ELSE c.farmer_id END
       LEFT JOIN farmer_profiles fp ON fp.user_id = other.id
       LEFT JOIN seller_profiles sp ON sp.seller_id = other.id
       LEFT JOIN chat_user_presence p ON p.user_id = other.id
       LEFT JOIN conversation_user_settings cus
         ON cus.conversation_id = c.id AND cus.user_id = ?
       LEFT JOIN (
         SELECT c2.id AS conversation_id, MAX(m2.id) AS last_msg_id
         FROM conversations c2
         LEFT JOIN conversation_user_settings cus2
           ON cus2.conversation_id = c2.id AND cus2.user_id = ?
         JOIN messages m2
           ON m2.conversation_id = c2.id
          AND m2.id > COALESCE(cus2.cleared_before_message_id, 0)
         WHERE c2.farmer_id = ? OR c2.seller_id = ?
         GROUP BY c2.id
       ) lm_ref ON lm_ref.conversation_id = c.id
       LEFT JOIN messages lm ON lm.id = lm_ref.last_msg_id
       LEFT JOIN selling_ads sad ON sad.id = c.selling_ad_id
       LEFT JOIN requirement_ads rad ON rad.id = c.requirement_ad_id
       WHERE (c.farmer_id = ? OR c.seller_id = ?)
         AND COALESCE(cus.is_deleted, 0) = 0
       ORDER BY COALESCE(lm.created_at, c.last_message_at, c.created_at) DESC, c.id DESC`,
      [userId, userId, userId, userId, userId, userId, userId, userId]
    );

    const conversations = rows.map((r) => {
      const otherId = Number(r.other_id);
      const online = isUserOnline(otherId) || Boolean(r.presence_online);
      return {
        id: Number(r.id),
        farmerId: Number(r.farmer_id),
        sellerId: Number(r.seller_id),
        participant: {
          id: otherId,
          name: String(r.other_name || 'User'),
          role: (String(r.other_role || 'farmer') === 'seller' ? 'seller' : 'farmer') as ChatRole,
          location: r.other_location ?? null,
          avatarUrl: r.other_avatar_url ?? null,
          isOnline: online,
          lastSeenAt: online
            ? null
            : r.last_seen_at
              ? new Date(r.last_seen_at).toISOString()
              : null,
        },
        lastMessage: r.last_msg_id
          ? {
              id: Number(r.last_msg_id),
              text: String(r.last_msg_text ?? ''),
              senderId: Number(r.last_msg_sender_id),
              isRead: Boolean(r.last_msg_is_read),
              createdAt: new Date(r.last_msg_created_at).toISOString(),
            }
          : null,
        unreadCount: Number(r.unread_count ?? 0),
        adContext: formatAdContext(r),
        lastMessageAt: r.last_msg_created_at
          ? new Date(r.last_msg_created_at).toISOString()
          : r.last_message_at
            ? new Date(r.last_message_at).toISOString()
            : new Date(r.created_at).toISOString(),
        createdAt: new Date(r.created_at).toISOString(),
      };
    });

    const totalUnreadCount = conversations.reduce((sum, item) => sum + item.unreadCount, 0);

    return res.status(200).json({
      success: true,
      conversations,
      totalUnreadCount,
    });
  } catch (error) {
    console.error('List conversations error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load conversations.',
    });
  }
};

/**
 * POST /api/chat/conversations
 * Finds the unique farmer-seller conversation or creates it, reopening if previously deleted by caller.
 */
export const findOrCreateConversation = async (req: MarketplaceRequest, res: Response) => {
  try {
    await ensureChatSchema();
    const userId = req.user!.id;
    const userRole = req.user!.role as ChatRole;

    const rawOtherId =
      req.body?.otherUserId ??
      req.body?.targetUserId ??
      (userRole === 'seller' ? req.body?.farmerId : req.body?.sellerId);
    const otherUserId = toPositiveInt(rawOtherId);
    const requestedAdId = toPositiveInt(req.body?.sellingAdId ?? req.body?.adId);
    const requestedReqAdId = toPositiveInt(req.body?.requirementAdId);

    if (!otherUserId || otherUserId === userId) {
      return res.status(400).json({
        success: false,
        message: 'A valid recipient user is required.',
      });
    }

    const expectedOtherRole: ChatRole = userRole === 'farmer' ? 'seller' : 'farmer';
    const [otherRows] = await pool.execute<RowDataPacket[]>(
      "SELECT id, role, status FROM users WHERE id = ? AND status = 'active' LIMIT 1",
      [otherUserId]
    );
    const otherUser = otherRows[0];

    if (!otherUser || otherUser.role !== expectedOtherRole) {
      return res.status(404).json({
        success: false,
        message: `Target ${expectedOtherRole} account not found.`,
      });
    }

    const farmerId = userRole === 'farmer' ? userId : otherUserId;
    const sellerId = userRole === 'seller' ? userId : otherUserId;
    const validAdId =
      userRole === 'seller' ? await resolveValidFarmerAdId(pool, requestedAdId, farmerId) : null;
    const validReqAdId =
      userRole === 'farmer'
        ? await resolveValidSellerRequirementId(pool, requestedReqAdId, sellerId)
        : null;

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [existingRows] = await conn.execute<RowDataPacket[]>(
        'SELECT id FROM conversations WHERE farmer_id = ? AND seller_id = ? LIMIT 1',
        [farmerId, sellerId]
      );

      let conversationId: number;
      let created = false;
      if (existingRows.length > 0) {
        conversationId = Number(existingRows[0].id);
        if (validAdId) {
          await conn.execute(
            'UPDATE conversations SET selling_ad_id = ?, requirement_ad_id = NULL WHERE id = ?',
            [validAdId, conversationId]
          );
        } else if (validReqAdId) {
          await conn.execute(
            'UPDATE conversations SET requirement_ad_id = ?, selling_ad_id = NULL WHERE id = ?',
            [validReqAdId, conversationId]
          );
        }
      } else {
        const [insertResult] = await conn.execute<ResultSetHeader>(
          `INSERT INTO conversations (farmer_id, seller_id, selling_ad_id, requirement_ad_id)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             id = LAST_INSERT_ID(id),
             selling_ad_id = COALESCE(VALUES(selling_ad_id), selling_ad_id),
             requirement_ad_id = COALESCE(VALUES(requirement_ad_id), requirement_ad_id)`,
          [farmerId, sellerId, validAdId, validReqAdId]
        );
        conversationId = insertResult.insertId;
        created = true;
      }

      // Ensure conversation is visible again for the caller if they previously deleted it.
      await conn.execute(
        `INSERT INTO conversation_user_settings (conversation_id, user_id, is_deleted)
         VALUES (?, ?, 0)
         ON DUPLICATE KEY UPDATE is_deleted = 0`,
        [conversationId, userId]
      );

      await conn.commit();

      const conversation = await fetchConversationSummaryForUser(pool, conversationId, userId);
      return res.status(created ? 201 : 200).json({
        success: true,
        created,
        conversation,
      });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error('Find/create conversation error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to open conversation.',
    });
  }
};

/**
 * GET /api/chat/conversations/:conversationId/messages
 * Returns paginated message history visible to the authenticated participant.
 */
export const getConversationMessages = async (req: MarketplaceRequest, res: Response) => {
  try {
    await ensureChatSchema();
    const userId = req.user!.id;
    const conversationId = toPositiveInt(req.params.conversationId);
    if (!conversationId) {
      return res.status(400).json({ success: false, message: 'Invalid conversation ID.' });
    }

    const [convRows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, farmer_id, seller_id FROM conversations WHERE id = ? LIMIT 1',
      [conversationId]
    );
    const conv = convRows[0];
    if (!conv) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }
    if (Number(conv.farmer_id) !== userId && Number(conv.seller_id) !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const rawLimit = Number(req.query.limit ?? 30);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 30;
    const beforeId = toPositiveInt(req.query.beforeId);

    const [settingsRows] = await pool.execute<RowDataPacket[]>(
      `SELECT is_deleted, COALESCE(cleared_before_message_id, 0) AS cleared_before_id
       FROM conversation_user_settings
       WHERE conversation_id = ? AND user_id = ?
       LIMIT 1`,
      [conversationId, userId]
    );
    const clearedBeforeId = Number(settingsRows[0]?.cleared_before_id ?? 0);

    const params: Array<number> = [conversationId, clearedBeforeId];
    let beforeClause = '';
    if (beforeId) {
      beforeClause = 'AND m.id < ?';
      params.push(beforeId);
    }
    const safeLimitPlusOne = Math.max(2, Math.min(limit + 1, 101));

    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT m.id, m.conversation_id, m.sender_id, m.receiver_id, m.client_message_id,
              m.message_text, m.message_type, m.attachment_url, m.is_read, m.read_at, m.created_at,
              ${AD_SELECT_COLUMNS}
       FROM messages m
       LEFT JOIN selling_ads sad ON sad.id = m.selling_ad_id
       LEFT JOIN requirement_ads rad ON rad.id = m.requirement_ad_id
       WHERE m.conversation_id = ?
         AND m.id > ?
         ${beforeClause}
       ORDER BY m.id DESC
       LIMIT ${safeLimitPlusOne}`,
      params
    );

    const hasMore = rows.length > limit;
    const pageRows = (hasMore ? rows.slice(0, limit) : rows).reverse();
    const conversation = await fetchConversationSummaryForUser(pool, conversationId, userId);

    return res.status(200).json({
      success: true,
      conversation,
      messages: pageRows.map(formatMessageRow),
      hasMore,
      nextBeforeId: pageRows.length > 0 ? Number(pageRows[0].id) : null,
    });
  } catch (error) {
    console.error('Get conversation messages error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load messages.',
    });
  }
};

/**
 * POST /api/chat/messages
 * Validates and persists a new message, updates conversation metadata, and broadcasts via Socket.IO.
 */
export const sendMessage = async (req: MarketplaceRequest, res: Response) => {
  try {
    await ensureChatSchema();
    const senderId = req.user!.id;
    const senderRole = req.user!.role as ChatRole;

    const messageText = sanitizeMessageText(req.body?.messageText ?? req.body?.text);
    const messageType = typeof req.body?.messageType === 'string' ? req.body.messageType.trim() : 'text';
    const attachmentUrl =
      typeof req.body?.attachmentUrl === 'string' ? req.body.attachmentUrl.trim() || null : null;
    const clientMessageId =
      typeof req.body?.clientMessageId === 'string'
        ? req.body.clientMessageId.trim().slice(0, 64) || null
        : null;

    if (!messageText || messageText.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        success: false,
        message: 'Message text must be between 1 and 4000 characters.',
      });
    }

    if (!ALLOWED_MESSAGE_TYPES.has(messageType)) {
      return res.status(400).json({
        success: false,
        message: 'Unsupported message type.',
      });
    }

    const reqConvId = toPositiveInt(req.body?.conversationId);
    const reqRecipientId = toPositiveInt(req.body?.recipientId);
    const requestedAdId = toPositiveInt(req.body?.sellingAdId ?? req.body?.adId);
    const requestedReqAdId = toPositiveInt(req.body?.requirementAdId);

    if (!reqConvId && !reqRecipientId) {
      return res.status(400).json({
        success: false,
        message: 'conversationId or recipientId is required.',
      });
    }

    const conn = await pool.getConnection();
    let conversationId = reqConvId ?? 0;
    let receiverId = 0;
    let validAdId: number | null = null;
    let validReqAdId: number | null = null;

    try {
      await conn.beginTransaction();

      if (conversationId) {
        const [convRows] = await conn.execute<RowDataPacket[]>(
          'SELECT id, farmer_id, seller_id FROM conversations WHERE id = ? LIMIT 1',
          [conversationId]
        );
        const conv = convRows[0];
        if (!conv) {
          await conn.rollback();
          return res.status(404).json({ success: false, message: 'Conversation not found.' });
        }
        const farmerId = Number(conv.farmer_id);
        const sellerId = Number(conv.seller_id);
        if (farmerId !== senderId && sellerId !== senderId) {
          await conn.rollback();
          return res.status(403).json({ success: false, message: 'Access denied.' });
        }
        receiverId = farmerId === senderId ? sellerId : farmerId;
        if (senderRole === 'seller' && requestedAdId) {
          validAdId = await resolveValidFarmerAdId(conn, requestedAdId, farmerId);
        } else if (senderRole === 'farmer' && requestedReqAdId) {
          validReqAdId = await resolveValidSellerRequirementId(conn, requestedReqAdId, sellerId);
        }
      } else {
        receiverId = reqRecipientId!;
        if (receiverId === senderId) {
          await conn.rollback();
          return res.status(400).json({ success: false, message: 'Cannot message yourself.' });
        }
        const expectedRecipientRole: ChatRole = senderRole === 'farmer' ? 'seller' : 'farmer';
        const [userRows] = await conn.execute<RowDataPacket[]>(
          "SELECT id, role FROM users WHERE id = ? AND status = 'active' LIMIT 1",
          [receiverId]
        );
        if (!userRows.length || userRows[0].role !== expectedRecipientRole) {
          await conn.rollback();
          return res.status(404).json({
            success: false,
            message: `Recipient ${expectedRecipientRole} not found.`,
          });
        }
        const farmerId = senderRole === 'farmer' ? senderId : receiverId;
        const sellerId = senderRole === 'seller' ? senderId : receiverId;
        if (senderRole === 'seller' && requestedAdId) {
          validAdId = await resolveValidFarmerAdId(conn, requestedAdId, farmerId);
        } else if (senderRole === 'farmer' && requestedReqAdId) {
          validReqAdId = await resolveValidSellerRequirementId(conn, requestedReqAdId, sellerId);
        }
        const [insertConv] = await conn.execute<ResultSetHeader>(
          `INSERT INTO conversations (farmer_id, seller_id, selling_ad_id, requirement_ad_id)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             id = LAST_INSERT_ID(id),
             selling_ad_id = COALESCE(VALUES(selling_ad_id), selling_ad_id),
             requirement_ad_id = COALESCE(VALUES(requirement_ad_id), requirement_ad_id)`,
          [farmerId, sellerId, validAdId, validReqAdId]
        );
        conversationId = insertConv.insertId;
      }

      if (clientMessageId) {
        const [dupRows] = await conn.execute<RowDataPacket[]>(
          `SELECT m.id, m.conversation_id, m.sender_id, m.receiver_id, m.client_message_id,
                  m.message_text, m.message_type, m.attachment_url, m.is_read, m.read_at, m.created_at,
                  ${AD_SELECT_COLUMNS}
           FROM messages m
           LEFT JOIN selling_ads sad ON sad.id = m.selling_ad_id
           LEFT JOIN requirement_ads rad ON rad.id = m.requirement_ad_id
           WHERE m.conversation_id = ? AND m.sender_id = ? AND m.client_message_id = ?
           LIMIT 1`,
          [conversationId, senderId, clientMessageId]
        );
        if (dupRows.length > 0) {
          await conn.commit();
          return res.status(200).json({
            success: true,
            duplicate: true,
            conversationId,
            message: formatMessageRow(dupRows[0]),
          });
        }
      }

      const [insertMsg] = await conn.execute<ResultSetHeader>(
        `INSERT INTO messages (conversation_id, sender_id, receiver_id, selling_ad_id, requirement_ad_id, client_message_id, message_text, message_type, attachment_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [conversationId, senderId, receiverId, validAdId, validReqAdId, clientMessageId, messageText, messageType, attachmentUrl]
      );

      const preview = messageText.slice(0, 240);
      await conn.execute(
        `UPDATE conversations
         SET last_message_preview = ?,
             last_message_at = CURRENT_TIMESTAMP,
             selling_ad_id = CASE WHEN ? IS NOT NULL THEN ? WHEN ? IS NOT NULL THEN NULL ELSE selling_ad_id END,
             requirement_ad_id = CASE WHEN ? IS NOT NULL THEN ? WHEN ? IS NOT NULL THEN NULL ELSE requirement_ad_id END
         WHERE id = ?`,
        [preview, validAdId, validAdId, validReqAdId, validReqAdId, validReqAdId, validAdId, conversationId]
      );

      // Re-open conversation for both participants so incoming messages surface even if previously deleted.
      for (const participantId of [senderId, receiverId]) {
        await conn.execute(
          `INSERT INTO conversation_user_settings (conversation_id, user_id, is_deleted)
           VALUES (?, ?, 0)
           ON DUPLICATE KEY UPDATE is_deleted = 0`,
          [conversationId, participantId]
        );
      }

      const [msgRows] = await conn.execute<RowDataPacket[]>(
        `SELECT m.id, m.conversation_id, m.sender_id, m.receiver_id, m.client_message_id,
                m.message_text, m.message_type, m.attachment_url, m.is_read, m.read_at, m.created_at,
                ${AD_SELECT_COLUMNS}
         FROM messages m
         LEFT JOIN selling_ads sad ON sad.id = m.selling_ad_id
         LEFT JOIN requirement_ads rad ON rad.id = m.requirement_ad_id
         WHERE m.id = ? LIMIT 1`,
        [insertMsg.insertId]
      );

      await conn.commit();

      const message = formatMessageRow(msgRows[0]);
      const [senderSummary, receiverSummary] = await Promise.all([
        fetchConversationSummaryForUser(pool, conversationId, senderId),
        fetchConversationSummaryForUser(pool, conversationId, receiverId),
      ]);

      emitToConversation(conversationId, 'message:new', { message });
      emitToUser(receiverId, 'message:new', { message, conversation: receiverSummary });
      emitToUser(senderId, 'message:new', { message, conversation: senderSummary });
      if (receiverSummary) {
        emitToUser(receiverId, 'conversation:updated', { conversation: receiverSummary });
      }
      if (senderSummary) {
        emitToUser(senderId, 'conversation:updated', { conversation: senderSummary });
      }

      return res.status(201).json({
        success: true,
        conversationId,
        message,
        conversation: senderSummary,
      });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error('Send message error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to send message.',
    });
  }
};

/**
 * PATCH /api/chat/conversations/:conversationId/read
 * Marks all unread messages received by the caller in a conversation as read.
 */
export const markConversationRead = async (req: MarketplaceRequest, res: Response) => {
  try {
    await ensureChatSchema();
    const userId = req.user!.id;
    const conversationId = toPositiveInt(req.params.conversationId);
    if (!conversationId) {
      return res.status(400).json({ success: false, message: 'Invalid conversation ID.' });
    }

    const [convRows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, farmer_id, seller_id FROM conversations WHERE id = ? LIMIT 1',
      [conversationId]
    );
    const conv = convRows[0];
    if (!conv) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }
    const farmerId = Number(conv.farmer_id);
    const sellerId = Number(conv.seller_id);
    if (farmerId !== userId && sellerId !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }
    const otherUserId = farmerId === userId ? sellerId : farmerId;

    const [updateResult] = await pool.execute<ResultSetHeader>(
      `UPDATE messages
       SET is_read = 1, read_at = CURRENT_TIMESTAMP
       WHERE conversation_id = ? AND receiver_id = ? AND is_read = 0`,
      [conversationId, userId]
    );

    await pool.execute(
      `INSERT INTO conversation_user_settings (conversation_id, user_id, is_deleted, last_read_at)
       VALUES (?, ?, 0, CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE last_read_at = CURRENT_TIMESTAMP`,
      [conversationId, userId]
    );

    const readAt = new Date().toISOString();
    if (updateResult.affectedRows > 0) {
      const readEvent = { conversationId, readerId: userId, readAt };
      emitToConversation(conversationId, 'messages:read', readEvent);
      emitToUser(otherUserId, 'messages:read', readEvent);
      emitToUser(userId, 'messages:read', readEvent);
    }

    const updatedSummary = await fetchConversationSummaryForUser(pool, conversationId, userId);
    if (updatedSummary) {
      emitToUser(userId, 'conversation:updated', { conversation: updatedSummary });
    }

    return res.status(200).json({
      success: true,
      updatedCount: updateResult.affectedRows,
      readAt,
    });
  } catch (error) {
    console.error('Mark conversation read error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to mark messages as read.',
    });
  }
};

/**
 * PATCH /api/chat/messages/:messageId/read
 * Marks a single received message as read.
 */
export const markMessageRead = async (req: MarketplaceRequest, res: Response) => {
  try {
    await ensureChatSchema();
    const userId = req.user!.id;
    const messageId = toPositiveInt(req.params.messageId);
    if (!messageId) {
      return res.status(400).json({ success: false, message: 'Invalid message ID.' });
    }

    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, conversation_id, sender_id, receiver_id, is_read FROM messages WHERE id = ? LIMIT 1',
      [messageId]
    );
    const msg = rows[0];
    if (!msg) {
      return res.status(404).json({ success: false, message: 'Message not found.' });
    }
    if (Number(msg.receiver_id) !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    if (!msg.is_read) {
      await pool.execute(
        'UPDATE messages SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE id = ? AND receiver_id = ?',
        [messageId, userId]
      );
      const readAt = new Date().toISOString();
      const payload = {
        conversationId: Number(msg.conversation_id),
        messageId,
        readerId: userId,
        readAt,
      };
      emitToConversation(Number(msg.conversation_id), 'messages:read', payload);
      emitToUser(Number(msg.sender_id), 'messages:read', payload);
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('Mark message read error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to mark message as read.',
    });
  }
};

/**
 * DELETE /api/chat/conversations/:conversationId
 * Hides/deletes a conversation ONLY for the authenticated participant while preserving
 * all messages and history for the other participant.
 */
export const deleteConversationForUser = async (req: MarketplaceRequest, res: Response) => {
  try {
    await ensureChatSchema();
    const userId = req.user!.id;
    const conversationId = toPositiveInt(req.params.conversationId);
    if (!conversationId) {
      return res.status(400).json({ success: false, message: 'Invalid conversation ID.' });
    }

    const [convRows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, farmer_id, seller_id FROM conversations WHERE id = ? LIMIT 1',
      [conversationId]
    );
    const conv = convRows[0];
    if (!conv) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }
    if (Number(conv.farmer_id) !== userId && Number(conv.seller_id) !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [maxRows] = await conn.execute<RowDataPacket[]>(
        'SELECT COALESCE(MAX(id), 0) AS max_id FROM messages WHERE conversation_id = ?',
        [conversationId]
      );
      const maxMsgId = Number(maxRows[0]?.max_id ?? 0);

      await conn.execute(
        `INSERT INTO conversation_user_settings
           (conversation_id, user_id, is_deleted, deleted_at, cleared_before_message_id)
         VALUES (?, ?, 1, CURRENT_TIMESTAMP, ?)
         ON DUPLICATE KEY UPDATE
           is_deleted = 1,
           deleted_at = CURRENT_TIMESTAMP,
           cleared_before_message_id = GREATEST(COALESCE(cleared_before_message_id, 0), VALUES(cleared_before_message_id))`,
        [conversationId, userId, maxMsgId]
      );

      // Clear caller's unread messages in this conversation so badge counts stay accurate.
      await conn.execute(
        `UPDATE messages
         SET is_read = 1, read_at = CURRENT_TIMESTAMP
         WHERE conversation_id = ? AND receiver_id = ? AND is_read = 0`,
        [conversationId, userId]
      );

      await conn.commit();

      emitToUser(userId, 'conversation:deleted', { conversationId });

      return res.status(200).json({
        success: true,
        conversationId,
        message: 'Conversation removed from your message list.',
      });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error('Delete conversation error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete conversation.',
    });
  }
};

/**
 * GET /api/chat/users/:userId/status
 * Returns live online/offline presence and last-seen timestamp for a chat participant.
 */
export const getUserPresenceStatus = async (req: MarketplaceRequest, res: Response) => {
  try {
    await ensureChatSchema();
    const targetUserId = toPositiveInt(req.params.userId);
    if (!targetUserId) {
      return res.status(400).json({ success: false, message: 'Invalid user ID.' });
    }

    const [userRows] = await pool.execute<RowDataPacket[]>(
      "SELECT id FROM users WHERE id = ? AND role IN ('farmer', 'seller') AND status = 'active' LIMIT 1",
      [targetUserId]
    );
    if (!userRows.length) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const [presenceRows] = await pool.execute<RowDataPacket[]>(
      'SELECT is_online, last_seen_at FROM chat_user_presence WHERE user_id = ? LIMIT 1',
      [targetUserId]
    );
    const row = presenceRows[0];
    const online = isUserOnline(targetUserId) || Boolean(row?.is_online);

    return res.status(200).json({
      success: true,
      userId: targetUserId,
      isOnline: online,
      lastSeenAt: online
        ? null
        : row?.last_seen_at
          ? new Date(row.last_seen_at).toISOString()
          : null,
    });
  } catch (error) {
    console.error('Get user presence error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch user status.',
    });
  }
};
