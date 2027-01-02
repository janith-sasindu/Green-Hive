export type ChatParticipantRole = 'farmer' | 'seller';

export interface ChatAdContext {
  kind?: 'product' | 'requirement';
  id: number;
  title: string;
  category?: string | null;
  pricePerKg: number;
  quantityAvailable: number;
  unit: string;
  location?: string | null;
  imageUrl?: string | null;
}

export interface ChatParticipant {
  id: number;
  name: string;
  role: ChatParticipantRole;
  location?: string | null;
  avatarUrl?: string | null;
  isOnline: boolean;
  lastSeenAt?: string | null;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  senderId: number;
  receiverId: number;
  clientMessageId?: string | null;
  messageText: string;
  messageType: 'text' | 'image' | 'file';
  attachmentUrl?: string | null;
  adContext?: ChatAdContext | null;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
  /** Client-only optimistic status */
  deliveryState?: 'sending' | 'sent' | 'failed';
}

export interface ChatLastMessage {
  id: number;
  text: string;
  senderId: number;
  isRead: boolean;
  createdAt: string;
}

export interface ChatConversation {
  id: number;
  farmerId: number;
  sellerId: number;
  participant: ChatParticipant;
  lastMessage: ChatLastMessage | null;
  adContext?: ChatAdContext | null;
  unreadCount: number;
  lastMessageAt: string;
  createdAt: string;
}

export interface PresenceUpdateEvent {
  userId: number;
  isOnline: boolean;
  lastSeenAt: string | null;
}

export interface ReadReceiptEvent {
  conversationId: number;
  messageId?: number;
  readerId: number;
  readAt: string;
}
