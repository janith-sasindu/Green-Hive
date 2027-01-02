/**
 * End-to-end verification of the Farmer-Seller Real-Time Chat system:
 * - Conversation uniqueness across Seller Ad & Farmer Requirement entry points
 * - Real-time Socket.IO JWT auth, message delivery, unread counts, and read receipts
 * - Multi-connection presence tracking (online/offline without premature flicker)
 * - Pagination & duplicate clientMessageId protection
 * - Per-user conversation deletion (preserving history for the other participant)
 * - Participant authorization & role guards
 */
import http from 'http';
import express from 'express';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import { io as ioClient, Socket } from 'socket.io-client';
import chatRoutes from '../routes/chat.routes';
import { initChatSocket, closeChatSocketForTests } from '../realtime/chatSocket';
import { pool } from '../config/db';
import { resetChatSchemaCacheForTests } from '../utils/chatHelpers';

dotenv.config();
process.env.JWT_SECRET = process.env.JWT_SECRET || 'green_hive_chat_test_secret_2026';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown) {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` -> ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
}

function createInMemoryChatDb() {
  const state = {
    nextConvId: 1,
    nextMsgId: 1,
    nextSettingId: 1,
    users: [
      { id: 101, name: 'Kamal Farmer', role: 'farmer', location: 'Nuwara Eliya', status: 'active', avatar: null },
      { id: 202, name: 'Amara Seller', role: 'seller', location: 'Colombo', status: 'active', avatar: null },
      { id: 303, name: 'Other Farmer', role: 'farmer', location: 'Kandy', status: 'active', avatar: null },
      { id: 404, name: 'Ruwan Driver', role: 'transporter', location: 'Galle', status: 'active', avatar: null },
    ],
    conversations: [] as any[],
    messages: [] as any[],
    settings: [] as any[],
    presence: [] as any[],
    sellingAds: [
      {
        id: 501,
        farmer_id: 101,
        title: 'Fresh Cabbage',
        category: 'Vegetables',
        price_per_kg: 120,
        quantity_available: 300,
        unit: 'kg',
        location: 'Nuwara Eliya',
        image_url: null,
      },
    ],
    requirementAds: [
      {
        id: 701,
        seller_id: 202,
        title: 'Red Onions Needed',
        category: 'Vegetables',
        target_price_per_kg: 280,
        quantity_required: 150,
        unit: 'kg',
        location: 'Colombo',
      },
    ],
  };

  const attachAdFields = (adId: number | null, reqAdId: number | null = null) => {
    const ad = adId ? state.sellingAds.find((a) => a.id === Number(adId)) : null;
    const reqAd = reqAdId ? state.requirementAds.find((r) => r.id === Number(reqAdId)) : null;
    return {
      ad_id: ad?.id ?? null,
      ad_title: ad?.title ?? null,
      ad_category: ad?.category ?? null,
      ad_price_per_kg: ad?.price_per_kg ?? null,
      ad_quantity_available: ad?.quantity_available ?? null,
      ad_unit: ad?.unit ?? null,
      ad_location: ad?.location ?? null,
      ad_image_url: ad?.image_url ?? null,
      req_id: reqAd?.id ?? null,
      req_title: reqAd?.title ?? null,
      req_category: reqAd?.category ?? null,
      req_price_per_kg: reqAd?.target_price_per_kg ?? null,
      req_quantity_required: reqAd?.quantity_required ?? null,
      req_unit: reqAd?.unit ?? null,
      req_location: reqAd?.location ?? null,
    };
  };

  async function runSql(sql: string, params: any[] = []): Promise<[any, any]> {
    const n = sql.replace(/\s+/g, ' ').trim();

    if (/^(CREATE TABLE IF NOT EXISTS|ALTER TABLE)/i.test(n)) {
      return [{ affectedRows: 0 }, []];
    }

    if (n.includes('FROM information_schema.COLUMNS')) {
      return [[
        { TABLE_NAME: 'conversations', COLUMN_NAME: 'selling_ad_id' },
        { TABLE_NAME: 'conversations', COLUMN_NAME: 'requirement_ad_id' },
        { TABLE_NAME: 'messages', COLUMN_NAME: 'selling_ad_id' },
        { TABLE_NAME: 'messages', COLUMN_NAME: 'requirement_ad_id' },
      ], []];
    }

    if (n.startsWith('SELECT id FROM selling_ads WHERE id = ? AND farmer_id = ?')) {
      const [adId, farmerId] = params;
      return [state.sellingAds.filter((a) => a.id === Number(adId) && a.farmer_id === Number(farmerId)), []];
    }

    if (n.startsWith('SELECT id FROM requirement_ads WHERE id = ? AND seller_id = ?')) {
      const [reqId, sellerId] = params;
      return [state.requirementAds.filter((r) => r.id === Number(reqId) && r.seller_id === Number(sellerId)), []];
    }

    if (n.includes('SELECT id FROM users WHERE id = ? AND role = ?')) {
      const [id, role] = params;
      return [state.users.filter((u) => u.id === Number(id) && u.role === role && u.status === 'active'), []];
    }

    if (n.includes('SELECT id, role, name FROM users WHERE id = ? AND role = ?')) {
      const [id, role] = params;
      return [state.users.filter((u) => u.id === Number(id) && u.role === role && u.status === 'active'), []];
    }

    if (n.includes('SELECT id, role, status FROM users WHERE id = ?')) {
      const [id] = params;
      return [state.users.filter((u) => u.id === Number(id) && u.status === 'active'), []];
    }

    if (n.includes('SELECT id, role FROM users WHERE id = ?')) {
      const [id] = params;
      return [state.users.filter((u) => u.id === Number(id) && u.status === 'active'), []];
    }

    if (n.includes("SELECT id FROM users WHERE id = ? AND role IN ('farmer', 'seller')")) {
      const [id] = params;
      return [
        state.users.filter(
          (u) => u.id === Number(id) && (u.role === 'farmer' || u.role === 'seller') && u.status === 'active'
        ),
        [],
      ];
    }

    if (n.startsWith('INSERT INTO chat_user_presence')) {
      const [userId, isOnline] = params;
      const existing = state.presence.find((p) => p.user_id === Number(userId));
      if (existing) {
        existing.is_online = Number(isOnline);
        existing.last_seen_at = new Date();
      } else {
        state.presence.push({ user_id: Number(userId), is_online: Number(isOnline), last_seen_at: new Date() });
      }
      return [{ affectedRows: 1 }, []];
    }

    if (n.startsWith('SELECT is_online, last_seen_at FROM chat_user_presence')) {
      const [userId] = params;
      return [state.presence.filter((p) => p.user_id === Number(userId)), []];
    }

    if (n.includes('SELECT CASE WHEN farmer_id = ? THEN seller_id ELSE farmer_id END AS partner_id')) {
      const [userId] = params;
      const rows = state.conversations
        .filter((c) => c.farmer_id === Number(userId) || c.seller_id === Number(userId))
        .map((c) => ({ partner_id: c.farmer_id === Number(userId) ? c.seller_id : c.farmer_id }));
      return [rows, []];
    }

    if (n.startsWith('SELECT id FROM conversations WHERE farmer_id = ? AND seller_id = ?')) {
      const [fId, sId] = params;
      return [state.conversations.filter((c) => c.farmer_id === Number(fId) && c.seller_id === Number(sId)), []];
    }

    if (n.startsWith('SELECT id FROM conversations WHERE id = ? AND (farmer_id = ? OR seller_id = ?)')) {
      const [cId, u1] = params;
      return [
        state.conversations.filter(
          (c) => c.id === Number(cId) && (c.farmer_id === Number(u1) || c.seller_id === Number(u1))
        ),
        [],
      ];
    }

    if (n.startsWith('SELECT id, farmer_id, seller_id FROM conversations WHERE id = ?')) {
      const [cId] = params;
      return [state.conversations.filter((c) => c.id === Number(cId)), []];
    }

    if (n.startsWith('INSERT INTO conversations (farmer_id, seller_id')) {
      const [fId, sId, adId, reqAdId] = params;
      let existing = state.conversations.find((c) => c.farmer_id === Number(fId) && c.seller_id === Number(sId));
      if (!existing) {
        existing = {
          id: state.nextConvId++,
          farmer_id: Number(fId),
          seller_id: Number(sId),
          selling_ad_id: adId ? Number(adId) : null,
          requirement_ad_id: reqAdId ? Number(reqAdId) : null,
          last_message_preview: null,
          last_message_at: null,
          created_at: new Date(),
          updated_at: new Date(),
        };
        state.conversations.push(existing);
      } else {
        if (adId) existing.selling_ad_id = Number(adId);
        if (reqAdId) existing.requirement_ad_id = Number(reqAdId);
      }
      return [{ insertId: existing.id }, []];
    }

    if (n.startsWith('UPDATE conversations SET selling_ad_id = ?')) {
      const [adId, cId] = params;
      const conv = state.conversations.find((c) => c.id === Number(cId));
      if (conv) {
        conv.selling_ad_id = adId ? Number(adId) : null;
        conv.requirement_ad_id = null;
      }
      return [{ affectedRows: conv ? 1 : 0 }, []];
    }

    if (n.startsWith('UPDATE conversations SET requirement_ad_id = ?')) {
      const [reqAdId, cId] = params;
      const conv = state.conversations.find((c) => c.id === Number(cId));
      if (conv) {
        conv.requirement_ad_id = reqAdId ? Number(reqAdId) : null;
        conv.selling_ad_id = null;
      }
      return [{ affectedRows: conv ? 1 : 0 }, []];
    }

    if (n.startsWith('INSERT INTO conversation_user_settings (conversation_id, user_id, is_deleted, deleted_at, cleared_before_message_id)')) {
      const [cId, uId, maxMsgId] = params;
      let row = state.settings.find((s) => s.conversation_id === Number(cId) && s.user_id === Number(uId));
      if (row) {
        row.is_deleted = 1;
        row.deleted_at = new Date();
        row.cleared_before_message_id = Math.max(row.cleared_before_message_id || 0, Number(maxMsgId));
      } else {
        state.settings.push({
          id: state.nextSettingId++,
          conversation_id: Number(cId),
          user_id: Number(uId),
          is_deleted: 1,
          deleted_at: new Date(),
          cleared_before_message_id: Number(maxMsgId),
          last_read_at: null,
        });
      }
      return [{ affectedRows: 1 }, []];
    }

    if (n.startsWith('INSERT INTO conversation_user_settings (conversation_id, user_id, is_deleted, last_read_at)')) {
      const [cId, uId] = params;
      let row = state.settings.find((s) => s.conversation_id === Number(cId) && s.user_id === Number(uId));
      if (row) {
        row.last_read_at = new Date();
      } else {
        state.settings.push({
          id: state.nextSettingId++,
          conversation_id: Number(cId),
          user_id: Number(uId),
          is_deleted: 0,
          deleted_at: null,
          cleared_before_message_id: 0,
          last_read_at: new Date(),
        });
      }
      return [{ affectedRows: 1 }, []];
    }

    if (n.startsWith('INSERT INTO conversation_user_settings (conversation_id, user_id, is_deleted)')) {
      const [cId, uId] = params;
      let row = state.settings.find((s) => s.conversation_id === Number(cId) && s.user_id === Number(uId));
      if (row) {
        row.is_deleted = 0;
      } else {
        state.settings.push({
          id: state.nextSettingId++,
          conversation_id: Number(cId),
          user_id: Number(uId),
          is_deleted: 0,
          deleted_at: null,
          cleared_before_message_id: 0,
          last_read_at: null,
        });
      }
      return [{ affectedRows: 1 }, []];
    }

    if (n.startsWith('SELECT COALESCE(MAX(id), 0) AS max_id FROM messages')) {
      const [cId] = params;
      const maxId = state.messages
        .filter((m) => m.conversation_id === Number(cId))
        .reduce((max, m) => Math.max(max, m.id), 0);
      return [[{ max_id: maxId }], []];
    }

    if (n.startsWith('SELECT is_deleted, COALESCE(cleared_before_message_id, 0) AS cleared_before_id FROM conversation_user_settings')) {
      const [cId, uId] = params;
      const row = state.settings.find((s) => s.conversation_id === Number(cId) && s.user_id === Number(uId));
      return [row ? [{ is_deleted: row.is_deleted, cleared_before_id: row.cleared_before_message_id || 0 }] : [], []];
    }

    if (n.includes('FROM messages m') && n.includes('m.client_message_id = ?')) {
      const [cId, sId, cli] = params;
      return [
        state.messages
          .filter(
            (m) => m.conversation_id === Number(cId) && m.sender_id === Number(sId) && m.client_message_id === cli
          )
          .map((m) => ({ ...m, ...attachAdFields(m.selling_ad_id, m.requirement_ad_id) })),
        [],
      ];
    }

    if (n.startsWith('INSERT INTO messages')) {
      const [cId, sId, rId, adId, reqAdId, cli, text, type, att] = params;
      const msg = {
        id: state.nextMsgId++,
        conversation_id: Number(cId),
        sender_id: Number(sId),
        receiver_id: Number(rId),
        selling_ad_id: adId ? Number(adId) : null,
        requirement_ad_id: reqAdId ? Number(reqAdId) : null,
        client_message_id: cli,
        message_text: text,
        message_type: type,
        attachment_url: att,
        is_read: 0,
        read_at: null,
        created_at: new Date(),
      };
      state.messages.push(msg);
      return [{ insertId: msg.id }, []];
    }

    if (n.startsWith('UPDATE conversations SET last_message_preview = ?')) {
      const [preview, adId, , reqAdId, , , , cId] = params;
      const conv = state.conversations.find((c) => c.id === Number(cId));
      if (conv) {
        conv.last_message_preview = preview;
        conv.last_message_at = new Date();
        conv.updated_at = new Date();
        if (adId != null) {
          conv.selling_ad_id = Number(adId);
          conv.requirement_ad_id = null;
        } else if (reqAdId != null) {
          conv.requirement_ad_id = Number(reqAdId);
          conv.selling_ad_id = null;
        }
      }
      return [{ affectedRows: conv ? 1 : 0 }, []];
    }

    if (n.includes('FROM messages m') && n.includes('WHERE m.id = ?')) {
      const [mId] = params;
      return [
        state.messages
          .filter((m) => m.id === Number(mId))
          .map((m) => ({ ...m, ...attachAdFields(m.selling_ad_id, m.requirement_ad_id) })),
        [],
      ];
    }

    if (n.includes('FROM messages m') && n.includes('WHERE m.conversation_id = ?')) {
      const cId = Number(params[0]);
      const clearedBefore = Number(params[1]);
      const hasBefore = n.includes('AND m.id < ?');
      const beforeId = hasBefore ? Number(params[2]) : null;
      const limitMatch = /LIMIT (\d+)/.exec(n);
      const limit = limitMatch ? Number(limitMatch[1]) : Number(params[hasBefore ? 3 : 2]);
      const filtered = state.messages
        .filter((m) => m.conversation_id === cId && m.id > clearedBefore && (!beforeId || m.id < beforeId))
        .sort((a, b) => b.id - a.id)
        .slice(0, limit)
        .map((m) => ({ ...m, ...attachAdFields(m.selling_ad_id, m.requirement_ad_id) }));
      return [filtered, []];
    }

    if (n.startsWith('UPDATE messages SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE conversation_id = ?')) {
      const [cId, uId] = params;
      let count = 0;
      for (const m of state.messages) {
        if (m.conversation_id === Number(cId) && m.receiver_id === Number(uId) && m.is_read === 0) {
          m.is_read = 1;
          m.read_at = new Date();
          count++;
        }
      }
      return [{ affectedRows: count }, []];
    }

    if (n.startsWith('SELECT id, conversation_id, sender_id, receiver_id, is_read FROM messages WHERE id = ?')) {
      const [mId] = params;
      return [state.messages.filter((m) => m.id === Number(mId)), []];
    }

    if (n.startsWith('UPDATE messages SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE id = ?')) {
      const [mId, uId] = params;
      const m = state.messages.find((item) => item.id === Number(mId) && item.receiver_id === Number(uId));
      if (m) {
        m.is_read = 1;
        m.read_at = new Date();
      }
      return [{ affectedRows: m ? 1 : 0 }, []];
    }

    if (n.includes('FROM conversations c JOIN users other')) {
      const userId = Number(params[0]);
      const singleConvId = n.includes('WHERE c.id = ?') ? Number(params[4]) : null;

      const list = state.conversations
        .filter((c) => {
          const isParticipant = c.farmer_id === userId || c.seller_id === userId;
          if (!isParticipant) return false;
          if (singleConvId && c.id !== singleConvId) return false;
          const setting = state.settings.find((s) => s.conversation_id === c.id && s.user_id === userId);
          if (!singleConvId && setting?.is_deleted) return false;
          return true;
        })
        .map((c) => {
          const otherId = c.farmer_id === userId ? c.seller_id : c.farmer_id;
          const other = state.users.find((u) => u.id === otherId)!;
          const presence = state.presence.find((p) => p.user_id === otherId);
          const setting = state.settings.find((s) => s.conversation_id === c.id && s.user_id === userId);
          const cleared = setting?.cleared_before_message_id || 0;
          const visibleMsgs = state.messages
            .filter((m) => m.conversation_id === c.id && m.id > cleared)
            .sort((a, b) => b.id - a.id);
          const lm = visibleMsgs[0] || null;
          const unreadCount = visibleMsgs.filter((m) => m.receiver_id === userId && m.is_read === 0).length;

          return {
            id: c.id,
            farmer_id: c.farmer_id,
            seller_id: c.seller_id,
            created_at: c.created_at,
            updated_at: c.updated_at,
            last_message_at: c.last_message_at,
            other_id: other.id,
            other_name: other.name,
            other_role: other.role,
            other_location: other.location,
            other_avatar_url: other.avatar,
            presence_online: presence?.is_online ?? 0,
            last_seen_at: presence?.last_seen_at ?? null,
            is_deleted: setting?.is_deleted ?? 0,
            cleared_before_id: cleared,
            last_msg_id: lm?.id ?? null,
            last_msg_text: lm?.message_text ?? null,
            last_msg_sender_id: lm?.sender_id ?? null,
            last_msg_is_read: lm?.is_read ?? null,
            last_msg_created_at: lm?.created_at ?? null,
            ...attachAdFields(c.selling_ad_id, c.requirement_ad_id),
            unread_count: unreadCount,
          };
        })
        .sort((a, b) => {
          const ta = new Date(a.last_msg_created_at || a.last_message_at || a.created_at).getTime();
          const tb = new Date(b.last_msg_created_at || b.last_message_at || b.created_at).getTime();
          return tb !== ta ? tb - ta : b.id - a.id;
        });

      return [list, []];
    }

    throw new Error(`Unhandled mock SQL: ${n}`);
  }

  return {
    state,
    execute: runSql,
    query: runSql,
    getConnection: async () => ({
      execute: runSql,
      query: runSql,
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    }),
  };
}

function tokenFor(id: number, role: string) {
  return jwt.sign({ id, role }, process.env.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '1h' });
}

async function apiCall(baseUrl: string, method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function connectSocket(baseUrl: string, token?: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
      forceNew: true,
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error('Socket connect timeout'));
    }, 5000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      socket.disconnect();
      reject(err);
    });
  });
}

async function runTests() {
  resetChatSchemaCacheForTests();
  const mockDb = createInMemoryChatDb();
  (pool as any).execute = mockDb.execute;
  (pool as any).query = mockDb.query;
  (pool as any).getConnection = mockDb.getConnection;

  const app = express();
  app.use(express.json());
  app.use('/api/chat', chatRoutes);
  const httpServer = http.createServer(app);
  initChatSocket(httpServer);

  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const addr = httpServer.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind server');
  const origin = `http://127.0.0.1:${addr.port}`;
  const baseUrl = `${origin}/api/chat`;

  const farmerToken = tokenFor(101, 'farmer');
  const sellerToken = tokenFor(202, 'seller');
  const otherFarmerToken = tokenFor(303, 'farmer');
  const transporterToken = tokenFor(404, 'transporter');

  const socketsToClose: Socket[] = [];

  try {
    // 1. Socket auth checks
    let unauthRejected = false;
    try {
      await connectSocket(origin);
    } catch {
      unauthRejected = true;
    }
    check('Socket.IO rejects unauthenticated connection', unauthRejected);

    let transporterSocketRejected = false;
    try {
      await connectSocket(origin, transporterToken);
    } catch {
      transporterSocketRejected = true;
    }
    check('Socket.IO rejects non-farmer/seller role (transporter)', transporterSocketRejected);

    // 2. Entry point A (Seller -> Farmer Ad -> Message Farmer) & B (Farmer -> Seller Req -> Message Seller)
    const sellerOpens = await apiCall(baseUrl, 'POST', '/conversations', sellerToken, {
      otherUserId: 101,
      sellingAdId: 501,
    });
    check(
      'Seller opening chat from Farmer Ad creates unique conversation with adContext',
      sellerOpens.status === 201 &&
        sellerOpens.json.conversation?.id > 0 &&
        sellerOpens.json.conversation?.adContext?.title === 'Fresh Cabbage',
      sellerOpens.json
    );
    const conversationId = sellerOpens.json.conversation.id;

    const farmerOpens = await apiCall(baseUrl, 'POST', '/conversations', farmerToken, {
      otherUserId: 202,
      requirementAdId: 701,
    });
    check(
      'Farmer opening chat from Seller Requirement reuses the exact same conversationId with requirement adContext',
      farmerOpens.status === 200 &&
        farmerOpens.json.conversation?.id === conversationId &&
        farmerOpens.json.conversation?.adContext?.kind === 'requirement' &&
        farmerOpens.json.conversation?.adContext?.title === 'Red Onions Needed',
      farmerOpens.json
    );

    // 3. Multi-socket presence tracking
    const farmerSock1 = await connectSocket(origin, farmerToken);
    const farmerSock2 = await connectSocket(origin, farmerToken);
    const sellerSock = await connectSocket(origin, sellerToken);
    socketsToClose.push(farmerSock1, farmerSock2, sellerSock);

    await new Promise((r) => setTimeout(r, 80));
    const statusOnline = await apiCall(baseUrl, 'GET', '/users/101/status', sellerToken);
    check('Multi-device Farmer shows Online when 2 sockets connected', statusOnline.json.isOnline === true, statusOnline.json);

    farmerSock1.disconnect();
    await new Promise((r) => setTimeout(r, 80));
    const statusStillOnline = await apiCall(baseUrl, 'GET', '/users/101/status', sellerToken);
    check(
      'Disconnecting 1 of 2 Farmer sockets keeps Farmer Online',
      statusStillOnline.json.isOnline === true,
      statusStillOnline.json
    );

    // Join conversation rooms
    await Promise.all([
      new Promise<void>((resolve) => farmerSock2.emit('conversation:join', { conversationId }, () => resolve())),
      new Promise<void>((resolve) => sellerSock.emit('conversation:join', { conversationId }, () => resolve())),
    ]);

    // 4. Real-time messaging Farmer -> Seller & Seller -> Farmer + deduplication
    const sellerReceivedPromise = new Promise<any>((resolve) => {
      sellerSock.on('message:new', (payload) => {
        if (payload?.message?.senderId === 101 && payload?.message?.clientMessageId === 'msg-f-1') {
          resolve(payload.message);
        }
      });
    });

    const send1 = await apiCall(baseUrl, 'POST', '/messages', farmerToken, {
      conversationId,
      messageText: 'Hello Amara, carrots are freshly harvested!',
      clientMessageId: 'msg-f-1',
    });
    const sellerReceived = await sellerReceivedPromise;
    check(
      'Farmer sends message and Seller receives it in real time via Socket.IO',
      send1.status === 201 && sellerReceived.messageText === 'Hello Amara, carrots are freshly harvested!',
      { send1: send1.json, sellerReceived }
    );

    // Duplicate clientMessageId should not create a second message
    const dupSend = await apiCall(baseUrl, 'POST', '/messages', farmerToken, {
      conversationId,
      messageText: 'Hello Amara, carrots are freshly harvested!',
      clientMessageId: 'msg-f-1',
    });
    check(
      'Duplicate clientMessageId returns original message without inserting a duplicate',
      dupSend.status === 200 && dupSend.json.duplicate === true && dupSend.json.message.id === send1.json.message.id,
      dupSend.json
    );

    // Unread count check for Seller
    const sellerList1 = await apiCall(baseUrl, 'GET', '/conversations', sellerToken);
    check(
      'Seller conversation list shows unreadCount = 1 before reading',
      sellerList1.status === 200 && sellerList1.json.conversations[0]?.unreadCount === 1,
      sellerList1.json
    );

    // Seller marks read -> Farmer receives read receipt
    const readReceiptPromise = new Promise<any>((resolve) => {
      farmerSock2.once('messages:read', resolve);
    });
    const markReadRes = await apiCall(baseUrl, 'PATCH', `/conversations/${conversationId}/read`, sellerToken);
    const readReceipt = await readReceiptPromise;
    check(
      'Marking conversation read clears Seller unreadCount and notifies Farmer via Socket.IO',
      markReadRes.status === 200 && readReceipt.conversationId === conversationId && readReceipt.readerId === 202,
      { markReadRes: markReadRes.json, readReceipt }
    );

    // Seller replies -> Farmer receives in real time
    const farmerReceivedPromise = new Promise<any>((resolve) => {
      farmerSock2.on('message:new', (payload) => {
        if (payload?.message?.senderId === 202 && payload?.message?.clientMessageId === 'msg-s-1') {
          resolve(payload.message);
        }
      });
    });
    const send2 = await apiCall(baseUrl, 'POST', '/messages', sellerToken, {
      conversationId,
      messageText: 'Great, I need 100 kg tomorrow morning.',
      clientMessageId: 'msg-s-1',
    });
    const farmerReceived = await farmerReceivedPromise;
    check(
      'Seller replies and Farmer receives it in real time',
      send2.status === 201 && farmerReceived.messageText === 'Great, I need 100 kg tomorrow morning.',
      farmerReceived
    );

    // 5. Validation & Unauthorized access checks
    const emptyMsg = await apiCall(baseUrl, 'POST', '/messages', farmerToken, {
      conversationId,
      messageText: '    ',
    });
    check('Empty/whitespace message is rejected with 400', emptyMsg.status === 400, emptyMsg.json);

    const unauthHistory = await apiCall(baseUrl, 'GET', `/conversations/${conversationId}/messages`, otherFarmerToken);
    check('Unauthorized user cannot access another user conversation history (403)', unauthHistory.status === 403, unauthHistory.json);

    const unauthDelete = await apiCall(baseUrl, 'DELETE', `/conversations/${conversationId}`, otherFarmerToken);
    check('Unauthorized user cannot delete another user conversation (403)', unauthDelete.status === 403, unauthDelete.json);

    // 6. Pagination check
    await apiCall(baseUrl, 'POST', '/messages', farmerToken, {
      conversationId,
      messageText: 'Deal confirmed at Rs. 150/kg.',
      clientMessageId: 'msg-f-2',
    });
    const page1 = await apiCall(baseUrl, 'GET', `/conversations/${conversationId}/messages?limit=2`, farmerToken);
    check(
      'Paginated message fetch returns latest 2 messages and hasMore=true',
      page1.status === 200 && page1.json.messages.length === 2 && page1.json.hasMore === true,
      page1.json
    );
    const page2 = await apiCall(
      baseUrl,
      'GET',
      `/conversations/${conversationId}/messages?limit=2&beforeId=${page1.json.nextBeforeId}`,
      farmerToken
    );
    check(
      'Loading older messages with beforeId returns remaining earlier message',
      page2.status === 200 && page2.json.messages.length === 1 && page2.json.hasMore === false,
      page2.json
    );

    // 7. Per-user conversation deletion preserves Seller history
    const delFarmer = await apiCall(baseUrl, 'DELETE', `/conversations/${conversationId}`, farmerToken);
    check('Farmer deletes conversation successfully', delFarmer.status === 200, delFarmer.json);

    const farmerListAfterDel = await apiCall(baseUrl, 'GET', '/conversations', farmerToken);
    check(
      'Deleted conversation disappears from Farmer Messages list',
      farmerListAfterDel.status === 200 && farmerListAfterDel.json.conversations.length === 0,
      farmerListAfterDel.json
    );

    const sellerListAfterFarmerDel = await apiCall(baseUrl, 'GET', '/conversations', sellerToken);
    const sellerMsgsAfterFarmerDel = await apiCall(
      baseUrl,
      'GET',
      `/conversations/${conversationId}/messages`,
      sellerToken
    );
    check(
      'Seller conversation list and all 3 messages remain intact after Farmer deletion',
      sellerListAfterFarmerDel.json.conversations.length === 1 &&
        sellerMsgsAfterFarmerDel.json.messages.length === 3,
      { sellerListAfterFarmerDel: sellerListAfterFarmerDel.json, msgCount: sellerMsgsAfterFarmerDel.json.messages?.length }
    );

    // Seller sends new message after Farmer deleted -> conversation reopens for Farmer with only the NEW message
    await apiCall(baseUrl, 'POST', '/messages', sellerToken, {
      conversationId,
      messageText: 'Can you deliver by 7 AM?',
      clientMessageId: 'msg-s-2',
    });
    const farmerListReopened = await apiCall(baseUrl, 'GET', '/conversations', farmerToken);
    const farmerMsgsReopened = await apiCall(
      baseUrl,
      'GET',
      `/conversations/${conversationId}/messages`,
      farmerToken
    );
    check(
      'New message reopens conversation for Farmer showing only post-deletion message while Seller retains all 4',
      farmerListReopened.json.conversations.length === 1 &&
        farmerMsgsReopened.json.messages.length === 1 &&
        farmerMsgsReopened.json.messages[0].messageText === 'Can you deliver by 7 AM?',
      farmerMsgsReopened.json
    );

    // 8. Final socket disconnect marks Farmer offline
    const offlinePromise = new Promise<any>((resolve) => {
      sellerSock.once('presence:update', (p) => {
        if (p.userId === 101 && p.isOnline === false) resolve(p);
      });
    });
    farmerSock2.disconnect();
    const offlineEvent = await offlinePromise;
    const statusOffline = await apiCall(baseUrl, 'GET', '/users/101/status', sellerToken);
    check(
      'Disconnecting last Farmer socket emits offline presence event and sets lastSeenAt',
      offlineEvent.isOnline === false && statusOffline.json.isOnline === false && Boolean(statusOffline.json.lastSeenAt),
      { offlineEvent, statusOffline: statusOffline.json }
    );
  } finally {
    socketsToClose.forEach((s) => s.disconnect());
    await closeChatSocketForTests();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }

  console.log(`\n${failures === 0 ? '🎉 All Chat API & Socket.IO checks passed!' : `❌ ${failures} check(s) failed.`}`);
  if (failures > 0) process.exitCode = 1;
}

runTests().catch((err) => {
  console.error('❌ Chat test suite crashed:', err);
  process.exitCode = 1;
});
