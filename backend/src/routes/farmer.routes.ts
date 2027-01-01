import { Router } from 'express';
import { MarketplaceRequest, requireMarketplaceRole } from '../middleware/marketplaceAuth';
import { pool } from '../config/db';
import { EMAIL_VALIDATION_MESSAGE, isValidEmail, verifyEmailOtpToken } from '../utils/authHelpers';
import {
  loginFarmer,
  getFarmerProfile,
  getFarmerRequirements,
  submitFulfillmentRequest,
  getFarmerFulfillments,
} from '../controllers/farmer.controller';

const router = Router();

function decodeProductImage(value: unknown) {
  if (typeof value !== 'string' || value.length > 2_800_000) return null;
  const match = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return null;
  const bytes = Buffer.from(match[2], 'base64');
  const signature = Buffer.from(match[1] === 'jpeg' ? 'ffd8ff' : '89504e470d0a1a0a', 'hex');
  if (bytes.length > 2 * 1024 * 1024 || !bytes.subarray(0, signature.length).equals(signature)) return null;
  return { mime: 'image/' + match[1], bytes };
}

// Authentication & Registration
router.post('/login', loginFarmer);

// Uploaded images are public listing media. Use a separate response to keep listing payloads small.
router.get('/products/:id/image', async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.sendStatus(404);
  try {
    const [[product]] = await pool.execute<import('mysql2').RowDataPacket[]>(
      'SELECT image_url FROM selling_ads WHERE id = ?', [req.params.id],
    );
    const image = decodeProductImage(product?.image_url);
    if (!image) return res.sendStatus(404);
    return res.set('Cache-Control', 'public, no-cache').type(image.mime).send(image.bytes);
  } catch (error) {
    next(error);
  }
});

router.use(requireMarketplaceRole('farmer'));

// Farmer Profile
router.get('/profile/:id', getFarmerProfile);

// Buyer Requirements & Fulfillment Offers
router.get('/requirements', getFarmerRequirements);
router.post('/requirements/:id/fulfill', submitFulfillmentRequest);
router.get('/fulfillments', getFarmerFulfillments);

router.get('/dashboard', async (req: MarketplaceRequest, res, next) => {
  const id = req.user!.id;
  try {
    const [[[farmer]], [products], [orders], [notifications], [earnings]] = await Promise.all([
      pool.execute<import('mysql2').RowDataPacket[]>('SELECT name, location FROM users WHERE id = ?', [id]),
      pool.execute(`SELECT id, title, quantity_available, price_per_kg, unit, status, category, location,
        CASE WHEN image_url LIKE 'data:image/%' THEN CONCAT('/farmer/products/', id, '/image?v=', UNIX_TIMESTAMP(updated_at)) ELSE image_url END AS image_url
        FROM selling_ads WHERE farmer_id = ? AND status <> 'cancelled' ORDER BY id DESC`, [id]),
      pool.execute(`SELECT o.id, o.order_code, o.product_name, o.quantity, o.unit_price, o.total_amount,
        o.payment_status, o.delivery_method, o.created_at,
        CASE WHEN o.order_status = 'In Transit' AND EXISTS (
          SELECT 1 FROM transport_jobs j WHERE j.order_id = o.id AND j.status = 'Delivered'
        ) THEN 'Delivered' ELSE o.order_status END AS order_status,
        u.name AS buyer, u.location AS buyer_location, u.phone AS buyer_phone,
        j.status AS transport_status, j.pickup_location, j.drop_location, j.fee AS transport_fee,
        tu.name AS transporter_name,
        CASE WHEN a.image_url LIKE 'data:image/%' THEN CONCAT('/farmer/products/', a.id, '/image?v=', UNIX_TIMESTAMP(a.updated_at)) ELSE a.image_url END AS image_url
        FROM orders o
        JOIN users u ON u.id = o.seller_id
        LEFT JOIN selling_ads a ON a.id = o.selling_ad_id
        LEFT JOIN (
          SELECT tj1.id, tj1.order_id, tj1.status, tj1.pickup_location, tj1.drop_location, tj1.fee, tj1.transporter_id
          FROM transport_jobs tj1
          INNER JOIN (
            SELECT order_id, MAX(id) AS max_id
            FROM transport_jobs
            GROUP BY order_id
          ) tj_latest ON tj_latest.max_id = tj1.id
        ) j ON j.order_id = o.id
        LEFT JOIN users tu ON tu.id = j.transporter_id
        WHERE o.farmer_id = ? ORDER BY o.created_at DESC`, [id]),
      pool.execute('SELECT id, title, message, type, is_read, icon_emoji, order_id, created_at FROM farmer_notifications WHERE farmer_id = ? ORDER BY id DESC LIMIT 30', [id]),
      pool.execute("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE payee_id = ? AND payment_type = 'product_purchase' AND status = 'Released'", [id]),
    ]);
    res.json({ farmer: farmer ?? null, products, orders, notifications, earnings });
  } catch (error) {
    next(error);
  }
});

