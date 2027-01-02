import { Request, Response } from 'express';
import { PoolConnection } from 'mysql2/promise';
import { pool } from '../config/db';
import { EMAIL_VALIDATION_MESSAGE, isValidEmail, verifyEmailOtpToken } from '../utils/authHelpers';
import { ensureTransportLocationColumns, geocodeAddress } from '../utils/locationUtils';

/**
 * Retail Seller module. The server owns the workflow rules (ordering, requirements,
 * transporter selection and milestone payments) and every mutation answers with the
 * seller's full, freshly read state so the mobile app never drifts from the database.
 */

export interface SellerRequest extends Request {
  sellerId?: number;
}

type Row = Record<string, any>;

const NOTIFICATION_CATEGORIES = ['orders', 'payments', 'transportation', 'fulfillment', 'promotions', 'security'] as const;
type Category = (typeof NOTIFICATION_CATEGORIES)[number];

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const num = (value: unknown): number => Number(value ?? 0);
const iso = (value: unknown): string => (value ? new Date(value as string).toISOString() : new Date().toISOString());
const dateOnly = (value: unknown): string => iso(value).slice(0, 10);
const lkr = (amount: number): string => `Rs. ${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

// The database stores "Grains"; the app shows "Grains & Rice"
const toAppCategory = (category: string): string => (category === 'Grains' ? 'Grains & Rice' : category);
const toDbCategory = (category: string): string => (category === 'Grains & Rice' ? 'Grains' : category);
const EMOJI: Record<string, string> = { Vegetables: '🥬', Fruits: '🍌', Grains: '🌾', Spices: '🌶️' };
const emojiFor = (category: string): string => EMOJI[category] ?? '📦';

const stripHash = (code: string): string => String(code).replace(/^#/, '');

async function nextCode(conn: PoolConnection, table: string, column: string, prefix: string, start: number) {
  const [rows] = await conn.query(`SELECT ${column} AS code FROM ${table}`);
  const highest = (rows as Row[]).reduce((max, row) => {
    const value = Number(stripHash(row.code).replace(prefix, ''));
    return Number.isFinite(value) ? Math.max(max, value) : max;
  }, start);
  return `#${prefix}${highest + 1}`;
}

