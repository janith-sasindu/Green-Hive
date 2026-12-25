import { apiClient } from './client';
import type { ChatConversation, ChatMessage } from '../types/chat';

export const chatApi = {
  async listConversations(): Promise<{
    success: boolean;
    conversations: ChatConversation[];
    totalUnreadCount: number;
  }> {
    const { data } = await apiClient.get('/chat/conversations');
    return data;
  },

  async openConversation(
    otherUserId: number,
    adContextIds?: { sellingAdId?: number; requirementAdId?: number }
  ): Promise<{
    success: boolean;
    created: boolean;
    conversation: ChatConversation;
  }> {
    const { data } = await apiClient.post('/chat/conversations', {
      otherUserId,
      ...(adContextIds?.sellingAdId ? { sellingAdId: adContextIds.sellingAdId } : {}),
      ...(adContextIds?.requirementAdId ? { requirementAdId: adContextIds.requirementAdId } : {}),
    });
    return data;
  },

  async getMessages(
    conversationId: number,
    params?: { limit?: number; beforeId?: number }
  ): Promise<{
    success: boolean;
    conversation: ChatConversation;
    messages: ChatMessage[];
    hasMore: boolean;
    nextBeforeId: number | null;
  }> {
    const { data } = await apiClient.get(`/chat/conversations/${conversationId}/messages`, {
      params,
    });
    return data;
  },

  async sendMessage(payload: {
    conversationId?: number;
    recipientId?: number;
    sellingAdId?: number;
    requirementAdId?: number;
    messageText: string;
    messageType?: 'text' | 'image' | 'file';
    attachmentUrl?: string;
    clientMessageId?: string;
  }): Promise<{
    success: boolean;
    conversationId: number;
    message: ChatMessage;
    conversation?: ChatConversation;
  }> {
    const { data } = await apiClient.post('/chat/messages', payload);
    return data;
  },

  async markConversationRead(conversationId: number): Promise<{
    success: boolean;
    updatedCount: number;
    readAt: string;
  }> {
    const { data } = await apiClient.patch(`/chat/conversations/${conversationId}/read`);
    return data;
  },

  async markMessageRead(messageId: number): Promise<{ success: boolean }> {
    const { data } = await apiClient.patch(`/chat/messages/${messageId}/read`);
    return data;
  },

  async deleteConversation(conversationId: number): Promise<{
    success: boolean;
    conversationId: number;
    message: string;
  }> {
    const { data } = await apiClient.delete(`/chat/conversations/${conversationId}`);
    return data;
  },

  async getUserStatus(userId: number): Promise<{
    success: boolean;
    userId: number;
    isOnline: boolean;
    lastSeenAt: string | null;
  }> {
    const { data } = await apiClient.get(`/chat/users/${userId}/status`);
    return data;
  },
};
