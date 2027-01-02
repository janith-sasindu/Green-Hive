import { Router, Response } from 'express';
import { PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import Stripe from 'stripe';
import { pool } from '../config/db';
import { sandbox } from '../config/stripe';
import { MarketplaceRequest, requireMarketplaceRoles } from '../middleware/marketplaceAuth';
import { verifyAdmin } from '../middleware/auth.middleware';
import { HttpError, withTransaction } from './seller.controller';

type Conn = PoolConnection;
type Row = RowDataPacket;
type Actor = { id: number; role: string };
type Req = MarketplaceRequest & { user: Actor };
const reasons = [
  'Farmer cancelled',
  'Product unavailable',
  'Incorrect product',
  'Damaged or spoiled',
  'Incorrect quantity',
  'Transport cancelled',
  'Not delivered',
  'Duplicate charge',
  'Change of plans',
  'Other',
];
const reviewable = ['pending', 'under_review', 'awaiting_response'];

async function rows(c: Conn, sql: string, args: unknown[] = []) {
  return (await c.query<Row[]>(sql, args))[0];
}
function requireValue(value: unknown, message: string, status = 400): asserts value {
  if (!value) throw new HttpError(status, message);
}
function note(value: unknown) {
  requireValue(
    typeof value === 'string' && value.trim().length && value.length <= 1500,
    'Enter an explanation (up to 1500 characters).',
  );
  return value.trim();
}
function endpoint(action: (req: Req) => Promise<unknown>) {
  return async (req: MarketplaceRequest, res: Response) => {
    try {
      res.json({ success: true, data: await action(req as Req) });
    } catch (e) {
      if (e instanceof HttpError) res.status(e.status).json({ message: e.message });
      else {
        console.error('Refund operation failed', (e as { code?: string }).code);
        res.status(503).json({ message: 'Unable to verify the refund. Refresh its status before retrying.' });
      }
    }
  };
}

async function photos(c: Conn, id: number, owner: number, images: unknown = []) {
  requireValue(Array.isArray(images) && images.length <= 3, 'Attach up to three JPEG photos.');
  for (const image of images) {
    requireValue(
      typeof image === 'string' &&
        image.length <= 1200000 &&
        /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(image),
      'Choose a smaller JPEG photo.',
    );
    await c.execute('INSERT INTO refund_evidence (request_id,user_id,photo) VALUES (?,?,?)', [id, owner, image]);
  }
}

async function audit(c: Conn, id: number, actor: number | null, action: string, message = '') {
  await c.execute('INSERT INTO refund_events (request_id,actor_id,action,note) VALUES (?,?,?,?)', [
    id,
    actor,
    action,
    message,
  ]);
  const [r] = await rows(
    c,
    'SELECT r.*,o.order_code FROM refund_requests r JOIN orders o ON o.id=r.order_id WHERE r.id=?',
    [id],
  );
  const title = 'Refund RF-' + id + ' · ' + action.replace(/_/g, ' ');
  const body = 'Order ' + r.order_code + '. ' + message.slice(0, 150);
  await c.execute(
    "INSERT INTO seller_notifications (seller_id,category,title,message,link_screen,link_id) VALUES (?,'payments',?,?,'OrderDetail',?)",
    [r.seller_id, title, body, r.order_id],
  );
  for (const p of await rows(
    c,
    'SELECT t.payee_id,p.payment_type FROM refund_transactions t JOIN payments p ON p.id=t.payment_id WHERE t.request_id=?',
    [id],
  )) {
    if (p.payment_type === 'transport_fee') {
      await c.execute(
        "INSERT INTO transporter_notifications (transporter_id,title,message,type) VALUES (?,?,?,'payment')",
        [p.payee_id, title, body],
      );
    } else {
      await c.execute(
        "INSERT INTO farmer_notifications (farmer_id,title,message,type,order_id) VALUES (?,?,?,'payment',?)",
        [p.payee_id, title, body, r.order_code],
      );
    }
  }
}

async function orderPayments(c: Conn, orderId: number, seller?: number) {
  const [order] = await rows(c, 'SELECT * FROM orders WHERE id=? FOR UPDATE', [orderId]);
  requireValue(order && (seller === undefined || order.seller_id === seller), 'Order not found.', 404);
  const payments = await rows(
    c,
    `
    SELECT p.*,s.intent_id,s.amount_minor,s.status AS gateway,
      CAST(ROUND(p.amount*100) AS SIGNED) AS balance,
      COALESCE(d.delivered_at, IF(o.order_status='Completed',p.released_at,NULL)) < DATE_SUB(NOW(), INTERVAL 24 HOUR) AS expired
    FROM payments p JOIN stripe_checkouts s ON s.payment_id=p.id JOIN orders o ON o.id=p.order_id
    LEFT JOIN refund_delivery_times d ON d.order_id=p.order_id
    WHERE p.order_id=? AND p.payer_id=? AND s.seller_id=p.payer_id AND s.order_id=p.order_id
    AND s.status IN ('paid','partially_refunded') AND p.status IN ('Held in Escrow','Released') FOR UPDATE`,
    [orderId, order.seller_id],
  );
  return { order, payments };
}

async function createCase(c: Conn, actor: Actor, orderId: number, input: any, emergency = false) {
  const { order, payments } = await orderPayments(c, orderId, emergency ? undefined : actor.id);
  const description = note(input.description);
  const reason = emergency ? 'Admin exception' : input.reason;
  requireValue(emergency || reasons.includes(reason), 'Choose a refund reason.');
  if (['Damaged or spoiled', 'Incorrect product', 'Incorrect quantity'].includes(reason)) {
    requireValue(input.photos?.length || input.noPhotoReason, 'Add a photo or explain why one is unavailable.');
  }
  const lines = input.lines;
  requireValue(
    Array.isArray(lines) &&
      lines.length >= 1 &&
      lines.length <= 2 &&
      new Set(lines.map((l) => l?.paymentId)).size === lines.length,
    'Choose the payments to refund.',
  );
  const [result] = await c.execute<ResultSetHeader>(
    'INSERT INTO refund_requests (order_id,seller_id,created_by,reason,description) VALUES (?,?,?,?,?)',
    [
      orderId,
      order.seller_id,
      actor.id,
      reason,
      description + (input.noPhotoReason ? '\nNo photos: ' + note(input.noPhotoReason) : ''),
    ],
  );
  const id = result.insertId;
  for (const line of lines) {
    const p = payments.find((p) => p.id === line?.paymentId);
    requireValue(
      p && (emergency || !p.expired),
      'Payment is unavailable, under review or outside the 24-hour window.',
      409,
    );
    const amount = line.amountMinor;
    requireValue(
      Number.isSafeInteger(amount) && amount > 0 && amount <= Number(p.balance),
      'Invalid refund amount.',
    );
    await c.execute(
      'INSERT INTO refund_transactions (request_id,payment_id,payee_id,requested_minor,remaining_before,previous_status) VALUES (?,?,?,?,?,?)',
      [id, p.id, p.payee_id, amount, p.balance, p.status],
    );
    await c.execute("UPDATE payments SET status='Disputed' WHERE id=?", [p.id]);
  }
  await photos(c, id, actor.id, input.photos);
  await audit(c, id, actor.id, 'requested', 'Settlement paused. Open refund details to review.');
  return id;
}

async function lockCase(c: Conn, id: number) {
  const [ref] = await rows(c, 'SELECT order_id FROM refund_requests WHERE id=?', [id]);
  requireValue(ref, 'Refund request not found.', 404);
  const [order] = await rows(c, 'SELECT * FROM orders WHERE id=? FOR UPDATE', [ref.order_id]);
  const [request] = await rows(c, 'SELECT * FROM refund_requests WHERE id=? FOR UPDATE', [id]);
  const lines = await rows(
    c,
    `SELECT t.*,p.payment_type,p.status AS settlement,s.intent_id FROM refund_transactions t
    JOIN payments p ON p.id=t.payment_id JOIN stripe_checkouts s ON s.payment_id=p.id WHERE t.request_id=? FOR UPDATE`,
    [id],
  );
  return { request, lines, order };
}

async function restore(c: Conn, line: Row) {
  await c.execute("UPDATE payments SET status=? WHERE id=? AND status='Disputed'", [
    line.previous_status,
    line.payment_id,
  ]);
}

async function decide(c: Conn, id: number, admin: number, input: any) {
  const { request, lines, order } = await lockCase(c, id);
  requireValue(reviewable.includes(request.status), 'This request has already been decided.', 409);
  const action = input.action;
  const remarks = note(input.remarks);
  requireValue(
    ['under_review', 'awaiting_response', 'rejected', 'approved'].includes(action),
    'Invalid decision.',
  );
  if (action === 'approved' || action === 'rejected') {
    let total = 0;
    for (const line of lines) {
      const amount = action === 'approved' ? input.amounts?.[line.payment_id] : 0;
      requireValue(
        Number.isSafeInteger(amount) &&
          amount >= 0 &&
          amount <= line.requested_minor &&
          line.settlement === 'Disputed',
        'Review the amount for each payment.',
      );
      total += amount;
      await c.execute('UPDATE refund_transactions SET approved_minor=?,status=?,attempt_at=NOW() WHERE id=?', [
        amount,
        amount ? 'approved' : 'rejected',
        line.id,
      ]);
      if (!amount) await restore(c, line);
    }
    requireValue(action === 'rejected' || total > 0, 'Approve a positive amount or reject the request.');
    const productLine = lines.find((l) => l.payment_type === 'product_purchase');
    if (
      action === 'approved' &&
      productLine &&
      input.amounts[productLine.payment_id] === productLine.remaining_before &&
      order.order_status === 'Payment Held'
    ) {
      const [fee] = await rows(
        c,
        "SELECT id FROM payments WHERE order_id=? AND payment_type='transport_fee' AND status<>'Refunded' FOR UPDATE",
        [order.id],
      );
      const feeLine = lines.find((l) => l.payment_id === fee?.id);
      requireValue(
        !fee || (feeLine && input.amounts[fee.id] === feeLine.remaining_before),
        'Refund unfulfilled transport first or include its full balance in the cancellation.',
        409,
      );
    }
    if (input.restock) {
      const product = lines.find((l) => l.payment_type === 'product_purchase');
      requireValue(
        action === 'approved' &&
          product &&
          input.amounts[product.payment_id] === product.remaining_before &&
          order.order_status === 'Payment Held' &&
          order.selling_ad_id &&
          ['Change of plans', 'Farmer cancelled', 'Transport cancelled'].includes(request.reason),
        'Restocking requires an eligible full cancellation before pickup.',
      );
    }
    await c.execute('UPDATE refund_requests SET reviewed_at=NOW(),restock=? WHERE id=?', [!!input.restock, id]);
  }
  await c.execute('UPDATE refund_requests SET reviewer_id=?,remarks=?,status=? WHERE id=?', [
    admin,
    remarks,
    action,
    id,
  ]);
  await audit(c, id, admin, action, remarks);
}

// A successful refund changes the remaining settlement only once, even when
// the webhook arrives before the API response. Keep the original amount on Stripe.
export async function applyRefund(item: Stripe.Refund) {
  const key = item.metadata?.greenHiveLine;
  if (!key) return false;
  if ('livemode' in item && item.livemode === true) throw new HttpError(400, 'Sandbox refunds only.');
  await withTransaction(async (c) => {
    const [ref] = await rows(c, 'SELECT request_id FROM refund_transactions WHERE id=?', [Number(key)]);
    if (!ref) return; // Another sandbox deployment may share this Stripe account.
    const { lines, request, order } = await lockCase(c, ref.request_id);
    const line = lines.find((t) => t.id === Number(key));
    if (!line || line.intent_id !== item.payment_intent) return;
    requireValue(item.currency === 'lkr' && line.approved_minor === item.amount, 'Unexpected refund.', 409);
    if (line.status === 'refunded' || line.status === 'failed' || String(line.attempt) !== item.metadata?.attempt)
      return;
    requireValue(!line.refund_id || line.refund_id === item.id, 'Conflicting refund.', 409);
    const status =
      item.status === 'succeeded'
        ? 'refunded'
        : ['failed', 'canceled'].includes(item.status || '')
          ? 'failed'
          : 'processing';
    if (line.status === status && line.refund_id) return;
    await c.execute('UPDATE refund_transactions SET status=?,refund_id=?,failure_reason=? WHERE id=?', [
      status,
      item.id,
      item.failure_reason || null,
      line.id,
    ]);
    line.status = status;
    if (status === 'refunded') {
      const remaining = line.remaining_before - item.amount;
      const full = remaining === 0;
      await c.execute('UPDATE stripe_checkouts SET status=?,refund_id=? WHERE payment_id=?', [
        full ? 'refunded' : 'partially_refunded',
        item.id,
        line.payment_id,
      ]);
      await c.execute('UPDATE payments SET status=?,amount=? WHERE id=?', [
        full ? 'Refunded' : line.previous_status,
        (full ? line.remaining_before : remaining) / 100,
        line.payment_id,
      ]);
      const [job] = await rows(c, 'SELECT * FROM transport_jobs WHERE order_id=? FOR UPDATE', [order.id]);
      if (full && line.payment_type === 'product_purchase') {
        const cancel =
          order.order_status === 'Payment Held' &&
          (!job || ['Open', 'Assigned', 'Cancelled'].includes(job.status));
        await c.execute("UPDATE orders SET payment_status='Refunded', order_status=? WHERE id=?", [
          cancel ? 'Cancelled' : order.order_status,
          order.id,
        ]);
        if (cancel) {
          if (job) await c.execute("UPDATE transport_jobs SET status='Cancelled' WHERE id=?", [job.id]);
          if (request.restock && order.selling_ad_id) {
            await c.execute(
              "UPDATE selling_ads SET quantity_available=quantity_available+?,status='active' WHERE id=? AND status IN ('active','sold_out')",
              [order.quantity, order.selling_ad_id],
            );
          }
        }
      }
      if (
        full &&
        line.payment_type === 'transport_fee' &&
        job?.status === 'Assigned' &&
        order.order_status === 'Payment Held'
      ) {
        await c.execute("UPDATE transport_offers SET status='Declined' WHERE job_id=? AND status='Accepted'", [
          job.id,
        ]);
        await c.execute("UPDATE transport_jobs SET status='Open',transporter_id=NULL,fee=0 WHERE id=?", [job.id]);
      }
    }
    const overall = lines.some((t) => t.status === 'failed')
      ? 'failed'
      : lines.some((t) => ['approved', 'processing'].includes(t.status))
        ? 'processing'
        : lines.every((t) => t.approved_minor === t.remaining_before)
          ? 'refunded'
          : 'partially_refunded';
    await c.execute('UPDATE refund_requests SET status=? WHERE id=?', [overall, request.id]);
    await audit(
      c,
      request.id,
      null,
      overall,
      line.payment_type.replace('_', ' ') + ' · LKR ' + (item.amount / 100).toFixed(2) + ' · ' + status,
    );
  });
  return true;
}

// Stripe network calls run outside SQL transactions. A retry of an uncertain
// response reuses the same key; only a confirmed failed refund gets a new attempt.
async function sendApproved(id: number, retryBy?: number) {
  const work = await withTransaction(async (c) => {
    const { lines, request } = await lockCase(c, id);
    requireValue(
      ['failed', 'approved', 'processing'].includes(request.status),
      'No refund is awaiting processing.',
      409,
    );
    const pending = lines.filter((t) => ['approved', 'processing', 'failed'].includes(t.status));
    for (const t of pending) {
      if (t.status === 'failed') {
        requireValue(retryBy && t.refund_id, 'Check the previous refund before retrying.', 409);
        await c.execute("INSERT INTO refund_events (request_id,actor_id,action,note) VALUES (?,?,'retry',?)", [
          id,
          retryBy,
          'Previous attempt ' + t.refund_id + ' ' + (t.failure_reason || 'failed'),
        ]);
        t.attempt++;
        t.refund_id = null;
        await c.execute(
          "UPDATE refund_transactions SET status='approved',attempt=attempt+1,attempt_at=NOW(),refund_id=NULL,failure_reason=NULL WHERE id=?",
          [t.id],
        );
      }
    }
    if (retryBy)
      await c.execute("INSERT INTO refund_events (request_id,actor_id,action) VALUES (?,?,'status_check')", [
        id,
        retryBy,
      ]);
    return pending;
  });
  const outcomes = await Promise.allSettled(
    work.map(async (t) => {
      const stripe = sandbox();
      const metadata = { greenHiveLine: String(t.id), attempt: String(t.attempt) };
      let item: Stripe.Refund | undefined;
      if (t.refund_id) item = await stripe.refunds.retrieve(t.refund_id);
      else {
        if (retryBy) {
          const prior = await stripe.refunds.list({ payment_intent: t.intent_id, limit: 100 });
          item = prior.data.find(
            (r) =>
              r.metadata?.greenHiveLine === metadata.greenHiveLine && r.metadata?.attempt === metadata.attempt,
          );
          requireValue(item || !prior.has_more, 'Check Stripe refund history before retrying.', 409);
        }
        item ??= await stripe.refunds.create(
          { payment_intent: t.intent_id, amount: t.approved_minor, metadata },
          { idempotencyKey: 'gh-refund-' + t.intent_id + '-' + t.id + '-' + t.attempt },
        );
      }
      await applyRefund(item);
    }),
  );
  if (outcomes.some((o) => o.status === 'rejected'))
    throw new HttpError(503, 'Decision saved. Check Stripe status again before retrying.');
  return { id };
}

export const exceptionalRefund = endpoint(async (req) => {
  const remarks = note(req.body?.remarks);
  requireValue(req.body?.confirmed === true, 'Confirm the exceptional refund.');
  const id = await withTransaction(async (c) => {
    const [p] = await rows(c, 'SELECT payment_id,order_id FROM stripe_checkouts WHERE id=?', [req.params.id]);
    requireValue(p?.payment_id, 'No associated order payment.', 409);
    const amountMinor = req.body.amountMinor;
    const id = await createCase(
      c,
      req.user,
      p.order_id,
      { description: remarks, lines: [{ paymentId: p.payment_id, amountMinor }] },
      true,
    );
    await decide(c, id, req.user.id, { action: 'approved', remarks, amounts: { [p.payment_id]: amountMinor } });
    return id;
  });
  return sendApproved(id);
});

async function listCases(c: Conn, actor: Actor, orderId?: number) {
  const admin = actor.role === 'admin';
  const seller = actor.role === 'seller';
  const where = admin
    ? '1=1'
    : seller
      ? 'r.seller_id=? AND r.order_id=?'
      : 'EXISTS (SELECT 1 FROM refund_transactions a WHERE a.request_id=r.id AND a.payee_id=?)';
  const cases = await rows(
    c,
    `SELECT r.*,o.order_code,o.product_name,o.quantity,u.name AS customer,
    TIMESTAMPDIFF(HOUR,r.created_at,NOW()) AS age_hours
    FROM refund_requests r JOIN orders o ON o.id=r.order_id JOIN users u ON u.id=r.seller_id
    WHERE ${where} ORDER BY r.id DESC`,
    admin ? [] : seller ? [actor.id, orderId] : [actor.id],
  );
  if (!cases.length) return [];
  const ids = cases.map((r) => r.id);
  const lines = await rows(
    c,
    `SELECT t.*,p.payment_type,p.tx_code,u.name AS recipient,s.amount_minor AS original_minor
    FROM refund_transactions t JOIN payments p ON p.id=t.payment_id JOIN users u ON u.id=t.payee_id
    JOIN stripe_checkouts s ON s.payment_id=p.id WHERE t.request_id IN (?) ${admin || seller ? '' : 'AND t.payee_id=?'}`,
    admin || seller ? [ids] : [ids, actor.id],
  );
  const evidence = await rows(c, 'SELECT id,request_id,user_id FROM refund_evidence WHERE request_id IN (?)', [
    ids,
  ]);
  const events = admin
    ? await rows(c, 'SELECT * FROM refund_events WHERE request_id IN (?) ORDER BY id', [ids])
    : [];
  return cases.map((r) => ({
    ...r,
    lines: lines.filter((t) => t.request_id === r.id),
    evidence: evidence.filter(
      (e) => e.request_id === r.id && (admin || seller || e.user_id === actor.id || e.user_id === r.seller_id),
    ),
    events: events.filter((e) => e.request_id === r.id),
  }));
}

const router = Router();
const evidence = endpoint(async (req) =>
  withTransaction(async (c) => {
    const [image] = await rows(
      c,
      `SELECT e.photo FROM refund_evidence e JOIN refund_requests r ON r.id=e.request_id
    WHERE e.id=? AND (?='admin' OR r.seller_id=? OR ((e.user_id=? OR e.user_id=r.seller_id)
    AND EXISTS (SELECT 1 FROM refund_transactions t WHERE t.request_id=r.id AND t.payee_id=?)))`,
      [Number(req.params.id), req.user.role, req.user.id, req.user.id, req.user.id],
    );
    requireValue(image, 'Photo unavailable.', 404);
    return image.photo;
  }),
);
router.use('/admin', verifyAdmin);
router.get(
  '/admin/count',
  endpoint(async () => {
    const [counts] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS open_count FROM refund_requests WHERE status NOT IN ('refunded','partially_refunded','rejected')",
    );
    return Number(counts[0].open_count);
  }),
);
router.get(
  '/admin',
  endpoint(async (req) => withTransaction((c) => listCases(c, req.user))),
);
router.get('/admin/photos/:id', evidence);
router.post(
  '/admin/:id',
  endpoint(async (req) => {
    const id = Number(req.params.id);
    if (req.body?.action === 'sync') return sendApproved(id, req.user.id);
    await withTransaction((c) => decide(c, id, req.user.id, req.body ?? {}));
    return req.body.action === 'approved' ? sendApproved(id) : { id };
  }),
);

