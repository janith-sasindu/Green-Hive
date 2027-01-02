import axios from 'axios';
import { apiClient } from './client';
import type {
  CreateRequirementInput,
  NotificationSettings,
  SellerProfile,
  SellerState,
} from '../types/seller';

/**
 * Retail Seller REST endpoints. Every call answers with the seller's full, current state
 * (plus the id of anything it created), so the app always mirrors the database.
 */
interface SellerResponse<T> {
  success: boolean;
  message?: string;
  data: T & { state: SellerState };
}

const unwrap = async <T = object>(request: Promise<{ data: SellerResponse<T> }>) => {
  try {
    return (await request).data.data;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      const message = (error.response?.data as { message?: string } | undefined)?.message;
      if (message) throw new Error(message);
      if (!error.response) {
        throw new Error('Cannot reach the Green Hive server. Check your connection and try again.');
      }
    }
    throw error;
  }
};

export const sellerApi = {
  getState: () => unwrap(apiClient.get('/seller/state')),
  updateProfile: (
    changes: Partial<Pick<SellerProfile, 'phone' | 'email' | 'location' | 'avatarUri'>> & {
      emailVerificationToken?: string;
    },
  ) => unwrap(apiClient.put('/seller/profile', changes)),
  createRequirement: (input: CreateRequirementInput) =>
    unwrap<{ requirementId: number }>(apiClient.post('/seller/requirements', input)),
  rejectFulfillmentRequest: (requestId: number) =>
    unwrap(apiClient.post(`/seller/fulfillment-requests/${requestId}/reject`)),
  async confirmReceipt(orderId: number) {
    try {
      return await unwrap(apiClient.post(`/seller/orders/${orderId}/confirm-receipt`));
    } catch (error) {
      // A previous API version required a second confirmation from the driver.
      if (error instanceof Error && error.message === 'Receipt cannot be confirmed for this order yet.') {
        const health = await apiClient.get('/health', { timeout: 3000 }).catch(() => null);
        if (health?.data?.status === 'online' && !health.data.sellerConfirmsDelivery) {
          throw new Error('This server needs an update before you can confirm delivery after pickup. Your payment is still pending. Do not pay again.');
        }
      }
      throw error;
    }
  },
  rejectTransportOffer: (jobId: number, offerId: number) =>
    unwrap(apiClient.post(`/seller/transport-jobs/${jobId}/offers/${offerId}/reject`)),
  markNotificationRead: (id: number) => unwrap(apiClient.post(`/seller/notifications/${id}/read`)),
  markAllNotificationsRead: () => unwrap(apiClient.post('/seller/notifications/read-all')),
  saveNotificationSettings: (settings: NotificationSettings) =>
    unwrap(apiClient.put('/seller/notification-settings', settings)),
};