router.patch('/notifications/:id/read', async (req: MarketplaceRequest, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid notification id' });
  try {
    await pool.execute(
      'UPDATE farmer_notifications SET is_read = 1 WHERE id = ? AND farmer_id = ?',
      [Number(req.params.id), req.user!.id],
    );
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

function isProductAmount(value: unknown, minimum: number) {
  return (typeof value === 'number' || typeof value === 'string') &&
    /^\d+(\.\d{1,2})?$/.test(String(value).trim()) &&
    Number(value) >= minimum && Number(value) <= 99999999.99;
}

function validateProduct(body: Record<string, unknown>, minimumQuantity: number) {
  const { name, quantity, unitPrice, category, location, image } = body;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 150 ||
      typeof category !== 'string' || !['Vegetables', 'Fruits', 'Grains', 'Spices'].includes(category) ||
      typeof location !== 'string' || !location.trim() || location.trim().length > 150 ||
      !isProductAmount(quantity, minimumQuantity) || !isProductAmount(unitPrice, 0.01)) {
    return { error: 'Enter a valid name, category, location, quantity and price with up to two decimal places.' };
  }
  if (image != null && !decodeProductImage(image)) {
    return { error: 'Choose a JPG or PNG photo up to 2 MB.' };
  }
  return { name: name.trim(), category, quantity: Number(quantity), unitPrice: Number(unitPrice),
    location: location.trim(), image: image as string | null | undefined };
}

router.post('/products', async (req: MarketplaceRequest, res, next) => {
  const product = validateProduct(req.body ?? {}, 0.01);
  if ('error' in product) return res.status(400).json({ message: product.error });
  try {
    await pool.execute(
      'INSERT INTO selling_ads (farmer_id, title, category, price_per_kg, quantity_available, location, image_url) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.user!.id, product.name, product.category, product.unitPrice, product.quantity, product.location, product.image ?? null],
    );
    return res.status(201).json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.put('/products/:id', async (req: MarketplaceRequest, res, next) => {
  const product = validateProduct(req.body ?? {}, 0);
  if ('error' in product) return res.status(400).json({ message: product.error });
  const { expectedQuantity } = req.body;
  if (!/^\d+$/.test(req.params.id) || !isProductAmount(expectedQuantity, 0)) {
    return res.status(400).json({ message: 'Reload the listing and try again.' });
  }
  try {
    const id = req.params.id;
    const farmerId = req.user!.id;
    const [result] = await pool.execute<import('mysql2').ResultSetHeader>(
      `UPDATE selling_ads SET title = ?, category = ?, price_per_kg = ?, quantity_available = ?,
        location = ?, status = ?, image_url = IF(?, image_url, ?)
        WHERE id = ? AND farmer_id = ? AND status <> 'cancelled' AND quantity_available = ?`,
      [product.name, product.category, product.unitPrice, product.quantity, product.location,
        product.quantity === 0 ? 'sold_out' : 'active', product.image === undefined, product.image ?? null,
        id, farmerId, Number(expectedQuantity)],
    );
    if (result.affectedRows) return res.sendStatus(204);
    const [[listing]] = await pool.execute<import('mysql2').RowDataPacket[]>(
      "SELECT id FROM selling_ads WHERE id = ? AND farmer_id = ? AND status <> 'cancelled'", [id, farmerId],
    );
    return listing
      ? res.status(409).json({ message: 'Stock changed while you were editing. Reopen the listing to see the current quantity.' })
      : res.status(404).json({ message: 'Product not found.' });
  } catch (error) {
    next(error);
  }
});

router.delete('/products/:id', async (req: MarketplaceRequest, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid product ID.' });
  try {
    const [result] = await pool.execute<import('mysql2').ResultSetHeader>(
      "UPDATE selling_ads SET status = 'cancelled' WHERE id = ? AND farmer_id = ?",
      [req.params.id, req.user!.id],
    );
    if (!result.affectedRows) return res.status(404).json({ message: 'Product not found.' });
    return res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

router.put('/profile', async (req: MarketplaceRequest, res, next) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : '';
  const location = typeof req.body.location === 'string' ? req.body.location.trim() : '';
  if (!isValidEmail(email) || email.length > 150) {
    return res.status(400).json({ message: EMAIL_VALIDATION_MESSAGE });
  }
  if (!name || name.length > 150 || phone.length > 20 || location.length > 150) {
    return res.status(400).json({ message: 'Enter valid profile details.' });
  }
  try {
    const [[currentUser]] = await pool.execute<import('mysql2').RowDataPacket[]>(
      'SELECT email FROM users WHERE id = ? LIMIT 1',
      [req.user!.id],
    );
    const currentEmail = typeof currentUser?.email === 'string' ? currentUser.email.trim().toLowerCase() : '';
    if (email !== currentEmail) {
      const otpOk = await verifyEmailOtpToken(email, req.body.emailVerificationToken);
      if (!otpOk) {
        return res.status(400).json({
          message: 'Please verify your new email address with the OTP before saving changes.',
        });
      }
    }
    await pool.execute('UPDATE users SET name = ?, email = ?, phone = ?, location = ? WHERE id = ?',
      [name, email, phone, location, req.user!.id]);
    await pool.execute('UPDATE farmer_profiles SET farm_location = ? WHERE user_id = ?',
      [location, req.user!.id]);
    res.json({ success: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'An account already exists for this email.' });
    }
    next(error);
  }
});

const notificationCategories = ['orders', 'payments', 'transportation', 'fulfillment', 'promotions', 'security'] as const;
router.get('/notification-settings', async (req: MarketplaceRequest, res, next) => {
  try {
    const [[settings]] = await pool.execute<import('mysql2').RowDataPacket[]>(
      'SELECT orders, payments, transportation, fulfillment, promotions, security FROM farmer_notification_settings WHERE farmer_id = ?',
      [req.user!.id],
    );
    res.json(Object.fromEntries(notificationCategories.map(category => [category, Boolean(settings?.[category] ?? true)])));
  } catch (error) {
    next(error);
  }
});

router.put('/notification-settings', async (req: MarketplaceRequest, res, next) => {
  if (!notificationCategories.every(category => typeof req.body?.[category] === 'boolean')) {
    return res.status(400).json({ message: 'Send all notification preferences.' });
  }
  try {
    await pool.execute(
      'INSERT INTO farmer_notification_settings (farmer_id, orders, payments, transportation, fulfillment, promotions, security) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
      'ON DUPLICATE KEY UPDATE orders = VALUES(orders), payments = VALUES(payments), transportation = VALUES(transportation), fulfillment = VALUES(fulfillment), promotions = VALUES(promotions), security = VALUES(security)',
      [req.user!.id, ...notificationCategories.map(category => Number(req.body[category]))],
    );
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

export default router;

