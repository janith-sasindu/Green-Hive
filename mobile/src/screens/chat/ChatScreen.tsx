import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { apiErrorMessage, getActiveUser, resolveProductImage } from '../../api/client';
import { chatApi } from '../../api/chatApi';
import { ChatAvatar } from '../../components/chat/ChatAvatar';
import { useChat } from '../../context/ChatContext';
import type { ChatAdContext, ChatConversation, ChatMessage, ChatParticipantRole } from '../../types/chat';
import {
  formatDateSeparator,
  formatLastSeen,
  formatMessageTime,
  getDayKey,
} from '../../utils/chatFormat';

export interface ChatScreenParams {
  conversationId?: number;
  otherUserId?: number;
  participantName?: string;
  participantAvatarUrl?: string | null;
  participantRole?: ChatParticipantRole;
  initialIsOnline?: boolean;
  initialLastSeenAt?: string | null;
  contextLabel?: string;
  adId?: number;
  requirementAdId?: number;
  adPreview?: ChatAdContext | null;
}

type TimelineItem =
  | { kind: 'date'; key: string; label: string }
  | { kind: 'ad'; key: string; ad: ChatAdContext }
  | { kind: 'message'; key: string; message: ChatMessage };

const AdContextCard = ({ ad }: { ad: ChatAdContext }) => {
  const isReq = ad.kind === 'requirement';
  const imageUri = !isReq ? resolveProductImage(ad.imageUrl) : undefined;
  return (
    <View
      className={`my-2 w-full rounded-2xl border p-3 shadow-xs ${
        isReq
          ? 'border-blue-200 bg-blue-50/90'
          : 'border-emerald-200 bg-emerald-50/90'
      }`}
    >
      <View className="flex-row items-center">
        {imageUri ? (
          <Image source={{ uri: imageUri }} className="h-12 w-12 rounded-xl" resizeMode="cover" />
        ) : (
          <View
            className={`h-12 w-12 items-center justify-center rounded-xl ${
              isReq ? 'bg-blue-100' : 'bg-emerald-100'
            }`}
          >
            <Ionicons
              name={isReq ? 'clipboard-outline' : 'leaf-outline'}
              size={22}
              color={isReq ? '#1565c0' : '#166534'}
            />
          </View>
        )}
        <View className="ml-3 flex-1">
          <Text
            className={`text-[11px] font-bold uppercase tracking-wide ${
              isReq ? 'text-blue-700' : 'text-emerald-700'
            }`}
          >
            {isReq ? 'Requirement Ad Inquiry' : 'Product Ad Inquiry'}
          </Text>
          <Text className="text-sm font-bold text-gray-900" numberOfLines={1}>
            {ad.title}
          </Text>
          <Text className="mt-0.5 text-xs font-medium text-gray-600" numberOfLines={1}>
            Rs. {Number(ad.pricePerKg).toLocaleString()}/{ad.unit || 'kg'} ·{' '}
            {Number(ad.quantityAvailable).toLocaleString()} {ad.unit || 'kg'}
            {isReq ? ' needed' : ''}
            {ad.location ? ` · ${ad.location}` : ''}
          </Text>
        </View>
      </View>
    </View>
  );
};

