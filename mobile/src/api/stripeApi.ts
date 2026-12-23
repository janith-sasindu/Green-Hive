import axios from 'axios';
import { randomUUID } from 'expo-crypto';
import { apiClient } from './client';
import type { PlaceOrderInput } from '../types/seller';

type Checkout = { checkoutId: string; clientSecret: string; amountMinor: number };
type Result = { status: string; orderId?: number };

async function unwrap<T>(request: Promise<{ data: { data: T } }>) {
  try {
    return (await request).data.data;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      throw new Error(error.response?.data?.message || 'Connection interrupted. Check your orders before retrying.');
    }
    throw error;
  }
}

export const stripeApi = {
  recover: () => unwrap<Result[]>(apiClient.post('/stripe/recover', {}, { timeout: 30000 })),
  start(input: PlaceOrderInput | { jobId: number; offerId: number }) {
    const path = 'jobId' in input ? 'transport-payment' : 'product-payment';
    const body = { ...input, checkoutId: randomUUID() };
    return unwrap<Checkout>(apiClient.post('/stripe/' + path, body, { timeout: 30000 }));
  },
  status: (id: string) => unwrap<Result>(apiClient.get('/stripe/payment-status/' + id)),
  cancel: (id: string) => unwrap<Result>(apiClient.post('/stripe/cancel/' + id)),
};
