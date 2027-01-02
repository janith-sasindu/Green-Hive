import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
﻿import { Request, Response } from 'express';
import { RowDataPacket } from 'mysql2';
import Stripe from 'stripe';
import { applyRefund } from './refunds';
import { sandbox } from '../config/stripe';
import { pool } from '../config/db';
import { MarketplaceRequest } from '../middleware/marketplaceAuth';
import { HttpError, productCheckout, transportCheckout, withTransaction } from './seller.controller';

const workflow = (resource: string) => resource.startsWith('job:') ? transportCheckout : productCheckout;
const payloadOf = (row: RowDataPacket) => typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;

function endpoint(action: (req: MarketplaceRequest) => Promise<unknown>) {
  return async (req: MarketplaceRequest, res: Response) => {
    try {
      res.json({ success: true, data: await action(req) });
    } catch (error) {
      if (error instanceof HttpError) {
        res.status(error.status).json({ success: false, message: error.message });
        return;
      }
      console.error('Sandbox checkout error', (error as {code?: string}).code);
      res.status(503).json({ success: false, message: 'Payment service unavailable. Check your orders before retrying.' });
    }
  };
}

export const startCheckout = (kind: 'product' | 'transport') => endpoint(async req => {
  const seller = req.user!.id;
  const { checkoutId: id, source, transport, deliveryMethod, jobId, offerId } = req.body ?? {};
  const input = kind === 'transport' ? { jobId, offerId } : {
    deliveryMethod,
    source: source?.kind === 'product'
      ? { kind: 'product', productId: source.productId, quantityKg: source.quantityKg }
      : { kind: source?.kind, requestId: source?.requestId },
    transport: deliveryMethod === 'TRANSPORTATION' ? {
      deliveryLocation: transport?.deliveryLocation, requiredDate: transport?.requiredDate, requiredTime: transport?.requiredTime,
    } : undefined,
  };
  const ids = kind === 'transport' ? [jobId, offerId] : [source?.kind === 'product' ? source.productId : source?.requestId];
  if (ids.some(value => !Number.isSafeInteger(value) || value <= 0) ||
      (kind === 'product' && source?.kind === 'product' && typeof source.quantityKg !== 'number') ||
      (deliveryMethod === 'TRANSPORTATION' && (typeof transport?.deliveryLocation !== 'string' ||
        transport.deliveryLocation.length > 200 || typeof transport.requiredDate !== 'string' ||
        (transport.requiredTime != null && typeof transport.requiredTime !== 'string')))) {
    throw new HttpError(400, 'Invalid checkout details.');
  }
  if (typeof id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
    throw new HttpError(400, 'Invalid checkout ID.');
  }
  const stripe = sandbox();
  const payload = JSON.stringify(input);
  if (payload.length > 4096) throw new HttpError(400, 'Invalid checkout details.');
  const row = await withTransaction(async conn => {
    const [existing] = await conn.query<RowDataPacket[]>(
      'SELECT *, expires_at <= NOW() AS expired FROM stripe_checkouts WHERE id=?', [id]);
    if (existing.length) {
      const old = existing[0];
      if (old.seller_id !== seller || old.expired || old.status !== 'pending' || !isDeepStrictEqual(payloadOf(old), JSON.parse(payload))) throw new HttpError(409, 'Checkout unavailable.');
      return old;
    }
    const prepare = kind === 'product' ? productCheckout : transportCheckout;
    const quote = await prepare(conn, seller, input);
    if (!('amount' in quote)) throw new Error('Invalid quote');
    // The quote locks the listing, requirement or job before checking other reservations.
    const [reserved] = await conn.query<RowDataPacket[]>(
      "SELECT quantity, seller_id FROM stripe_checkouts WHERE resource_key=? AND status='pending' AND expires_at>NOW() FOR UPDATE",
      [quote.resource]);
    const held = reserved.reduce((sum, item) => sum + Number(item.quantity), 0);
    if (reserved.some(item => item.seller_id === seller) ||
        (quote.available === undefined ? reserved.length > 0 : Math.round((held + quote.quantity) * 100) > Math.round(quote.available * 100))) {
      throw new HttpError(409, 'Another checkout is in progress. Check your orders or try again in 15 minutes.');
    }
    await conn.execute(
      'INSERT INTO stripe_checkouts (id,seller_id,resource_key,payee_id,quantity,amount_minor,payload,expires_at) VALUES (?,?,?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 15 MINUTE))',
      [id, seller, quote.resource, quote.payee, quote.quantity, quote.amount, payload]);
    return { amount_minor: quote.amount, intent_id: null };
  });

  const intent = row.intent_id ? await stripe.paymentIntents.retrieve(row.intent_id) :
    await stripe.paymentIntents.create({
      amount: row.amount_minor, currency: 'lkr', allowed_payment_method_types: ['card'],
      metadata: { checkoutId: id, sellerId: String(seller) },
    }, { idempotencyKey: 'green-hive-' + id }).catch(async error => {
      if (error instanceof Stripe.errors.StripeInvalidRequestError) {
        await pool.execute("UPDATE stripe_checkouts SET status='failed',failure_reason=? WHERE id=? AND intent_id IS NULL", [error.code || 'invalid_request', id]);
        throw new HttpError(400, 'Stripe could not accept this amount or currency.');
      }
      throw error;
    });
  await pool.execute('UPDATE stripe_checkouts SET intent_id=? WHERE id=? AND intent_id IS NULL', [intent.id, id]);
  return { checkoutId: id, clientSecret: intent.client_secret, amountMinor: intent.amount };
});

