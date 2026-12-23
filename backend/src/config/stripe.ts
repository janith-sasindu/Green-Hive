import Stripe from 'stripe';
import 'dotenv/config';

let client: Stripe | undefined;

export function sandbox() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key?.startsWith('sk_test_') || (process.env.STRIPE_CURRENCY || 'lkr').toLowerCase() !== 'lkr') {
    throw new Error('Stripe sandbox requires a test secret and LKR currency.');
  }
  return client ??= new Stripe(key, { timeout: 12000, maxNetworkRetries: 1 });
}
