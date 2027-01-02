import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  RefreshControl,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { getActiveUser, apiErrorMessage } from '../../api/client';
import { ChatAvatar } from '../../components/chat/ChatAvatar';
import { useChat } from '../../context/ChatContext';
import type { ChatConversation } from '../../types/chat';
import { formatConversationTime } from '../../utils/chatFormat';

interface MessagesScreenProps {
  onBack?: () => void;
  isDark?: boolean;
}

export const MessagesScreen = ({ onBack, isDark = false }: MessagesScreenProps) => {
  const navigation = useNavigation<any>();
  const currentUser = getActiveUser();
  const isSeller = (currentUser?.role || '').toUpperCase() === 'SELLER';
  const accentHex = isSeller ? '#1565c0' : '#166534';

  const {
    conversations,
    totalUnreadCount,
    loadingConversations,
    conversationsError,
    isSocketConnected,
    refreshConversations,
    deleteConversation,
  } = useChat();

  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<ChatConversation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useFocusEffect(
    useCallback(() => {
      void refreshConversations();
    }, [refreshConversations])
  );

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conv) => {
      const nameMatch = conv.participant.name.toLowerCase().includes(q);
      const previewMatch = (conv.lastMessage?.text || '').toLowerCase().includes(q);
      return nameMatch || previewMatch;
    });
  }, [conversations, search]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshConversations();
    setRefreshing(false);
  };

  const handleOpenChat = (conv: ChatConversation) => {
    navigation.navigate('Chat', {
      conversationId: conv.id,
      otherUserId: conv.participant.id,
      participantName: conv.participant.name,
      participantAvatarUrl: conv.participant.avatarUrl,
      participantRole: conv.participant.role,
      initialIsOnline: conv.participant.isOnline,
      initialLastSeenAt: conv.participant.lastSeenAt,
    });
  };

  const handleConfirmDelete = async () => {
    if (!confirmTarget) return;
    setDeleting(true);
    setFeedback(null);
    try {
      await deleteConversation(confirmTarget.id);
      setConfirmTarget(null);
      setFeedback({ type: 'success', text: 'Conversation deleted from your message list.' });
    } catch (error) {
      setConfirmTarget(null);
      setFeedback({
        type: 'error',
        text: apiErrorMessage(error, 'Could not delete conversation. Please try again.'),
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleGoBack = () => {
    if (onBack) {
      onBack();
    } else if (navigation.canGoBack()) {
      navigation.goBack();
    }
  };

  const renderConversation = ({ item }: { item: ChatConversation }) => {
    const hasUnread = item.unreadCount > 0;
    const sentByMe = item.lastMessage && currentUser && item.lastMessage.senderId === currentUser.id;
    const previewText = item.lastMessage
      ? `${sentByMe ? 'You: ' : ''}${item.lastMessage.text}`
      : 'Tap to start messaging';
    const roleLabel = item.participant.role === 'farmer' ? 'Farmer' : 'Retail Seller';

    return (
      <TouchableOpacity
        activeOpacity={0.82}
        onPress={() => handleOpenChat(item)}
        onLongPress={() => setConfirmTarget(item)}
        className={`mb-2.5 flex-row items-center rounded-2xl border p-3.5 shadow-sm ${
          hasUnread
            ? isDark
              ? 'border-emerald-700/70 bg-emerald-950/40'
              : 'border-emerald-200 bg-emerald-50/70'
            : isDark
              ? 'border-slate-700 bg-slate-800'
              : 'border-gray-100 bg-white'
        }`}
      >
        <ChatAvatar
          name={item.participant.name}
          avatarUrl={item.participant.avatarUrl}
          isOnline={item.participant.isOnline}
          size={50}
          accentColor={item.participant.role === 'farmer' ? '#166534' : '#1565c0'}
        />

        <View className="ml-3 flex-1">
          <View className="flex-row items-center justify-between">
            <View className="flex-1 flex-row items-center pr-2">
              <Text
                className={`text-[15px] ${hasUnread ? 'font-extrabold' : 'font-bold'} ${
                  isDark ? 'text-slate-100' : 'text-gray-900'
                }`}
                numberOfLines={1}
              >
                {item.participant.name}
              </Text>
              <View
                className={`ml-2 rounded-full px-2 py-0.5 ${
                  item.participant.role === 'farmer'
                    ? isDark
                      ? 'bg-emerald-900/60'
                      : 'bg-green-100'
                    : isDark
                      ? 'bg-blue-900/60'
                      : 'bg-blue-100'
                }`}
              >
                <Text
                  className={`text-[11px] font-semibold ${
                    item.participant.role === 'farmer'
                      ? isDark
                        ? 'text-emerald-300'
                        : 'text-green-800'
                      : isDark
                        ? 'text-blue-300'
                        : 'text-blue-800'
                  }`}
                >
                  {roleLabel}
                </Text>
              </View>
            </View>

            <Text
              className={`text-[11px] ${
                hasUnread
                  ? 'font-bold text-emerald-700 dark:text-emerald-400'
                  : isDark
                    ? 'text-slate-400'
                    : 'text-gray-400'
              }`}
            >
              {formatConversationTime(item.lastMessage?.createdAt || item.lastMessageAt)}
            </Text>
          </View>

          {item.adContext ? (
            <View className="mt-1 flex-row items-center">
              <Ionicons
                name={item.adContext.kind === 'requirement' ? 'clipboard-outline' : 'leaf-outline'}
                size={12}
                color={item.adContext.kind === 'requirement' ? '#1565c0' : '#16A34A'}
              />
              <Text
                className={`ml-1 text-[11px] font-semibold ${
                  item.adContext.kind === 'requirement'
                    ? isDark
                      ? 'text-blue-300'
                      : 'text-blue-700'
                    : isDark
                      ? 'text-emerald-300'
                      : 'text-emerald-700'
                }`}
                numberOfLines={1}
              >
                {item.adContext.kind === 'requirement' ? 'Requirement: ' : 'Ad: '}
                {item.adContext.title}
              </Text>
            </View>
          ) : null}

          <View className="mt-1 flex-row items-center justify-between">
            <Text
              className={`flex-1 pr-2 text-[13px] ${
                hasUnread
                  ? isDark
                    ? 'font-semibold text-slate-100'
                    : 'font-semibold text-gray-800'
                  : isDark
                    ? 'text-slate-400'
                    : 'text-gray-500'
              }`}
              numberOfLines={1}
            >
              {previewText}
            </Text>

            <View className="flex-row items-center gap-2">
              {hasUnread && (
                <View
                  style={{ backgroundColor: accentHex }}
                  className="min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5"
                >
                  <Text className="text-[11px] font-bold text-white">
                    {item.unreadCount > 99 ? '99+' : item.unreadCount}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                onPress={() => setConfirmTarget(item)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityLabel={`Delete conversation with ${item.participant.name}`}
                className={`h-8 w-8 items-center justify-center rounded-full ${
                  isDark ? 'bg-slate-700/70' : 'bg-gray-100'
                }`}
              >
                <Ionicons
                  name="ellipsis-vertical"
                  size={15}
                  color={isDark ? '#CBD5E1' : '#64748B'}
                />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      className={`flex-1 ${isDark ? 'bg-[#0F1A12]' : 'bg-[#F5F8F6]'}`}
    >
      {/* Header */}
      <View
        className={`flex-row items-center justify-between border-b px-4 py-3 ${
          isDark ? 'border-slate-800 bg-[#172116]' : 'border-gray-100 bg-white'
        }`}
      >
        <View className="flex-row items-center">
          <TouchableOpacity
            onPress={handleGoBack}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            className="mr-3 p-1"
            accessibilityLabel="Back"
          >
            <Ionicons
              name="arrow-back"
              size={22}
              color={isDark ? '#E2E8F0' : '#1F2937'}
            />
          </TouchableOpacity>

          <View>
            <View className="flex-row items-center">
              <Text className={`text-xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>
                Messages
              </Text>
              {totalUnreadCount > 0 && (
                <View
                  style={{ backgroundColor: accentHex }}
                  className="ml-2 rounded-full px-2 py-0.5"
                >
                  <Text className="text-[11px] font-bold text-white">
                    {totalUnreadCount} unread
                  </Text>
                </View>
              )}
            </View>
            <View className="mt-0.5 flex-row items-center">
              <View
                className={`mr-1.5 h-2 w-2 rounded-full ${
                  isSocketConnected ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
              />
              <Text className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>
                {isSocketConnected ? 'Live updates active' : 'Connecting to chat...'}
              </Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          onPress={handleRefresh}
          className={`h-9 w-9 items-center justify-center rounded-full ${
            isDark ? 'bg-slate-800' : 'bg-gray-100'
          }`}
          accessibilityLabel="Refresh conversations"
        >
          <Ionicons name="refresh" size={18} color={isDark ? '#CBD5E1' : '#475569'} />
        </TouchableOpacity>
      </View>

      {/* Feedback Banner */}
      {feedback && (
        <View
          className={`mx-4 mt-3 flex-row items-center justify-between rounded-xl border px-3.5 py-2.5 ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50'
              : 'border-rose-200 bg-rose-50'
          }`}
        >
          <Text
            className={`flex-1 text-xs font-medium ${
              feedback.type === 'success' ? 'text-emerald-800' : 'text-rose-700'
            }`}
          >
            {feedback.text}
          </Text>
          <TouchableOpacity onPress={() => setFeedback(null)} className="ml-2">
            <Ionicons
              name="close"
              size={16}
              color={feedback.type === 'success' ? '#065F46' : '#BE123C'}
            />
          </TouchableOpacity>
        </View>
      )}

      {/* Search Bar */}
      <View className="px-4 pt-3 pb-2">
        <View
          className={`flex-row items-center rounded-2xl border px-3.5 py-2.5 ${
            isDark ? 'border-slate-700 bg-slate-800' : 'border-gray-200 bg-white'
          }`}
        >
          <Ionicons name="search-outline" size={18} color="#94A3B8" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search conversations..."
            placeholderTextColor="#94A3B8"
            className={`ml-2.5 flex-1 text-sm ${isDark ? 'text-white' : 'text-gray-800'}`}
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18} color="#94A3B8" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Error State */}
      {conversationsError && (
        <TouchableOpacity
          onPress={() => void refreshConversations()}
          className="mx-4 my-2 flex-row items-center rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5"
        >
          <Ionicons name="alert-circle-outline" size={18} color="#DC2626" />
          <Text className="ml-2 flex-1 text-xs font-medium text-rose-700">
            {conversationsError} Tap to retry.
          </Text>
        </TouchableOpacity>
      )}

      {/* Conversation List */}
      {loadingConversations && conversations.length === 0 ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={accentHex} />
          <Text className={`mt-3 text-sm ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>
            Loading your messages...
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredConversations}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderConversation}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 6,
            paddingBottom: 24,
            flexGrow: 1,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[accentHex]}
            />
          }
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center px-8 py-16">
              <View
                className={`mb-4 h-16 w-16 items-center justify-center rounded-full ${
                  isDark ? 'bg-slate-800' : 'bg-emerald-50'
                }`}
              >
                <Ionicons name="chatbubbles-outline" size={32} color={accentHex} />
              </View>
              <Text
                className={`text-center text-base font-bold ${
                  isDark ? 'text-white' : 'text-gray-800'
                }`}
              >
                {search.trim() ? 'No matching conversations' : 'No messages yet'}
              </Text>
              <Text
                className={`mt-1.5 text-center text-xs leading-5 ${
                  isDark ? 'text-slate-400' : 'text-gray-500'
                }`}
              >
                {search.trim()
                  ? 'Try another name or keyword.'
                  : isSeller
                    ? 'Open any farmer advertisement and tap "Message Farmer" to start chatting.'
                    : 'Open any buyer requirement and tap "Message Seller" to start chatting.'}
              </Text>
            </View>
          }
        />
      )}

      {/* Delete Conversation Confirmation Modal */}
      <Modal
        visible={Boolean(confirmTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!deleting) setConfirmTarget(null);
        }}
      >
        <View className="flex-1 items-center justify-center bg-black/50 px-6">
          <View
            className={`w-full max-w-sm rounded-3xl border p-6 shadow-xl ${
              isDark ? 'border-slate-700 bg-slate-800' : 'border-gray-100 bg-white'
            }`}
          >
            <View className="mb-3 h-12 w-12 items-center justify-center rounded-2xl bg-rose-50">
              <Ionicons name="trash-outline" size={24} color="#DC2626" />
            </View>
            <Text className={`text-lg font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>
              Delete Conversation?
            </Text>
            <Text
              className={`mt-2 text-sm leading-5 ${
                isDark ? 'text-slate-300' : 'text-gray-600'
              }`}
            >
              Are you sure you want to delete this conversation? This action will remove it from your message list.
            </Text>

            <View className="mt-6 flex-row gap-3">
              <TouchableOpacity
                disabled={deleting}
                onPress={() => setConfirmTarget(null)}
                className={`flex-1 items-center justify-center rounded-xl border py-3 ${
                  isDark ? 'border-slate-600 bg-slate-700' : 'border-gray-200 bg-gray-50'
                }`}
              >
                <Text
                  className={`text-sm font-semibold ${
                    isDark ? 'text-slate-200' : 'text-gray-700'
                  }`}
                >
                  Cancel
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                disabled={deleting}
                onPress={handleConfirmDelete}
                className="flex-1 items-center justify-center rounded-xl bg-rose-600 py-3"
              >
                {deleting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-sm font-bold text-white">Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};