export function verifyPayment(row: RowDataPacket, intent: Stripe.PaymentIntent) {
  if (intent.livemode || intent.id !== row.intent_id || intent.metadata.checkoutId !== row.id ||
      intent.metadata.sellerId !== String(row.seller_id) || intent.currency !== 'lkr' ||
      intent.amount !== row.amount_minor || (intent.status === 'succeeded' && intent.amount_received !== row.amount_minor)) {
    throw new HttpError(409, 'Payment details do not match checkout.');
  }
}

// Webhooks and mobile reconciliation use the same row lock and terminal states.
async function reconcile(intent: Stripe.PaymentIntent) {
  const result = await withTransaction(async conn => {
    const [rows] = await conn.query<RowDataPacket[]>(
      'SELECT *, expires_at <= NOW() AS expired FROM stripe_checkouts WHERE intent_id=? FOR UPDATE', [intent.id]);
    const row = rows[0];
    // Only a second successful intent for the SAME checkout is a duplicate.
    // Distinct orders for identical quantities must never be auto-refunded.
    if (!row) {
      if (intent.status !== 'succeeded' || !intent.metadata.checkoutId) return {status:'unknown'};
      const [originals] = await conn.execute<RowDataPacket[]>(
        'SELECT * FROM stripe_checkouts WHERE id=? FOR UPDATE',[intent.metadata.checkoutId]);
      const original = originals[0];
      if (!original?.payment_id || original.intent_id===intent.id) return {status:'unknown'};
      verifyPayment({...original, intent_id:intent.id} as RowDataPacket,intent);
      await conn.execute(`INSERT INTO stripe_checkouts
        (id,seller_id,resource_key,payee_id,quantity,amount_minor,payload,intent_id,status,failure_reason,expires_at)
        VALUES (?,?,?,?,?,?,?,?,'refund_required','Duplicate payment',NOW())`,
        [randomUUID(),original.seller_id,original.resource_key,original.payee_id,original.quantity,
          intent.amount,JSON.stringify({duplicateOf:original.id}),intent.id]);
      return {status:'refund_required'};
    }
    if (row.failure_reason==='Duplicate payment' && !row.payment_id) return {status:row.status};
    verifyPayment(row, intent);
    if (row.status !== 'pending') return { status: row.status, orderId: row.order_id };
    if (intent.status !== 'succeeded') {
      const status = intent.status === 'canceled' ? 'canceled' : 'pending';
      await conn.execute('UPDATE stripe_checkouts SET status=?,failure_reason=? WHERE id=?',
        [status, intent.last_payment_error?.code ?? null, row.id]);
      return { status };
    }
    await conn.query('SAVEPOINT before_order');
    try {
      if (row.expired) throw new HttpError(409, 'Reservation expired');
      const completed = await workflow(row.resource_key)(conn, row.seller_id, payloadOf(row), {
        resource: row.resource_key, amount: row.amount_minor, payee: row.payee_id,
      });
      if (!('paymentId' in completed)) throw new Error('Missing payment record');
      await conn.execute(
        "UPDATE stripe_checkouts SET order_id=?, payment_id=?, charge_id=?, status='paid', failure_reason=NULL WHERE id=?",
        [completed.orderId, completed.paymentId, intent.latest_charge, row.id]);
      return { status: 'paid', orderId: completed.orderId };
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      await conn.query('ROLLBACK TO SAVEPOINT before_order');
      await conn.execute("UPDATE stripe_checkouts SET status='refund_required',failure_reason=? WHERE id=?", [error.message, row.id]);
      return { status: 'refund_required' };
    }
  });
  if (result.status === 'refund_required') return refund(intent.id);
  return result;
}