async function notify(
  conn: PoolConnection,
  sellerId: number,
  category: Category,
  title: string,
  message: string,
  link?: { screen: string; id: number },
) {
  await conn.query(`INSERT IGNORE INTO seller_notification_settings (seller_id) VALUES (?)`, [sellerId]);
  const [settings] = await conn.query(`SELECT ${category} AS enabled FROM seller_notification_settings WHERE seller_id = ?`, [sellerId]);
  if (!(settings as Row[])[0]?.enabled) return;
  await conn.query(
    `INSERT INTO seller_notifications (seller_id, category, title, message, link_screen, link_id) VALUES (?, ?, ?, ?, ?, ?)`,
    [sellerId, category, title, message, link?.screen ?? null, link?.id ?? null],
  );
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const ORDER_STATUS: Record<string, string> = {
  Pending: 'CREATED',
  'Payment Held': 'PAYMENT_HELD',
  'In Transit': 'PICKED_UP',
  Completed: 'COMPLETED',
  Cancelled: 'CANCELLED',
};
const JOB_STATUS: Record<string, string> = {
  Open: 'OPEN_FOR_BIDS',
  Assigned: 'TRANSPORTER_ASSIGNED',
  'In Transit': 'GOODS_PICKED_UP',
  Delivered: 'GOODS_DELIVERED',
  Cancelled: 'OPEN_FOR_BIDS',
};
const OFFER_STATUS: Record<string, string> = {
  Submitted: 'PENDING',
  'Under Review': 'PENDING',
  Accepted: 'ACCEPTED',
  Declined: 'REJECTED',
};

const farmerSummary = (row: Row) => ({
  id: num(row.farmer_id),
  name: row.farmer_name ?? 'Farmer',
  location: row.farmer_location ?? '',
  rating: num(row.farmer_rating),
  isVerified: Boolean(row.farmer_verified),
  avatarUri: row.farmer_avatar_url || undefined,
});

async function buildState(sellerId: number) {
  const [userRows] = await pool.query(`SELECT * FROM users WHERE id = ? AND role = 'seller'`, [sellerId]);
  const user = (userRows as Row[])[0];
  if (!user) throw new HttpError(404, 'Seller account not found.');
  const [profileRows] = await pool.query(`SELECT * FROM seller_profiles WHERE seller_id = ?`, [sellerId]);
  const extra = (profileRows as Row[])[0] ?? {};

  const FARMER_COLS = `u.name AS farmer_name, u.location AS farmer_location, u.verified AS farmer_verified,
    COALESCE(fp.rating, 0) AS farmer_rating, COALESCE(fp.farm_location, u.location, '') AS farm_address,
    fp.avatar_url AS farmer_avatar_url`;
  const FARMER_JOIN = `LEFT JOIN users u ON u.id = %ID% LEFT JOIN farmer_profiles fp ON fp.user_id = u.id`;

  // Marketplace
  const [adRows] = await pool.query(
    `SELECT a.id, a.farmer_id, a.title, a.category, a.quantity_available, a.price_per_kg, a.location,
            a.description, a.created_at, a.valid_until, a.status,
            CASE WHEN a.image_url LIKE 'data:image/%' THEN CONCAT('/farmer/products/', a.id, '/image?v=', UNIX_TIMESTAMP(a.updated_at)) ELSE a.image_url END AS image_url, ${FARMER_COLS}
     FROM selling_ads a ${FARMER_JOIN.replace('%ID%', 'a.farmer_id')}
     WHERE a.status IN ('active', 'sold_out') ORDER BY a.created_at DESC`,
  );
  const products = (adRows as Row[]).map((r) => ({
    id: r.id,
    farmerId: r.farmer_id,
    farmer: farmerSummary(r),
    productName: r.title,
    category: toAppCategory(r.category),
    quantityAvailableKg: num(r.quantity_available),
    unitPriceLkr: num(r.price_per_kg),
    location: r.location,
    pickupAddress: r.location || r.farm_address,
    description: r.description ?? '',
    availabilityStartDate: dateOnly(r.created_at),
    availabilityEndDate: r.valid_until ? dateOnly(r.valid_until) : dateOnly(r.created_at),
    status: r.status === 'active' && num(r.quantity_available) > 0 ? 'ACTIVE' : 'SOLD_OUT',
    emoji: emojiFor(r.category),
    imageUrl: r.image_url || undefined,
  }));

  // Orders, jobs and payments
  const [orderRows] = await pool.query(
    `SELECT o.*, ${FARMER_COLS}, fp.farm_name, u.phone AS farmer_phone,
            a.location AS ad_location, CASE WHEN a.image_url LIKE 'data:image/%' THEN CONCAT('/farmer/products/', a.id, '/image?v=', UNIX_TIMESTAMP(a.updated_at)) ELSE a.image_url END AS ad_image, a.category AS ad_category
     FROM orders o
     ${FARMER_JOIN.replace('%ID%', 'o.farmer_id')}
     LEFT JOIN selling_ads a ON a.id = o.selling_ad_id
     WHERE o.seller_id = ? ORDER BY o.created_at DESC, o.id DESC`,
    [sellerId],
  );
  const orderIds = (orderRows as Row[]).map((o) => o.id);
  const inList = orderIds.length ? orderIds : [0];
  const [jobRows] = await pool.query(`SELECT * FROM transport_jobs WHERE order_id IN (?) AND status <> 'Cancelled' ORDER BY id DESC`, [inList]);
  const jobs = jobRows as Row[];
  const jobIds = jobs.map((j) => j.id);
  const [offerRows] = await pool.query(
    `SELECT t.*, u.name AS transporter_name, u.phone AS transporter_phone,
            COALESCE(tp.vehicle_type, '') AS vehicle, COALESCE(tp.rating, 0) AS rating
     FROM transport_offers t
     LEFT JOIN users u ON u.id = t.transporter_id
     LEFT JOIN transporter_profiles tp ON tp.user_id = t.transporter_id
     WHERE t.job_id IN (?) ORDER BY t.created_at ASC, t.id ASC`,
    [jobIds.length ? jobIds : [0]],
  ).catch(async () => {
    // transporter_profiles layout differs between environments; fall back to the user row only
    return pool.query(
      `SELECT t.*, u.name AS transporter_name, u.phone AS transporter_phone, '' AS vehicle, 5 AS rating
       FROM transport_offers t LEFT JOIN users u ON u.id = t.transporter_id
       WHERE t.job_id IN (?) ORDER BY t.created_at ASC, t.id ASC`,
      [jobIds.length ? jobIds : [0]],
    );
  });
  // Refunds can change p.amount and a job can be reassigned. Keep the original
  // charge, payee and route tied to each successful checkout.
  const [paymentRows] = await pool.query(
    `SELECT p.*, s.amount_minor, u.name AS payee_name, u.phone AS payee_phone,
            j.job_code, j.pickup_location, j.drop_location
     FROM payments p
     LEFT JOIN stripe_checkouts s ON s.payment_id = p.id AND s.order_id = p.order_id
       AND s.seller_id = p.payer_id AND s.payee_id = p.payee_id
       AND s.status IN ('paid', 'partially_refunded', 'refunded')
     LEFT JOIN users u ON u.id = p.payee_id
     LEFT JOIN transport_jobs j ON j.order_id = p.order_id AND s.resource_key = CONCAT('job:', j.id)
     WHERE p.order_id IN (?) AND p.payer_id = ? ORDER BY p.id DESC`,
    [inList, sellerId],
  );
  const payments = paymentRows as Row[];

  const jobByOrder = new Map<number, Row>(jobs.map((j) => [j.order_id, j]));
  const orders = (orderRows as Row[]).map((o) => {
    const job = jobByOrder.get(o.id);
    const transported = Boolean(job) || o.delivery_method === 'TRANSPORTATION';
    let status = ORDER_STATUS[o.order_status] ?? 'CREATED';
    if (job?.status === 'Delivered' && (status === 'PICKED_UP' || (status === 'COMPLETED' && o.payment_status === 'Held by Green Hive'))) status = 'DELIVERED';
    const productPaid = o.payment_status === 'Held by Green Hive' ? 'HELD' :
      o.payment_status === 'Refunded' ? 'REFUNDED' : o.payment_status === 'Completed' ? 'RELEASED' : 'PENDING';
    const orderPayments = payments.filter(p => p.order_id === o.id);
    const feePayment = orderPayments.find(p => p.payment_type === 'transport_fee');
    const invoices = orderPayments.filter(p => p.amount_minor != null).map(p => ({
      transaction: stripHash(p.tx_code),
      kind: p.payment_type === 'transport_fee' ? 'transport' : 'product',
      paidAt: iso(p.held_at),
      paidMinor: num(p.amount_minor),
      refundedMinor: p.status === 'Refunded' ? num(p.amount_minor) : num(p.amount_minor) - Math.round(num(p.amount) * 100),
      status: p.status,
      payeeName: p.payee_name,
      payeePhone: p.payee_phone || undefined,
      jobNumber: p.job_code ? stripHash(p.job_code) : undefined,
      pickup: p.pickup_location || undefined,
      destination: p.drop_location || undefined,
    }));
    const assigned = job && job.transporter_id && ['Assigned', 'In Transit', 'Delivered'].includes(job.status);
    let transportPayment = 'NOT_REQUIRED';
    if (transported) {
      if (feePayment?.status === 'Refunded') transportPayment = 'REFUNDED';
      else if (status === 'COMPLETED' || feePayment?.status === 'Released') transportPayment = 'RELEASED';
      else if (feePayment || assigned) transportPayment = 'HELD';
      else transportPayment = 'PENDING';
    }
    return {
      id: o.id,
      orderNumber: stripHash(o.order_code),
      sellerId,
      farmerId: o.farmer_id,
      productName: o.product_name,
      quantityKg: num(o.quantity),
      productPricePerKg: num(o.unit_price),
      totalProductAmount: num(o.total_amount),
      productSettlementAmount: num(orderPayments.find(p => p.payment_type === 'product_purchase')?.amount ?? o.total_amount),
      invoices,
      farmName: invoices.length ? o.farm_name || undefined : undefined,
      farmerPhone: invoices.length ? o.farmer_phone || undefined : undefined,
      deliveryMethod: transported ? 'TRANSPORTATION' : 'SELF_PICKUP',
      status,
      farmer: farmerSummary(o),
      pickupAddress: o.ad_location || o.farm_address || '',
      emoji: emojiFor(o.ad_category ?? 'Vegetables'),
      imageUrl: o.ad_image || undefined,
      productPaymentStatus: productPaid,
      transportPaymentStatus: transportPayment,
      transportCost: assigned ? num(job!.fee) : undefined,
      transportSettlementAmount: feePayment ? num(feePayment.amount) : undefined,
      transportJobId: job?.id,
      refundHold: orderPayments.some(p => p.status === 'Disputed'),
      requirementId: o.requirement_id ?? undefined,
      createdAt: iso(o.created_at),
      completedAt: status === 'COMPLETED' && job?.delivery_timestamp && !Number.isNaN(Date.parse(job.delivery_timestamp))
        ? iso(job.delivery_timestamp)
        : undefined,
    };
  });

  const orderById = new Map(orders.map((o) => [o.id, o]));
  const transportJobs = jobs.map((j) => {
    const order = orderById.get(j.order_id)!;
    const when = new Date(j.scheduled_date ?? Date.now());
    const offers = (offerRows as Row[])
      .filter((t) => t.job_id === j.id)
      .map((t) => ({
        id: t.id,
        jobId: j.id,
        transporterId: t.transporter_id,
        transporter: {
          id: t.transporter_id,
          name: t.transporter_name ?? 'Transporter',
          phone: t.transporter_phone || undefined,
          vehicle: t.vehicle || 'Vehicle on request',
          rating: num(t.rating),
          completedJobs: 0,
        },
        proposedCost: num(t.quote_price),
        estimatedDeliveryTime: t.estimated_delivery ?? '',
        status: OFFER_STATUS[t.status] ?? 'PENDING',
        submittedAt: iso(t.created_at),
      }));
    const assigned = j.transporter_id && ['Assigned', 'In Transit', 'Delivered'].includes(j.status);
    return {
      id: j.id,
      jobNumber: stripHash(j.job_code),
      orderId: j.order_id,
      productName: order.productName,
      pickupLocation: j.pickup_location,
      deliveryLocation: j.drop_location,
      quantityKg: order.quantityKg,
      requiredDate: dateOnly(when),
      requiredTime: when.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'UTC' }),
      assignedTransporterId: assigned ? j.transporter_id : undefined,
      agreedTransportCost: assigned ? num(j.fee) : undefined,
      status: JOB_STATUS[j.status] ?? 'OPEN_FOR_BIDS',
      offers,
    };
  });

  // Requirements and the farmers' responses
  const [reqRows] = await pool.query(`SELECT * FROM requirement_ads WHERE seller_id = ? ORDER BY created_at DESC, id DESC`, [sellerId]);
  const requirements = (reqRows as Row[]).map((r) => ({
    id: r.id,
    sellerId,
    productName: r.title,
    category: toAppCategory(r.category),
    quantityNeededKg: num(r.quantity_required),
    maxBudgetPerKg: num(r.target_price_per_kg),
    deliveryMethod: r.delivery_method ?? undefined,
    deliveryLocation: r.location,
    description: r.description ?? '',
    deadlineDate: dateOnly(r.deadline),
    status: r.status === 'fulfilled' ? 'FULFILLED' : r.status === 'cancelled' ? 'EXPIRED' : 'OPEN',
    createdAt: iso(r.created_at),
  }));
  const reqIds = requirements.map((r) => r.id);
  const [frRows] = await pool.query(
    `SELECT f.*, ${FARMER_COLS} FROM fulfillment_requests f
     ${FARMER_JOIN.replace('%ID%', 'f.farmer_id')}
     WHERE f.requirement_id IN (?) ORDER BY f.created_at DESC, f.id DESC`,
    [reqIds.length ? reqIds : [0]],
  );
  const fulfillmentRequests = (frRows as Row[]).map((f) => ({
    id: f.id,
    requirementId: f.requirement_id,
    farmerId: f.farmer_id,
    farmer: farmerSummary(f),
    offeredQuantityKg: num(f.offered_quantity_kg),
    offeredPricePerKg: num(f.offered_price_per_kg),
    notes: f.notes ?? undefined,
    status: f.status,
    pickupAddress: f.farm_address || f.farmer_location || '',
    submittedAt: iso(f.created_at),
  }));

  // Notifications
  await pool.query(`INSERT IGNORE INTO seller_notification_settings (seller_id) VALUES (?)`, [sellerId]);
  const [noteRows] = await pool.query(`SELECT * FROM seller_notifications WHERE seller_id = ? ORDER BY created_at DESC, id DESC LIMIT 100`, [sellerId]);
  const linkKey: Record<string, string> = { OrderDetail: 'orderId', TransportJobDetail: 'jobId', RequirementDetail: 'requirementId' };
  const notifications = (noteRows as Row[]).map((n) => ({
    id: n.id,
    category: n.category,
    title: n.title,
    message: n.message,
    createdAt: iso(n.created_at),
    isRead: Boolean(n.is_read),
    link: n.link_screen && linkKey[n.link_screen] ? { screen: n.link_screen, [linkKey[n.link_screen]]: n.link_id } : undefined,
  }));
  const [settingRows] = await pool.query(`SELECT * FROM seller_notification_settings WHERE seller_id = ?`, [sellerId]);
  const notificationSettings = Object.fromEntries(
    NOTIFICATION_CATEGORIES.map((c) => [c, Boolean((settingRows as Row[])[0]?.[c])]),
  );

  return {
    profile: {
      id: user.id,
      name: user.name,
      businessName: extra.business_name || user.name,
      email: user.email,
      phone: user.phone ?? '',
      location: user.location ?? '',
      address: extra.address || user.location || '',
      isVerified: Boolean(user.verified),
      rating: 5,
      avatarUri: extra.avatar_url || undefined,
    },
    products,
    orders,
    requirements,
    fulfillmentRequests,
    transportJobs,
    notifications,
    notificationSettings,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export async function withTransaction<T>(work: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

const handler =
  (action: (req: SellerRequest) => Promise<Record<string, unknown> | void>) =>
  async (req: SellerRequest, res: Response) => {
    try {
      const extra = (await action(req)) ?? {};
      res.json({ success: true, data: { ...extra, state: await buildState(req.sellerId!) } });
    } catch (error) {
      if (error instanceof HttpError) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      console.error('Seller API error:', error);
      res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
    }
  };

const getOwnOrder = async (conn: PoolConnection, sellerId: number, orderId: number) => {
  const [rows] = await conn.query(`SELECT * FROM orders WHERE id = ? AND seller_id = ? FOR UPDATE`, [orderId, sellerId]);
  const order = (rows as Row[])[0];
  if (!order) throw new HttpError(404, 'Order not found.');
  return order;
};

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export const getState = handler(async () => undefined);

export const updateProfile = handler(async (req) => {
  const { phone, email, location, avatarUri, emailVerificationToken } = req.body ?? {};
  const normalizedEmail = email !== undefined ? String(email).trim().toLowerCase() : undefined;
  if (normalizedEmail !== undefined && (!isValidEmail(normalizedEmail) || normalizedEmail.length > 150)) {
    throw new HttpError(400, EMAIL_VALIDATION_MESSAGE);
  }
  const sellerId = req.sellerId!;
  if (normalizedEmail !== undefined) {
    const [rows] = await pool.query(`SELECT email FROM users WHERE id = ? LIMIT 1`, [sellerId]);
    const currentEmail = typeof (rows as Row[])[0]?.email === 'string'
      ? String((rows as Row[])[0].email).trim().toLowerCase()
      : '';
    if (normalizedEmail !== currentEmail) {
      const otpOk = await verifyEmailOtpToken(normalizedEmail, emailVerificationToken);
      if (!otpOk) {
        throw new HttpError(400, 'Please verify your new email address with the OTP before saving changes.');
      }
    }
  }
  try {
    await withTransaction(async (conn) => {
      if (phone !== undefined || normalizedEmail !== undefined || location !== undefined) {
        await conn.query(
          `UPDATE users SET phone = COALESCE(?, phone), email = COALESCE(?, email), location = COALESCE(?, location) WHERE id = ?`,
          [phone ?? null, normalizedEmail ?? null, location ?? null, sellerId],
        );
      }
      if (avatarUri !== undefined) {
        await conn.query(
          `INSERT INTO seller_profiles (seller_id, avatar_url) VALUES (?, ?) ON DUPLICATE KEY UPDATE avatar_url = VALUES(avatar_url)`,
          [sellerId, avatarUri],
        );
      }
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
      throw new HttpError(409, 'An account already exists for this email.');
    }
    throw error;
  }
});

export const createRequirement = handler(async (req) => {
  const b = req.body ?? {};
  const productName = String(b.productName ?? '').trim();
  const quantity = Number(b.quantityNeededKg);
  const budget = Number(b.maxBudgetPerKg);
  // Requests from older clients have an address but choose a method at checkout.
  const method = b.deliveryMethod === undefined ? null : b.deliveryMethod;
  if (b.deliveryMethod !== undefined && method !== 'SELF_PICKUP' && method !== 'TRANSPORTATION') {
    throw new HttpError(400, 'Choose self pickup or a transporter.');
  }
  const location = method === 'SELF_PICKUP' ? '' : String(b.deliveryLocation ?? '').trim();
  if (!productName) throw new HttpError(400, 'Enter the product you need.');
  if (!(quantity > 0)) throw new HttpError(400, 'Enter the quantity you need.');
  if (!(budget > 0)) throw new HttpError(400, 'Enter your maximum price per kg.');
  if (method !== 'SELF_PICKUP' && (location.length < 5 || location.length > 150)) {
    throw new HttpError(400, 'Enter a delivery address between 5 and 150 characters.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.deadlineDate ?? ''))) throw new HttpError(400, 'Enter a valid deadline date.');

  const [result] = await pool.query(
    `INSERT INTO requirement_ads (seller_id, title, category, target_price_per_kg, quantity_required, unit, location, delivery_method, deadline, description, status)
     VALUES (?, ?, ?, ?, ?, 'kg', ?, ?, ?, ?, 'active')`,
    [req.sellerId, productName, toDbCategory(String(b.category ?? 'Vegetables')), budget, quantity, location, method, b.deadlineDate, String(b.description ?? '').trim()],
  );
  return { requirementId: (result as any).insertId };
});

export const rejectFulfillmentRequest = handler(async (req) => {
  const id = Number(req.params.id);
  const [result] = await pool.query(
    `UPDATE fulfillment_requests f JOIN requirement_ads r ON r.id = f.requirement_id
     SET f.status = 'REJECTED' WHERE f.id = ? AND r.seller_id = ? AND f.status = 'PENDING'`,
    [id, req.sellerId],
  );
  if (!(result as any).affectedRows) throw new HttpError(409, 'Only pending fulfillment requests can be rejected.');
});

type PaidQuote = { amount: number; resource: string; payee: number };

export function makeQuote(resource: string, quantity: number, price: string, payee: number, available?: number) {
  if (!/^\d+(\.\d{1,2})?$/.test(String(quantity)) || !/^\d+(\.\d{1,2})?$/.test(String(price))) {
    throw new HttpError(400, 'Use a positive quantity with at most two decimal places.');
  }
  const cents = (n: string) => BigInt(n.split('.')[0] + (n.split('.')[1] || '').padEnd(2, '0'));
  const amount = Number((cents(String(quantity)) * cents(String(price)) + 50n) / 100n);
  if (amount < 1 || amount > 99999999) throw new HttpError(400, 'Amount outside payment limits.');
  return { amount, resource, quantity, payee, available };
}

function checkQuote(current: PaidQuote, paid: PaidQuote) {
  if (current.amount !== paid.amount || current.resource !== paid.resource || current.payee !== paid.payee) {
    throw new HttpError(409, 'The price or recipient changed during checkout.');
  }
}

export async function productCheckout(conn: PoolConnection, sellerId: number, body: Row, paid?: PaidQuote) {
  const { source, deliveryMethod, transport } = body;
  if (deliveryMethod !== 'SELF_PICKUP' && deliveryMethod !== 'TRANSPORTATION') {
    throw new HttpError(400, 'Choose a delivery method.');
  }
  if (deliveryMethod === 'TRANSPORTATION' && !String(transport?.deliveryLocation ?? '').trim()) {
    throw new HttpError(400, 'A delivery location is required when transportation is requested.');
  }

  let line: { farmerId: number; productName: string; quantityKg: number; pricePerKg: number; adId: number | null; requirementId: number | null; pickup: string };

  if (source?.kind === 'product') {
    const quantityKg = Number(source.quantityKg);
    const [rows] = await conn.query(
      `SELECT a.id, a.status, a.quantity_available, a.price_per_kg, a.farmer_id, a.title, a.location AS pickup FROM selling_ads a
       WHERE a.id = ? FOR UPDATE`,
      [Number(source.productId)],
    );
    const ad = (rows as Row[])[0];
    if (!ad || ad.status !== 'active' || num(ad.quantity_available) <= 0) throw new HttpError(409, 'This product is no longer available.');
    if (!Number.isFinite(quantityKg) || quantityKg <= 0) throw new HttpError(400, 'Enter a quantity greater than zero.');
    if (quantityKg > num(ad.quantity_available)) {
      throw new HttpError(409, `Only ${num(ad.quantity_available)} kg available from this farmer.`);
    }
    const quote = makeQuote('product:' + ad.id, quantityKg, ad.price_per_kg, ad.farmer_id, num(ad.quantity_available));
    if (!paid) return quote;
    checkQuote(quote, paid);
    const remaining = Number((num(ad.quantity_available) - quantityKg).toFixed(2));
    await conn.query(`UPDATE selling_ads SET quantity_available = ?, status = ? WHERE id = ?`, [remaining, remaining === 0 ? 'sold_out' : 'active', ad.id]);
    line = { farmerId: ad.farmer_id, productName: ad.title, quantityKg, pricePerKg: num(ad.price_per_kg), adId: ad.id, requirementId: null, pickup: ad.pickup };
  } else if (source?.kind === 'fulfillment') {
    const [rows] = await conn.query(
      `SELECT f.*, r.title, r.status AS req_status, r.deadline, r.delivery_method,
              COALESCE(NULLIF(TRIM(fp.farm_location), ''), TRIM(u.location), '') AS pickup
       FROM fulfillment_requests f JOIN requirement_ads r ON r.id = f.requirement_id
       LEFT JOIN users u ON u.id = f.farmer_id LEFT JOIN farmer_profiles fp ON fp.user_id = f.farmer_id
       WHERE f.id = ? AND r.seller_id = ? FOR UPDATE`,
      [Number(source.requestId), sellerId],
    );
    const fr = (rows as Row[])[0];
    if (!fr || fr.status !== 'PENDING') throw new HttpError(409, 'This fulfillment request is no longer available.');
    if (fr.req_status !== 'active' || dateOnly(fr.deadline) < new Date().toISOString().slice(0, 10)) {
      throw new HttpError(409, 'This requirement is no longer open.');
    }
    if (fr.delivery_method && fr.delivery_method !== deliveryMethod) {
      throw new HttpError(409, 'The delivery method must match the posted requirement. Refresh checkout.');
    }
    if (deliveryMethod === 'TRANSPORTATION' && !fr.pickup) {
      throw new HttpError(409, 'Ask the farmer to add a pickup location before paying for this order.');
    }
    const quote = makeQuote('requirement:' + fr.requirement_id, num(fr.offered_quantity_kg), fr.offered_price_per_kg, fr.farmer_id);
    if (!paid) return quote;
    checkQuote(quote, paid);
    await conn.query(`UPDATE fulfillment_requests SET status = 'ACCEPTED' WHERE id = ?`, [fr.id]);
    await conn.query(`UPDATE fulfillment_requests SET status = 'REJECTED' WHERE requirement_id = ? AND id <> ? AND status = 'PENDING'`, [fr.requirement_id, fr.id]);
    await conn.query(`UPDATE requirement_ads SET status = 'fulfilled' WHERE id = ?`, [fr.requirement_id]);
    line = { farmerId: fr.farmer_id, productName: fr.title, quantityKg: num(fr.offered_quantity_kg), pricePerKg: num(fr.offered_price_per_kg), adId: null, requirementId: fr.requirement_id, pickup: fr.pickup };
  } else {
    throw new HttpError(400, 'Choose what to order.');
  }

  const total = paid.amount / 100;
  const orderCode = await nextCode(conn, 'orders', 'order_code', 'GH-', 2000);
  const [orderResult] = await conn.query(
    `INSERT INTO orders (order_code, selling_ad_id, seller_id, farmer_id, product_name, quantity, unit_price, total_amount, order_status, payment_status, delivery_method, requirement_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Payment Held', 'Held by Green Hive', ?, ?)`,
    [orderCode, line.adId, sellerId, line.farmerId, line.productName, line.quantityKg, line.pricePerKg, total, deliveryMethod, line.requirementId],
  );
  const newOrderId = (orderResult as any).insertId as number;
  const txCode = await nextCode(conn, 'payments', 'tx_code', 'TX-', 9000);
  const [payment] = await conn.query(
    `INSERT INTO payments (tx_code, order_id, payer_id, payee_id, amount, payment_type, status) VALUES (?, ?, ?, ?, ?, 'product_purchase', 'Held in Escrow')`,
    [txCode, newOrderId, sellerId, line.farmerId, total],
  );

  if (deliveryMethod === 'TRANSPORTATION') {
    await ensureTransportLocationColumns(conn);
    const jobCode = await nextCode(conn, 'transport_jobs', 'job_code', 'TR-', 1000);
    const parsed = new Date(`${transport.requiredDate} ${transport.requiredTime ?? '08:00 AM'}`);
    const pickupAddress = line.pickup || 'Farm pickup';
    const dropAddress = String(transport.deliveryLocation).trim();
    const [pickupCoords, dropCoords] = await Promise.all([
      geocodeAddress(pickupAddress),
      geocodeAddress(dropAddress),
    ]);
    await conn.query(
      `INSERT INTO transport_jobs (job_code, order_id, pickup_location, drop_location, pickup_lat, pickup_lng, drop_lat, drop_lng, vehicle_type, fee, scheduled_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Any', 0, ?, 'Open')`,
      [
        jobCode,
        newOrderId,
        pickupAddress,
        dropAddress,
        pickupCoords?.lat ?? null,
        pickupCoords?.lng ?? null,
        dropCoords?.lat ?? null,
        dropCoords?.lng ?? null,
        Number.isNaN(parsed.getTime()) ? new Date() : parsed,
      ],
    );
  }

  await conn.execute(
    "INSERT INTO farmer_notifications (farmer_id, title, message, type, order_id) VALUES (?, 'New order', ?, 'order', ?)",
    [line.farmerId, "A seller ordered " + line.productName + ".", orderCode],
  );
  await notify(
    conn,
    sellerId,
    'payments',
    'Payment Held Securely',
    `${lkr(total)} for Order ${stripHash(orderCode)} is held by Green Hive until you confirm receipt.`,
    { screen: 'OrderDetail', id: newOrderId },
  );
  return { orderId: newOrderId, paymentId: (payment as any).insertId as number };
}

export async function transportCheckout(conn: PoolConnection, sellerId: number, body: Row, paid?: PaidQuote) {
  const { jobId, offerId } = body;
  const [jobRows] = await conn.query(
    `SELECT j.*, o.seller_id, o.farmer_id, o.order_code FROM transport_jobs j JOIN orders o ON o.id = j.order_id WHERE j.id = ? AND o.seller_id = ? AND o.payment_status <> 'Refunded' FOR UPDATE`,
    [jobId, sellerId],
  );
  const job = (jobRows as Row[])[0];
  if (!job) throw new HttpError(404, 'Transport job not found.');
  const [holds] = await conn.query("SELECT id FROM payments WHERE order_id=? AND status='Disputed' FOR UPDATE",[job.order_id]);
  if ((holds as Row[]).length) throw new HttpError(409,'Resolve the refund request before assigning transport.');
  if (job.status !== 'Open') throw new HttpError(409, 'A transporter has already been selected for this job.');
  const [offerRows] = await conn.query(`SELECT * FROM transport_offers WHERE id = ? AND job_id = ? FOR UPDATE`, [offerId, jobId]);
  const offer = (offerRows as Row[])[0];
  if (!offer || !['Submitted', 'Under Review'].includes(offer.status)) throw new HttpError(409, 'This offer is no longer available.');

  const quote = makeQuote('job:' + job.id, 1, offer.quote_price, offer.transporter_id);
  if (!paid) return quote;
  checkQuote(quote, paid);
  await conn.query(`UPDATE transport_offers SET status = 'Accepted' WHERE id = ?`, [offerId]);
  await conn.query(`UPDATE transport_offers SET status = 'Declined' WHERE job_id = ? AND id <> ? AND status IN ('Submitted', 'Under Review')`, [jobId, offerId]);
  await conn.query(`UPDATE transport_jobs SET status = 'Assigned', transporter_id = ?, fee = ? WHERE id = ?`, [offer.transporter_id, offer.quote_price, jobId]);
  const txCode = await nextCode(conn, 'payments', 'tx_code', 'TX-', 9000);
  const [payment] = await conn.query(
    `INSERT INTO payments (tx_code, order_id, payer_id, payee_id, amount, payment_type, status) VALUES (?, ?, ?, ?, ?, 'transport_fee', 'Held in Escrow')`,
    [txCode, job.order_id, sellerId, offer.transporter_id, offer.quote_price],
  );
  await conn.execute(
    "INSERT INTO transporter_notifications (transporter_id, title, message, type, job_id) VALUES (?, 'Transport offer accepted', ?, 'assignment', ?)",
    [offer.transporter_id, "Your offer was accepted for " + job.job_code + ".", job.job_code],
  );
  await notify(
    conn,
    sellerId,
    'payments',
    'Transportation Payment Held',
    `${lkr(num(offer.quote_price))} for Job ${stripHash(job.job_code)} is held by Green Hive until you confirm delivery.`,
    { screen: 'TransportJobDetail', id: jobId },
  );
  return { orderId: job.order_id as number, paymentId: (payment as any).insertId as number };
}

export const rejectTransportOffer = handler(async (req) => {
  const [result] = await pool.query(
    `UPDATE transport_offers t
     JOIN transport_jobs j ON j.id = t.job_id JOIN orders o ON o.id = j.order_id
     SET t.status = 'Declined'
     WHERE t.id = ? AND t.job_id = ? AND o.seller_id = ? AND t.status IN ('Submitted', 'Under Review')`,
    [Number(req.params.offerId), Number(req.params.jobId), req.sellerId],
  );
  if (!(result as any).affectedRows) throw new HttpError(409, 'Only pending offers can be rejected.');
});

export const confirmReceipt = handler(async (req) => {
  const orderId = Number(req.params.id);
  const sellerId = req.sellerId!;
  await withTransaction(async (conn) => {
    const order = await getOwnOrder(conn, sellerId, orderId);
    const [holds] = await conn.query("SELECT id FROM payments WHERE order_id=? AND status='Disputed' FOR UPDATE",[orderId]);
    if ((holds as Row[]).length) throw new HttpError(409,'Receipt confirmation is paused during refund review.');
    const [jobRows] = await conn.query(`SELECT * FROM transport_jobs WHERE order_id = ? AND status <> 'Cancelled' ORDER BY id DESC LIMIT 1 FOR UPDATE`, [orderId]);
    const job = (jobRows as Row[])[0];
    const transported = Boolean(job) || order.delivery_method === 'TRANSPORTATION';
    // Keep previously delivered jobs eligible for their outstanding seller confirmation.
    const ok = transported
      ? job?.transporter_id && (
          (job.status === 'In Transit' && order.order_status === 'In Transit') ||
          (job.status === 'Delivered' && (order.order_status === 'In Transit' ||
            (order.order_status === 'Completed' && order.payment_status === 'Held by Green Hive')))
        )
      : order.order_status === 'Payment Held';
    if (order.payment_status === 'Refunded') throw new HttpError(409, 'This order was refunded.');
    if (!ok) {
      if (order.order_status === 'Completed') throw new HttpError(409, 'Receipt has already been confirmed.');
      if (transported && job?.status === 'Assigned') throw new HttpError(409, 'Wait for the transporter to confirm pickup.');
      throw new HttpError(409, 'The order and delivery are not ready for confirmation. Refresh My Orders and check the pickup status.');
    }

    if (job) {
      if (job.status === 'In Transit') {
        await conn.execute(
          "UPDATE transport_jobs SET status='Delivered', delivery_timestamp=? WHERE id=?",
          [new Date().toISOString(), job.id],
        );
      }
      const [fees] = await conn.query(
        "SELECT amount FROM payments WHERE order_id=? AND payee_id=? AND payment_type='transport_fee' AND status='Held in Escrow' FOR UPDATE",
        [orderId, job.transporter_id],
      );
      const fee = (fees as Row[])[0];
      if (fee) {
        await conn.execute(
          "INSERT INTO transporter_notifications (transporter_id, title, message, type, job_id) VALUES (?, 'Transport payment released', ?, 'payment', ?)",
          [job.transporter_id, `The seller confirmed delivery of ${job.job_code}. ${lkr(num(fee.amount))} was released.`, job.job_code],
        );
      }
    }

    await conn.execute('INSERT IGNORE INTO refund_delivery_times (order_id) VALUES (?)',[orderId]);
    await conn.query(`UPDATE orders SET order_status = 'Completed', payment_status = 'Completed' WHERE id = ?`, [orderId]);
    await conn.query(
      `UPDATE payments SET status = 'Released', released_at = CURRENT_TIMESTAMP
       WHERE order_id = ? AND status = 'Held in Escrow'
       AND (payment_type = 'product_purchase' OR (payment_type = 'transport_fee' AND payee_id = ?))`,
      [orderId, job?.transporter_id ?? null],
    );

    const [settled] = await conn.query("SELECT amount FROM payments WHERE order_id=? AND payment_type='product_purchase'",[orderId]);
    await conn.execute(
      "INSERT INTO farmer_notifications (farmer_id, title, message, type, order_id) VALUES (?, 'Product payment released', ?, 'payment', ?)",
      [order.farmer_id, "The seller confirmed receipt for " + order.order_code + ".", order.order_code],
    );
    await notify(
      conn,
      sellerId,
      'payments',
      'Product Payment Released',
      `${lkr(num((settled as Row[])[0]?.amount ?? order.total_amount))} was released to the farmer after you confirmed receipt of Order ${stripHash(order.order_code)}.`,
      { screen: 'OrderDetail', id: orderId },
    );
  });
});

export const markNotificationRead = handler(async (req) => {
  await pool.query(`UPDATE seller_notifications SET is_read = 1 WHERE id = ? AND seller_id = ?`, [Number(req.params.id), req.sellerId]);
});

export const markAllNotificationsRead = handler(async (req) => {
  await pool.query(`UPDATE seller_notifications SET is_read = 1 WHERE seller_id = ?`, [req.sellerId]);
});

export const saveNotificationSettings = handler(async (req) => {
  const body = req.body ?? {};
  const values = NOTIFICATION_CATEGORIES.map((c) => (body[c] ? 1 : 0));
  await pool.query(
    `INSERT INTO seller_notification_settings (seller_id, ${NOTIFICATION_CATEGORIES.join(', ')}) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE ${NOTIFICATION_CATEGORIES.map((c) => `${c} = VALUES(${c})`).join(', ')}`,
    [req.sellerId, ...values],
  );
});
