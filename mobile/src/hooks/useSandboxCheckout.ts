import { useCallback, useRef } from 'react';
import {
  AddressCollectionMode, CardBrandAcceptanceFilter, CardBrandCategory, LinkDisplay, useStripe,
} from '@stripe/stripe-react-native';
import { stripeApi } from '../api/stripeApi';

export const cardSheetOptions = {
  merchantDisplayName: 'Green Hive',
  returnURL: 'greenhive://stripe-redirect',
  allowsDelayedPaymentMethods: false,
  link: { display: LinkDisplay.NEVER },
  // Stripe determines CVC length from the card brand. Amex uses four digits.
  cardBrandAcceptance: {
    filter: CardBrandAcceptanceFilter.Disallowed as const,
    brands: [CardBrandCategory.Amex],
  },
  defaultBillingDetails: { address: { country: 'LK' } },
  billingDetailsCollectionConfiguration: {
    address: AddressCollectionMode.NEVER,
    attachDefaultsToPaymentMethod: true,
  },
};

export function useSandboxCheckout() {
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const busy = useRef(false);

  return useCallback(async (input: Parameters<typeof stripeApi.start>[0]) => {
    if (busy.current) throw new Error('Payment already in progress.');
    if (!process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_test_')) {
      throw new Error('Stripe sandbox is not configured.');
    }
    busy.current = true;
    try {
      const { checkoutId, clientSecret } = await stripeApi.start(input);
      const setup = await initPaymentSheet({
        ...cardSheetOptions,
        paymentIntentClientSecret: clientSecret,
      });
      const { error } = setup.error ? setup : await presentPaymentSheet();
      let result = error ? await stripeApi.cancel(checkoutId) : await stripeApi.status(checkoutId);
      if (result.status === 'canceled') throw new Error(error?.message || 'Payment cancelled.');
      for (let i = 0; result.status === 'pending' && i < 5; i++) {
        await new Promise(resolve => setTimeout(resolve, 1500));
        result = await stripeApi.status(checkoutId);
      }
      if (result.status.startsWith('refund')) {
        throw new Error('This checkout could not be completed. Check the refund status with support.');
      }
      if (result.status !== 'paid' || !result.orderId) {
        throw new Error('Payment confirmation is pending. Check your orders before retrying.');
      }
      return result.orderId;
    } finally {
      busy.current = false;
    }
  }, [initPaymentSheet, presentPaymentSheet]);
}
