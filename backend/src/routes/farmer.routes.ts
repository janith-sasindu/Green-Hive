import { Router } from 'express';
import { MarketplaceRequest, requireMarketplaceRole } from '../middleware/marketplaceAuth';
import { pool } from '../config/db';
import {
  loginFarmer,
  getFarmerProfile,
  getFarmerRequirements,
  submitFulfillmentRequest,
  getFarmerFulfillments,
} from '../controllers/farmer.controller';

const router = Router();

// Authentication & Registration
router.post('/login', loginFarmer);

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
    const [[products], [orders], [notifications], [earnings]] = await Promise.all([
      pool.execute('SELECT id, title, quantity_available, price_per_kg, unit, status, image_url FROM selling_ads WHERE farmer_id = ? ORDER BY id DESC', [id]),
      pool.execute(`SELECT o.order_code, o.product_name, o.quantity, o.total_amount, o.order_status, u.name AS buyer
        FROM orders o JOIN users u ON u.id = o.seller_id WHERE o.farmer_id = ? ORDER BY o.created_at DESC`, [id]),
      pool.execute('SELECT id, title, message, is_read FROM farmer_notifications WHERE farmer_id = ? ORDER BY id DESC LIMIT 30', [id]),
      pool.execute("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE payee_id = ? AND payment_type = 'product_purchase' AND status = 'Released'", [id]),
    ]);
    res.json({ products, orders, notifications, earnings });
  } catch (error) {
    next(error);
  }
});

router.post('/products', async (req: MarketplaceRequest, res, next) => {
  const { name, quantity, unitPrice, category, location } = req.body;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 150 ||
      !['Vegetables', 'Fruits', 'Grains', 'Spices'].includes(category) ||
      typeof location !== 'string' || !location.trim() || location.trim().length > 150 ||
      ![quantity, unitPrice].every(value => Number.isFinite(Number(value)) && Number(value) >= 0.01 && Number(value) <= 99999999.99)) {
    return res.status(400).json({ message: 'Enter a valid product name, category, location, quantity and price.' });
  }
  try {
    await pool.execute(
      'INSERT INTO selling_ads (farmer_id, title, category, price_per_kg, quantity_available, location) VALUES (?, ?, ?, ?, ?, ?)',
      [req.user!.id, name.trim(), category, Number(unitPrice), Number(quantity), location.trim()],
    );
    return res.status(201).json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.put('/profile', async (req: MarketplaceRequest, res, next) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : '';
  const location = typeof req.body.location === 'string' ? req.body.location.trim() : '';
  if (!name || name.length > 150 || !email.includes('@') || email.length > 150 || phone.length > 20 || location.length > 150) {
    return res.status(400).json({ message: 'Enter valid profile details.' });
  }
  try {
    await pool.execute('UPDATE users SET name = ?, email = ?, phone = ?, location = ? WHERE id = ?',
      [name, email, phone, location, req.user!.id]);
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

