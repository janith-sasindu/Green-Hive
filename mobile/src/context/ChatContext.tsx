import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { io, Socket } from 'socket.io-client';
import {
  apiErrorMessage,
  getActiveUser,
  getAuthToken,
  getSocketBaseUrl,
  subscribeSession,
} from '../api/client';
import { chatApi } from '../api/chatApi';
import type {
  ChatConversation,
  ChatMessage,
  PresenceUpdateEvent,
  ReadReceiptEvent,
} from '../types/chat';

type MessageListener = (message: ChatMessage) => void;
type ReadListener = (event: ReadReceiptEvent) => void;

interface ChatContextValue {
  conversations: ChatConversation[];
  totalUnreadCount: number;
  loadingConversations: boolean;
  conversationsError: string | null;
  isSocketConnected: boolean;
  activeConversationId: number | null;
  setActiveConversationId: (conversationId: number | null) => void;
  refreshConversations: () => Promise<void>;
  openConversationWithUser: (
    otherUserId: number,
    adContextIds?: { sellingAdId?: number; requirementAdId?: number }
  ) => Promise<ChatConversation>;
  deleteConversation: (conversationId: number) => Promise<void>;
  markConversationRead: (conversationId: number) => Promise<void>;
  joinConversationRoom: (conversationId: number) => void;
  leaveConversationRoom: (conversationId: number) => void;
  upsertConversation: (conversation: ChatConversation) => void;
  subscribeToMessages: (listener: MessageListener) => () => void;
  subscribeToReadReceipts: (listener: ReadListener) => () => void;
}

const ChatContext = createContext<ChatContextValue | null>(null);

const sortConversations = (items: ChatConversation[]): ChatConversation[] =>
  [...items].sort((a, b) => {
    const timeDiff = new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
    return timeDiff !== 0 ? timeDiff : b.id - a.id;
  });

const isChatRole = (role?: string): boolean => {
  const upper = (role || '').toUpperCase();
  return upper === 'FARMER' || upper === 'SELLER';
};