export const ChatScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<Record<string, ChatScreenParams>, string>>();
  const params = route.params ?? {};

  const currentUser = getActiveUser();
  const myUserId = currentUser?.id ?? 0;
  const isSeller = (currentUser?.role || '').toUpperCase() === 'SELLER';
  const sentBubbleBg = isSeller ? '#1565c0' : '#166534';

  const {
    conversations,
    setActiveConversationId,
    openConversationWithUser,
    markConversationRead,
    joinConversationRoom,
    leaveConversationRoom,
    upsertConversation,
    subscribeToMessages,
    subscribeToReadReceipts,
  } = useChat();

  const [conversationId, setConversationId] = useState<number | undefined>(params.conversationId);
  const [conversationInfo, setConversationInfo] = useState<ChatConversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const listRef = useRef<FlatList<TimelineItem> | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const adAttachedForSessionRef = useRef(false);

  useEffect(() => {
    adAttachedForSessionRef.current = false;
  }, [params.adId, params.requirementAdId, params.conversationId, params.otherUserId]);

  // Resolve live participant presence from ChatContext conversation list when updated via Socket.IO
  const liveConvFromContext = useMemo(
    () => conversations.find((c) => c.id === conversationId) ?? null,
    [conversations, conversationId]
  );
  const participant = liveConvFromContext?.participant ?? conversationInfo?.participant ?? {
    id: params.otherUserId ?? 0,
    name: params.participantName || 'User',
    role: params.participantRole || (isSeller ? 'farmer' : 'seller'),
    avatarUrl: params.participantAvatarUrl ?? null,
    isOnline: Boolean(params.initialIsOnline),
    lastSeenAt: params.initialLastSeenAt ?? null,
  };

  const initializeChat = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const adIdsPayload = {
        ...(params.adId ? { sellingAdId: params.adId } : {}),
        ...(params.requirementAdId ? { requirementAdId: params.requirementAdId } : {}),
      };
      let targetConvId = params.conversationId;
      if (!targetConvId && params.otherUserId) {
        const opened = await openConversationWithUser(params.otherUserId, adIdsPayload);
        targetConvId = opened.id;
        setConversationInfo(opened);
      } else if (
        targetConvId &&
        params.otherUserId &&
        (params.adId || params.requirementAdId)
      ) {
        await openConversationWithUser(params.otherUserId, adIdsPayload);
      }
      if (!targetConvId) {
        setLoadError('Unable to determine which conversation to open.');
        setLoading(false);
        return;
      }

      setConversationId(targetConvId);
      const history = await chatApi.getMessages(targetConvId, { limit: 30 });
      setConversationInfo(history.conversation);
      upsertConversation(history.conversation);
      setMessages(history.messages || []);
      setHasMore(Boolean(history.hasMore));
      setNextBeforeId(history.nextBeforeId ?? null);

      setActiveConversationId(targetConvId);
      joinConversationRoom(targetConvId);
      await markConversationRead(targetConvId);

      // Refresh recipient live presence
      if (history.conversation?.participant?.id) {
        chatApi
          .getUserStatus(history.conversation.participant.id)
          .then((statusRes) => {
            setConversationInfo((prev) =>
              prev
                ? {
                    ...prev,
                    participant: {
                      ...prev.participant,
                      isOnline: statusRes.isOnline,
                      lastSeenAt: statusRes.lastSeenAt,
                    },
                  }
                : prev
            );
          })
          .catch(() => {});
      }
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'Unable to load chat history.'));
    } finally {
      setLoading(false);
    }
  }, [
    params.conversationId,
    params.otherUserId,
    params.adId,
    params.requirementAdId,
    openConversationWithUser,
    upsertConversation,
    setActiveConversationId,
    joinConversationRoom,
    markConversationRead,
  ]);

  useEffect(() => {
    void initializeChat();
  }, [initializeChat]);

  useEffect(() => {
    if (!conversationId) return;
    setActiveConversationId(conversationId);
    joinConversationRoom(conversationId);

    return () => {
      leaveConversationRoom(conversationId);
      setActiveConversationId(null);
    };
  }, [conversationId, setActiveConversationId, joinConversationRoom, leaveConversationRoom]);

  // Subscribe to real-time incoming messages and deduplicate optimistic/REST messages
  useEffect(() => {
    return subscribeToMessages((incoming) => {
      if (!conversationId || incoming.conversationId !== conversationId) return;

      shouldAutoScrollRef.current = true;
      setMessages((prev) => {
        const existsById = prev.some((m) => m.id === incoming.id);
        if (existsById) {
          return prev.map((m) => (m.id === incoming.id ? { ...incoming, deliveryState: 'sent' } : m));
        }

        if (incoming.clientMessageId) {
          const optimisticIndex = prev.findIndex(
            (m) => m.clientMessageId && m.clientMessageId === incoming.clientMessageId
          );
          if (optimisticIndex >= 0) {
            const copy = [...prev];
            copy[optimisticIndex] = { ...incoming, deliveryState: 'sent' };
            return copy;
          }
        }

        return [...prev, { ...incoming, deliveryState: 'sent' }];
      });
    });
  }, [conversationId, subscribeToMessages]);

  // Subscribe to real-time read receipts so sent bubbles show double checkmarks immediately
  useEffect(() => {
    return subscribeToReadReceipts((receipt) => {
      if (!conversationId || receipt.conversationId !== conversationId) return;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.senderId !== myUserId || m.isRead) return m;
          if (receipt.messageId && m.id !== receipt.messageId) return m;
          return { ...m, isRead: true, readAt: receipt.readAt };
        })
      );
    });
  }, [conversationId, myUserId, subscribeToReadReceipts]);

  const loadOlderMessages = async () => {
    if (!conversationId || !hasMore || loadingOlder || !nextBeforeId) return;
    shouldAutoScrollRef.current = false;
    setLoadingOlder(true);
    try {
      const older = await chatApi.getMessages(conversationId, {
        limit: 30,
        beforeId: nextBeforeId,
      });
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const uniqueOlder = (older.messages || []).filter((m) => !existingIds.has(m.id));
        return [...uniqueOlder, ...prev];
      });
      setHasMore(Boolean(older.hasMore));
      setNextBeforeId(older.nextBeforeId ?? null);
    } catch {
      // User can tap Load older messages again if network failed.
    } finally {
      setLoadingOlder(false);
    }
  };

  const dispatchMessage = async (
    text: string,
    clientMessageId: string,
    existingTempId?: number,
    adContextIds?: { sellingAdId?: number; requirementAdId?: number }
  ) => {
    try {
      const res = await chatApi.sendMessage({
        conversationId,
        recipientId: conversationId ? undefined : participant.id,
        sellingAdId: adContextIds?.sellingAdId,
        requirementAdId: adContextIds?.requirementAdId,
        messageText: text,
        messageType: 'text',
        clientMessageId,
      });

      if (!conversationId && res.conversationId) {
        setConversationId(res.conversationId);
        setActiveConversationId(res.conversationId);
        joinConversationRoom(res.conversationId);
      }

      if (res.conversation) {
        setConversationInfo(res.conversation);
        upsertConversation(res.conversation);
      }

      setMessages((prev) => {
        const serverMsg: ChatMessage = { ...res.message, deliveryState: 'sent' };
        const alreadyReplaced = prev.some((m) => m.id === serverMsg.id);
        if (alreadyReplaced) {
          return prev.filter((m) => m.id !== existingTempId);
        }
        return prev.map((m) =>
          (existingTempId && m.id === existingTempId) ||
          (m.clientMessageId && m.clientMessageId === clientMessageId)
            ? serverMsg
            : m
        );
      });
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          (existingTempId && m.id === existingTempId) ||
          (m.clientMessageId && m.clientMessageId === clientMessageId)
            ? { ...m, deliveryState: 'failed' }
            : m
        )
      );
    }
  };

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;

    const sellingAdIdToSend =
      isSeller && params.adId && !adAttachedForSessionRef.current ? params.adId : undefined;
    const requirementAdIdToSend =
      !isSeller && params.requirementAdId && !adAttachedForSessionRef.current
        ? params.requirementAdId
        : undefined;
    const attachedAdIds =
      sellingAdIdToSend || requirementAdIdToSend
        ? { sellingAdId: sellingAdIdToSend, requirementAdId: requirementAdIdToSend }
        : undefined;

    if (attachedAdIds) {
      adAttachedForSessionRef.current = true;
    }

    const clientMessageId = `cli-${myUserId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const tempId = -Date.now();
    const optimisticAdContext = attachedAdIds
      ? params.adPreview ?? conversationInfo?.adContext ?? null
      : null;
    const optimistic: ChatMessage = {
      id: tempId,
      conversationId: conversationId ?? 0,
      senderId: myUserId,
      receiverId: participant.id,
      clientMessageId,
      messageText: trimmed,
      messageType: 'text',
      adContext: optimisticAdContext,
      isRead: false,
      createdAt: new Date().toISOString(),
      deliveryState: 'sending',
    };

    shouldAutoScrollRef.current = true;
    setDraft('');
    setMessages((prev) => [...prev, optimistic]);
    void dispatchMessage(trimmed, clientMessageId, tempId, attachedAdIds);
  };

  const handleRetryMessage = (failedMsg: ChatMessage) => {
    const clientMessageId =
      failedMsg.clientMessageId ||
      `cli-${myUserId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === failedMsg.id ? { ...m, clientMessageId, deliveryState: 'sending' } : m
      )
    );
    const retryAdIds = failedMsg.adContext
      ? failedMsg.adContext.kind === 'requirement'
        ? { requirementAdId: failedMsg.adContext.id }
        : { sellingAdId: failedMsg.adContext.id }
      : undefined;
    void dispatchMessage(
      failedMsg.messageText,
      clientMessageId,
      failedMsg.id,
      retryAdIds
    );
  };

  const fallbackConversationAd =
    conversationInfo?.adContext ?? liveConvFromContext?.adContext ?? params.adPreview ?? null;

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [];
    const hasMessageLevelAd = messages.some((m) => Boolean(m.adContext));
    if (messages.length > 0 && !hasMessageLevelAd && fallbackConversationAd) {
      items.push({
        kind: 'ad',
        key: `ad-conv-${fallbackConversationAd.kind || 'product'}-${fallbackConversationAd.id}`,
        ad: fallbackConversationAd,
      });
    }

    let lastDay = '';
    let lastShownAdKey = '';
    for (const msg of messages) {
      const dayKey = getDayKey(msg.createdAt);
      if (dayKey !== lastDay) {
        lastDay = dayKey;
        items.push({
          kind: 'date',
          key: `date-${dayKey}-${items.length}`,
          label: formatDateSeparator(msg.createdAt),
        });
      }
      if (msg.adContext) {
        const msgAdKey = `${msg.adContext.kind || 'product'}-${msg.adContext.id}`;
        if (msgAdKey !== lastShownAdKey) {
          lastShownAdKey = msgAdKey;
          items.push({
            kind: 'ad',
            key: `ad-${msgAdKey}-${msg.id}`,
            ad: msg.adContext,
          });
        }
      }
      items.push({
        kind: 'message',
        key: msg.clientMessageId ? `msg-${msg.clientMessageId}` : `msg-${msg.id}`,
        message: msg,
      });
    }
    return items;
  }, [messages, fallbackConversationAd]);

  const canSend = draft.trim().length > 0;

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-[#F5F8F6]">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 4 : 0}
      >
        {/* Chat Header */}
        <View className="flex-row items-center border-b border-gray-100 bg-white px-3 py-2.5 shadow-xs">
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            className="mr-2 p-1.5"
            accessibilityLabel="Back"
          >
            <Ionicons name="arrow-back" size={22} color="#1F2937" />
          </TouchableOpacity>

          <ChatAvatar
            name={participant.name}
            avatarUrl={participant.avatarUrl}
            isOnline={participant.isOnline}
            size={42}
            accentColor={participant.role === 'farmer' ? '#166534' : '#1565c0'}
          />

          <View className="ml-3 flex-1">
            <Text className="text-base font-bold text-gray-900" numberOfLines={1}>
              {participant.name}
            </Text>
            <View className="flex-row items-center">
              <Text
                className={`text-xs font-medium ${
                  participant.isOnline ? 'text-emerald-600' : 'text-gray-500'
                }`}
                numberOfLines={1}
              >
                {formatLastSeen(participant.isOnline, participant.lastSeenAt)}
              </Text>
            </View>
          </View>

          {params.contextLabel ? (
            <View className="ml-2 max-w-[130px] rounded-full bg-emerald-50 px-2.5 py-1 border border-emerald-200">
              <Text className="text-[11px] font-semibold text-emerald-800" numberOfLines={1}>
                {params.contextLabel}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Body */}
        {loading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator size="large" color={sentBubbleBg} />
            <Text className="mt-3 text-sm text-gray-500">Loading conversation...</Text>
          </View>
        ) : loadError ? (
          <View className="flex-1 items-center justify-center px-6">
            <Ionicons name="cloud-offline-outline" size={40} color="#EF4444" />
            <Text className="mt-3 text-center text-sm font-semibold text-gray-800">
              {loadError}
            </Text>
            <TouchableOpacity
              onPress={() => void initializeChat()}
              style={{ backgroundColor: sentBubbleBg }}
              className="mt-4 rounded-xl px-5 py-2.5"
            >
              <Text className="text-sm font-bold text-white">Try Again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={timeline}
            keyExtractor={(item) => item.key}
            contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 14, flexGrow: 1 }}
            onContentSizeChange={() => {
              if (shouldAutoScrollRef.current && timeline.length > 0) {
                listRef.current?.scrollToEnd({ animated: true });
              }
            }}
            onScroll={({ nativeEvent }) => {
              if (nativeEvent.contentOffset.y <= 24 && hasMore && !loadingOlder) {
                void loadOlderMessages();
              }
            }}
            scrollEventThrottle={200}
            ListHeaderComponent={
              hasMore ? (
                <TouchableOpacity
                  onPress={() => void loadOlderMessages()}
                  disabled={loadingOlder}
                  className="mb-3 self-center rounded-full border border-gray-200 bg-white px-4 py-1.5"
                >
                  {loadingOlder ? (
                    <ActivityIndicator size="small" color={sentBubbleBg} />
                  ) : (
                    <Text className="text-xs font-semibold text-gray-600">
                      Load older messages
                    </Text>
                  )}
                </TouchableOpacity>
              ) : undefined
            }
            ListEmptyComponent={
              <View className="flex-1 items-center justify-center px-6 py-12">
                {fallbackConversationAd ? (
                  <View className="mb-4 w-full">
                    <AdContextCard ad={fallbackConversationAd} />
                  </View>
                ) : null}
                <View className="mb-3 h-14 w-14 items-center justify-center rounded-full bg-emerald-50">
                  <Ionicons name="chatbubble-ellipses-outline" size={28} color={sentBubbleBg} />
                </View>
                <Text className="text-center text-sm font-bold text-gray-800">
                  Start your conversation with {participant.name}
                </Text>
                <Text className="mt-1 text-center text-xs text-gray-500">
                  Send a message to discuss produce availability, pricing, or pickup details.
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              if (item.kind === 'ad') {
                return <AdContextCard ad={item.ad} />;
              }
              if (item.kind === 'date') {
                return (
                  <View className="my-3 items-center">
                    <View className="rounded-full bg-gray-200/80 px-3 py-1">
                      <Text className="text-[11px] font-semibold text-gray-600">
                        {item.label}
                      </Text>
                    </View>
                  </View>
                );
              }

              const msg = item.message;
              const isMine = msg.senderId === myUserId;
              const isFailed = msg.deliveryState === 'failed';
              const isSending = msg.deliveryState === 'sending';

              return (
                <View className={`mb-2.5 flex-row ${isMine ? 'justify-end' : 'justify-start'}`}>
                  <View className={`max-w-[78%] ${isMine ? 'items-end' : 'items-start'}`}>
                    <TouchableOpacity
                      disabled={!isFailed}
                      onPress={() => handleRetryMessage(msg)}
                      activeOpacity={0.85}
                      style={
                        isMine
                          ? { backgroundColor: isFailed ? '#B91C1C' : sentBubbleBg }
                          : undefined
                      }
                      className={`rounded-2xl px-3.5 py-2.5 shadow-xs ${
                        isMine
                          ? 'rounded-br-sm'
                          : 'rounded-bl-sm border border-gray-100 bg-white'
                      }`}
                    >
                      <Text
                        className={`text-[14px] leading-5 ${
                          isMine ? 'text-white' : 'text-gray-800'
                        }`}
                      >
                        {msg.messageText}
                      </Text>

                      <View className="mt-1 flex-row items-center justify-end gap-1">
                        <Text
                          className={`text-[11px] ${
                            isMine ? 'text-white/75' : 'text-gray-400'
                          }`}
                        >
                          {formatMessageTime(msg.createdAt)}
                        </Text>

                        {isMine && (
                          <Text
                            className={`text-[11px] font-semibold ${
                              isFailed
                                ? 'text-amber-200'
                                : msg.isRead
                                  ? 'text-sky-200'
                                  : 'text-white/75'
                            }`}
                          >
                            {isFailed
                              ? 'Failed · Tap to retry'
                              : isSending
                                ? 'Sending...'
                                : msg.isRead
                                  ? '✓✓ Read'
                                  : '✓ Sent'}
                          </Text>
                        )}
                      </View>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            }}
          />
        )}

        {/* Message Input Bar */}
        <View className="flex-row items-end border-t border-gray-200 bg-white px-3 py-2.5">
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Write a message..."
            placeholderTextColor="#94A3B8"
            multiline
            maxLength={4000}
            className="max-h-28 min-h-[42px] flex-1 rounded-2xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm text-gray-800"
          />
          <TouchableOpacity
            onPress={handleSend}
            disabled={!canSend}
            activeOpacity={0.85}
            style={{ backgroundColor: canSend ? sentBubbleBg : '#CBD5E1' }}
            className="ml-2.5 h-11 w-11 items-center justify-center rounded-full"
            accessibilityLabel="Send message"
          >
            <Ionicons name="send" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};