async function refund(intentId: string) {
  const item = await sandbox().refunds.create({ payment_intent: intentId }, { idempotencyKey: 'refund-' + intentId });
  return recordRefund(item);
}

async function recordRefund(item: Stripe.Refund) {
  if (await applyRefund(item)) return { status: item.status };
  const status = item.status === 'succeeded' ? 'refunded' :
    ['failed','canceled'].includes(item.status || '') ? 'refund_failed' : 'refund_pending';
  await withTransaction(async conn => {
    const [rows] = await conn.query<RowDataPacket[]>('SELECT * FROM stripe_checkouts WHERE intent_id=? FOR UPDATE', [item.payment_intent]);
    const row = rows[0];
    if (!row || row.status === 'refunded' || item.currency !== 'lkr' || item.amount !== row.amount_minor) return;
    await conn.execute('UPDATE stripe_checkouts SET refund_id=?,status=? WHERE id=?', [item.id, status, row.id]);
    if (row.payment_id && status === 'refunded') {
      await conn.execute("UPDATE payments SET status='Refunded' WHERE id=?", [row.payment_id]);
      if (!row.resource_key.startsWith('job:')) {
        await conn.execute("UPDATE orders SET payment_status='Refunded' WHERE id=?", [row.order_id]);
      }
    }
  });
  return { status };
}

export const checkPayment = (cancel = false) => endpoint(async req => {
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM stripe_checkouts WHERE id=? AND seller_id=?', [req.params.id, req.user!.id]);
  const row = rows[0];
  if (!row?.intent_id) throw new HttpError(404, 'Checkout not found.');
  const stripe = sandbox();
  let intent = await stripe.paymentIntents.retrieve(row.intent_id);
  if (cancel && ['requires_payment_method','requires_action','requires_confirmation'].includes(intent.status)) {
    intent = await stripe.paymentIntents.cancel(intent.id);
  }
  return reconcile(intent);
});

// Recover after the app closes between card confirmation and the status request.
export const recoverPayments = endpoint(async req => {
  const [rows] = await pool.execute<RowDataPacket[]>(
    "SELECT intent_id, expires_at <= NOW() AS expired FROM stripe_checkouts WHERE seller_id=? AND status IN ('pending','refund_required') AND intent_id IS NOT NULL ORDER BY created_at DESC LIMIT 5",
    [req.user!.id]);
  return Promise.all(rows.map(async row => {
    const stripe = sandbox();
    let intent = await stripe.paymentIntents.retrieve(row.intent_id);
    if (row.expired && ['requires_payment_method','requires_action','requires_confirmation'].includes(intent.status)) {
      intent = await stripe.paymentIntents.cancel(intent.id);
    }
    return reconcile(intent);
  }));
});

export async function handleStripeWebhook(req: Request, res: Response) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret?.startsWith('whsec_')) {
    res.sendStatus(503);
    return;
  }
  let event: Stripe.Event;
  try {
    event = sandbox().webhooks.constructEvent(req.body, req.get('stripe-signature') || '', secret);
    if (event.livemode) throw new Error('Live event');
  } catch {
    res.sendStatus(400);
    return;
  }
  try {
    switch (event.type) {
      case 'payment_intent.succeeded':
      case 'payment_intent.canceled':
      case 'payment_intent.payment_failed':
        if (event.data.object.metadata.checkoutId) await reconcile(event.data.object);
        break;
      case 'refund.created':
      case 'refund.updated':
      case 'refund.failed':
        await recordRefund(await sandbox().refunds.retrieve(event.data.object.id));
        break;
    }
    res.sendStatus(200);
  } catch {
    res.sendStatus(500);
  }
}