export const ChatProvider = ({ children }: { children: React.ReactNode }) => {
  const [sessionState, setSessionState] = useState(() => ({
    user: getActiveUser(),
    token: getAuthToken(),
  }));

  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const activeConversationIdRef = useRef<number | null>(null);
  const messageListenersRef = useRef(new Set<MessageListener>());
  const readListenersRef = useRef(new Set<ReadListener>());

  activeConversationIdRef.current = activeConversationId;

  useEffect(() => {
    return subscribeSession((user, token) => {
      setSessionState({ user, token });
    });
  }, []);

  const refreshConversations = useCallback(async () => {
    const currentUser = getActiveUser();
    const currentToken = getAuthToken();
    if (!currentUser || !currentToken || !isChatRole(currentUser.role)) {
      return;
    }
    setLoadingConversations(true);
    try {
      const res = await chatApi.listConversations();
      setConversations(sortConversations(res.conversations || []));
      setConversationsError(null);
    } catch (error) {
      setConversationsError(apiErrorMessage(error, 'Unable to load conversations.'));
    } finally {
      setLoadingConversations(false);
    }
  }, []);

  const upsertConversation = useCallback((conversation: ChatConversation) => {
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === conversation.id);
      const next = exists
        ? prev.map((c) => (c.id === conversation.id ? conversation : c))
        : [conversation, ...prev];
      return sortConversations(next);
    });
  }, []);

  const markConversationRead = useCallback(async (conversationId: number) => {
    setConversations((prev) =>
      prev.map((conv) => (conv.id === conversationId ? { ...conv, unreadCount: 0 } : conv))
    );
    try {
      await chatApi.markConversationRead(conversationId);
    } catch {
      // Ignored: next sync will reconcile read status.
    }
  }, []);

  useEffect(() => {
    const { user, token } = sessionState;

    if (socketRef.current) {
      socketRef.current.removeAllListeners();
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    setIsSocketConnected(false);

    if (!user || !token || !isChatRole(user.role)) {
      setConversations([]);
      setConversationsError(null);
      setActiveConversationId(null);
      return;
    }

    void refreshConversations();

    const socket = io(getSocketBaseUrl(), {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 6,
      reconnectionDelay: 3000,
      reconnectionDelayMax: 30000,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setIsSocketConnected(true);
      if (activeConversationIdRef.current) {
        socket.emit('conversation:join', { conversationId: activeConversationIdRef.current });
      }
      void refreshConversations();
    });

    socket.on('disconnect', () => {
      setIsSocketConnected(false);
    });

    socket.on('connect_error', (err) => {
      setIsSocketConnected(false);
      // Stop hammering the server if auth failed or the deployed backend doesn't support chat yet / rate-limits.
      const msg = (err?.message || '').toLowerCase();
      if (
        msg.includes('unauthorized') ||
        msg.includes('forbidden') ||
        msg.includes('404') ||
        msg.includes('429')
      ) {
        socket.disconnect();
      }
    });

    socket.on(
      'message:new',
      (payload: { message?: ChatMessage; conversation?: ChatConversation }) => {
        const incoming = payload?.message;
        if (!incoming) return;

        if (payload.conversation) {
          const isViewingThis = activeConversationIdRef.current === incoming.conversationId;
          const adjustedConversation: ChatConversation =
            isViewingThis && incoming.senderId !== user.id
              ? { ...payload.conversation, unreadCount: 0 }
              : payload.conversation;
          upsertConversation(adjustedConversation);
        } else {
          void refreshConversations();
        }

        if (activeConversationIdRef.current === incoming.conversationId && incoming.senderId !== user.id) {
          void markConversationRead(incoming.conversationId);
        }

        messageListenersRef.current.forEach((listener) => listener(incoming));
      }
    );

    socket.on('conversation:updated', (payload: { conversation?: ChatConversation }) => {
      if (!payload?.conversation) return;
      const isViewingThis = activeConversationIdRef.current === payload.conversation.id;
      const nextConv = isViewingThis
        ? { ...payload.conversation, unreadCount: 0 }
        : payload.conversation;
      upsertConversation(nextConv);
    });

    socket.on('conversation:deleted', (payload: { conversationId?: number }) => {
      if (!payload?.conversationId) return;
      setConversations((prev) => prev.filter((c) => c.id !== payload.conversationId));
    });

    socket.on('presence:update', (payload: PresenceUpdateEvent) => {
      if (!payload?.userId) return;
      setConversations((prev) =>
        prev.map((conv) =>
          conv.participant.id === payload.userId
            ? {
                ...conv,
                participant: {
                  ...conv.participant,
                  isOnline: payload.isOnline,
                  lastSeenAt: payload.lastSeenAt,
                },
              }
            : conv
        )
      );
    });

    socket.on('messages:read', (payload: ReadReceiptEvent) => {
      if (!payload?.conversationId) return;
      setConversations((prev) =>
        prev.map((conv) => {
          if (conv.id !== payload.conversationId) return conv;
          const updatedLast =
            conv.lastMessage && conv.lastMessage.senderId !== payload.readerId
              ? { ...conv.lastMessage, isRead: true }
              : conv.lastMessage;
          return {
            ...conv,
            lastMessage: updatedLast,
            unreadCount: payload.readerId === user.id ? 0 : conv.unreadCount,
          };
        })
      );
      readListenersRef.current.forEach((listener) => listener(payload));
    });

    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        if (!socket.connected) {
          socket.connect();
        }
        void refreshConversations();
      }
    });

    return () => {
      appStateSub.remove();
      socket.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
      setIsSocketConnected(false);
    };
  }, [sessionState, refreshConversations, upsertConversation, markConversationRead]);

  const openConversationWithUser = useCallback(
    async (
      otherUserId: number,
      adContextIds?: { sellingAdId?: number; requirementAdId?: number }
    ): Promise<ChatConversation> => {
      const res = await chatApi.openConversation(otherUserId, adContextIds);
      upsertConversation(res.conversation);
      return res.conversation;
    },
    [upsertConversation]
  );

  const deleteConversation = useCallback(async (conversationId: number) => {
    await chatApi.deleteConversation(conversationId);
    setConversations((prev) => prev.filter((c) => c.id !== conversationId));
  }, []);

  const joinConversationRoom = useCallback((conversationId: number) => {
    socketRef.current?.emit('conversation:join', { conversationId });
  }, []);

  const leaveConversationRoom = useCallback((conversationId: number) => {
    socketRef.current?.emit('conversation:leave', { conversationId });
  }, []);

  const subscribeToMessages = useCallback((listener: MessageListener) => {
    messageListenersRef.current.add(listener);
    return () => {
      messageListenersRef.current.delete(listener);
    };
  }, []);

  const subscribeToReadReceipts = useCallback((listener: ReadListener) => {
    readListenersRef.current.add(listener);
    return () => {
      readListenersRef.current.delete(listener);
    };
  }, []);

  const totalUnreadCount = useMemo(
    () => conversations.reduce((sum, conv) => sum + (conv.unreadCount || 0), 0),
    [conversations]
  );

  const value = useMemo<ChatContextValue>(
    () => ({
      conversations,
      totalUnreadCount,
      loadingConversations,
      conversationsError,
      isSocketConnected,
      activeConversationId,
      setActiveConversationId,
      refreshConversations,
      openConversationWithUser,
      deleteConversation,
      markConversationRead,
      joinConversationRoom,
      leaveConversationRoom,
      upsertConversation,
      subscribeToMessages,
      subscribeToReadReceipts,
    }),
    [
      conversations,
      totalUnreadCount,
      loadingConversations,
      conversationsError,
      isSocketConnected,
      activeConversationId,
      refreshConversations,
      openConversationWithUser,
      deleteConversation,
      markConversationRead,
      joinConversationRoom,
      leaveConversationRoom,
      upsertConversation,
      subscribeToMessages,
      subscribeToReadReceipts,
    ]
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
};

export const useChat = (): ChatContextValue => {
  const ctx = useContext(ChatContext);
  if (!ctx) {
    throw new Error('useChat must be used inside ChatProvider');
  }
  return ctx;
};