router.use(requireMarketplaceRoles(['seller', 'farmer', 'transporter']));
router.get('/photos/:id', evidence);
router.get(
  '/',
  endpoint(async (req) =>
    withTransaction(async (c) => {
      const orderId = Number(req.query.orderId);
      let options: object[] = [];
      if (req.user.role === 'seller') {
        const { payments } = await orderPayments(c, orderId, req.user.id);
        options = payments
          .filter((p) => !p.expired)
          .map((p) => ({ id: p.id, type: p.payment_type, balance: Number(p.balance) }));
      }
      return { options, reasons, requests: await listCases(c, req.user, orderId) };
    }),
  ),
);
router.post(
  '/',
  endpoint(async (req) =>
    withTransaction(async (c) => {
      requireValue(req.user.role === 'seller', 'Only the buyer can request a refund.', 403);
      const id = await createCase(c, req.user, Number(req.body?.orderId), req.body);
      return { id };
    }),
  ),
);
router.post(
  '/:id/reply',
  endpoint(async (req) =>
    withTransaction(async (c) => {
      const id = Number(req.params.id);
      const { request, lines } = await lockCase(c, id);
      const { position, message, photos: images } = req.body ?? {};
      const buyer = request.seller_id === req.user.id;
      const own = lines.find((t) => t.payee_id === req.user.id);
      requireValue(own || buyer, 'Not your request.', 403);
      requireValue(reviewable.includes(request.status), 'Review closed.', 409);
      const text = note(message);
      if (buyer) {
        requireValue(request.status === 'awaiting_response', 'No further evidence requested.', 409);
        await c.execute(
          "UPDATE refund_requests SET description=CONCAT(description,?),status='under_review' WHERE id=?",
          ['\nFollow-up: ' + text, id],
        );
      } else {
        requireValue(
          own && ['agree', 'disagree'].includes(position) && !own.response,
          'Choose an answer or check your prior response.',
        );
        await c.execute('UPDATE refund_transactions SET response=?,position_taken=? WHERE id=?', [
          text,
          position,
          own.id,
        ]);
      }
      await photos(c, id, req.user.id, images);
      await audit(c, id, req.user.id, 'response_received', text);
      return { id };
    }),
  ),
);
export default router;
