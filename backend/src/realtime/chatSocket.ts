import type { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import { Server, Socket } from 'socket.io';
import { pool } from '../config/db';
import { ensureChatSchema } from '../utils/chatHelpers';

export interface SocketUser {
  id: number;
  role: 'farmer' | 'seller';
  name: string;
}

const CHAT_ROLES = new Set(['farmer', 'seller']);

// Tracks active socket IDs per userId so multiple devices never flicker offline prematurely.
const userSockets = new Map<number, Set<string>>();
let ioInstance: Server | null = null;

export function isUserOnline(userId: number): boolean {
  const sockets = userSockets.get(userId);
  return Boolean(sockets && sockets.size > 0);
}

export function getOnlineConnectionCount(userId: number): number {
  return userSockets.get(userId)?.size ?? 0;
}

export function emitToUser(userId: number, event: string, payload: unknown): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit(event, payload);
}

export function emitToConversation(conversationId: number, event: string, payload: unknown): void {
  if (!ioInstance) return;
  ioInstance.to(`conv:${conversationId}`).emit(event, payload);
}

async function getPartnerIds(userId: number): Promise<number[]> {
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT CASE WHEN farmer_id = ? THEN seller_id ELSE farmer_id END AS partner_id
       FROM conversations
       WHERE farmer_id = ? OR seller_id = ?`,
      [userId, userId, userId]
    );
    return rows.map((row) => Number(row.partner_id)).filter((id) => Number.isFinite(id) && id > 0);
  } catch {
    return [];
  }
}

async function persistPresence(userId: number, isOnline: boolean): Promise<string | null> {
  const nowIso = new Date().toISOString();
  try {
    await ensureChatSchema();
    await pool.execute(
      `INSERT INTO chat_user_presence (user_id, is_online, last_seen_at)
       VALUES (?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         is_online = VALUES(is_online),
         last_seen_at = NOW()`,
      [userId, isOnline ? 1 : 0]
    );
  } catch (error) {
    console.error('Chat presence update error:', (error as Error).message);
  }
  return isOnline ? null : nowIso;
}

async function broadcastPresence(userId: number, isOnline: boolean, lastSeenAt: string | null) {
  if (!ioInstance) return;
  const partnerIds = await getPartnerIds(userId);
  const payload = { userId, isOnline, lastSeenAt };
  for (const partnerId of partnerIds) {
    ioInstance.to(`user:${partnerId}`).emit('presence:update', payload);
  }
}

export function initChatSocket(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    },
    transports: ['websocket', 'polling'],
  });

  ioInstance = io;

  io.use(async (socket: Socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const bearerToken =
        typeof authHeader === 'string' ? /^Bearer (\S+)$/i.exec(authHeader)?.[1] : undefined;
      const rawToken =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : bearerToken;
      const secret = process.env.JWT_SECRET;

      if (!secret || !rawToken) {
        return next(new Error('Unauthorized: missing token'));
      }

      const payload = jwt.verify(rawToken, secret, { algorithms: ['HS256'] });
      if (
        typeof payload === 'string' ||
        !Number.isSafeInteger(payload.id) ||
        typeof payload.role !== 'string' ||
        !CHAT_ROLES.has(payload.role)
      ) {
        return next(new Error('Forbidden: invalid chat role'));
      }

      const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT id, role, name FROM users WHERE id = ? AND role = ? AND status = 'active' LIMIT 1",
        [payload.id, payload.role]
      );
      const user = rows[0];
      if (!user) {
        return next(new Error('Forbidden: account unavailable'));
      }

      socket.data.user = {
        id: Number(user.id),
        role: user.role as 'farmer' | 'seller',
        name: String(user.name || 'User'),
      } satisfies SocketUser;

      next();
    } catch {
      next(new Error('Unauthorized: invalid token'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    const user = socket.data.user as SocketUser | undefined;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    socket.join(`user:${user.id}`);

    let sockets = userSockets.get(user.id);
    if (!sockets) {
      sockets = new Set<string>();
      userSockets.set(user.id, sockets);
    }
    const wasOffline = sockets.size === 0;
    sockets.add(socket.id);

    if (wasOffline) {
      await persistPresence(user.id, true);
      await broadcastPresence(user.id, true, null);
    }

    socket.on(
      'conversation:join',
      async (
        payload: { conversationId?: number },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const conversationId = Number(payload?.conversationId);
        if (!Number.isInteger(conversationId) || conversationId <= 0) {
          ack?.({ ok: false, error: 'Invalid conversationId' });
          return;
        }
        try {
          const [rows] = await pool.execute<RowDataPacket[]>(
            'SELECT id FROM conversations WHERE id = ? AND (farmer_id = ? OR seller_id = ?) LIMIT 1',
            [conversationId, user.id, user.id]
          );
          if (!rows.length) {
            ack?.({ ok: false, error: 'Forbidden' });
            return;
          }
          socket.join(`conv:${conversationId}`);
          ack?.({ ok: true });
        } catch {
          ack?.({ ok: false, error: 'Unable to join conversation' });
        }
      }
    );

    socket.on('conversation:leave', (payload: { conversationId?: number }) => {
      const conversationId = Number(payload?.conversationId);
      if (Number.isInteger(conversationId) && conversationId > 0) {
        socket.leave(`conv:${conversationId}`);
      }
    });

    socket.on('disconnect', async () => {
      const active = userSockets.get(user.id);
      if (!active) return;
      active.delete(socket.id);
      if (active.size === 0) {
        userSockets.delete(user.id);
        const lastSeenAt = await persistPresence(user.id, false);
        await broadcastPresence(user.id, false, lastSeenAt);
      }
    });
  });

  return io;
}

export function closeChatSocketForTests(): Promise<void> {
  userSockets.clear();
  if (!ioInstance) return Promise.resolve();
  const instance = ioInstance;
  ioInstance = null;
  return new Promise((resolve) => {
    instance.close(() => resolve());
  });
}
