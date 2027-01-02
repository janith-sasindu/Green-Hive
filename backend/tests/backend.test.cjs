'use strict';

const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { randomUUID, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { after, before, describe, it } = require('node:test');
const jwt = require('jsonwebtoken');
const mysql = require('mysql2/promise');

// Fail closed: tests have no access to the application's normal database pool.
const dbModule = require.resolve('../src/config/db');
const noDatabase = async () => { throw new Error('Database unavailable in the HTTP-only suite'); };
const unavailablePool = { execute: noDatabase, query: noDatabase, getConnection: noDatabase };
const dbExports = { pool: unavailablePool };
require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: dbExports };
const secret = randomBytes(32).toString('hex');
process.env.JWT_SECRET = secret;
process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
process.env.STRIPE_CURRENCY = 'lkr';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_' + secret;
const stripe = require('../src/config/stripe').sandbox();
const intents = new Map();
stripe.paymentIntents.create = async input => {
  const id = 'pi_' + input.metadata.checkoutId;
  const intent = { ...input, id, livemode: false, status: 'requires_payment_method', client_secret: id, latest_charge: null };
  intents.set(id, intent);
  return intent;
};
stripe.paymentIntents.retrieve = async id => intents.get(id);
stripe.paymentIntents.cancel = async id => Object.assign(intents.get(id), { status: 'canceled' });
stripe.refunds.create = async ({ payment_intent, amount, metadata }) => ({
  id: 're_' + payment_intent + (metadata?.greenHiveLine || ''), payment_intent, metadata, amount: amount ?? intents.get(payment_intent).amount, currency: 'lkr', status: 'succeeded',
});
process.env.VEHICLE_PLATE_ENCRYPTION_KEY = randomBytes(32).toString('hex');
const { app, startServer } = require('../src/server');

const roleRouters = ['account', 'farmer', 'seller', 'transporter', 'admin', 'stripe'];
const publicPaths = new Set([
  'GET /api/auth/roles', 'POST /api/auth/send-otp', 'POST /api/auth/verify-otp', 'POST /api/auth/google',
  'POST /api/auth/forgot-password', 'POST /api/auth/reset-password', 'POST /api/auth/register', 'POST /api/auth/login', 'POST /api/farmer/login',
  'GET /api/farmer/products/:id/image', 'GET /api/admin/health', 'POST /api/admin/login',
]);
function routeInventory() {
  return roleRouters.flatMap(name => {
    const prefix = '/api/' + (name === 'account' ? 'auth' : name);
    const router = require('../src/routes/' + (name === 'stripe' ? 'stripeRoutes' : name + '.routes')).default;
    return router.stack.flatMap(({ route }) => route ? Object.keys(route.methods).map(method => {
      const pattern = prefix + route.path;
      return {
        method: method.toUpperCase(), pattern, path: pattern.replace(/:\w+/g, '999999'),
        protected: !publicPaths.has(method.toUpperCase() + ' ' + pattern),
      };
    }) : []);
  });
}

const routes = routeInventory();
const authenticatedRoutes = routes.filter(route => route.protected);
const credentials = { email: 'example@example.com', password: randomBytes(18).toString('hex') };
const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XcOcAAAAASUVORK5CYII=';
const validRegistration = {
  ...credentials, fullName: 'Test Account', location: 'Kandy', phone: '0770000000', role: 'farmer',
};
const tokenFor = (id, role, options = {}) => jwt.sign({ id, role }, secret, { expiresIn: '1h', ...options });
let server;
let db;
let connection;
let database;
const checkedRoutes = new Set();

async function start() {
  server = startServer(0, '127.0.0.1');
  await once(server, 'listening');
}
async function stop() {
  if (!server) return;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
async function request(method, route, { token, body, raw } = {}) {
  const response = await fetch('http://127.0.0.1:' + server.address().port + route, {
    method,
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...((body !== undefined || raw !== undefined) && { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? raw : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const type = response.headers.get('content-type') || '';
  return {
    status: response.status,
    type,
    data: type.includes('json') ? await response.json() : await response.text(),
  };
}

async function status(method, route, expected, options) {
  const result = await request(method, route, options);
  assert.equal(result.status, expected, method + ' ' + route);
  if (db && expected >= 200 && expected < 300) {
    const pathname = route.split('?')[0];
    const entry = routes.find(item => item.method === method &&
      new RegExp('^' + item.pattern.replace(/:\w+/g, '[^/]+') + '$').test(pathname));
    checkedRoutes.add(entry ? method + ' ' + entry.pattern : method + ' ' + pathname);
  }
  return result.data;
}

describe('HTTP startup, routing, and guard checks without a database', () => {
  before(start);
  after(stop);

  it('listens on an ephemeral port and serves both health endpoints', async () => {
    assert.equal((await status('GET', '/api/health', 200)).status, 'online');
    assert.equal((await status('GET', '/health', 200)).status, 'ok');
  });
  it('returns 404 for an unknown route and an unmounted payment route', async () => {
    await status('GET', '/api/does-not-exist', 404);
    await status('GET', '/api/payments', 404);
  });
  it('removes both admin approval endpoints', () => {
    assert(!routes.some(route => route.pattern.startsWith('/api/admin/approvals')));
  });
  it('returns 400 for malformed registration JSON and 413 over the parser limit', async () => {
    await status('POST', '/api/auth/register', 400, { raw: '{' });
    await status('POST', '/api/auth/register', 413, { body: { fullName: 'x'.repeat(15 * 1024 * 1024) } });
  });
  it('validates role, email, password, OTP and transporter vehicle fields before using SQL', async () => {
    for (const invalid of [
      { role: 'admin' }, { email: 'not-an-email' }, { password: 'short' }, { password: 'x'.repeat(73) },
      {}, { emailVerificationToken: 'invalid' }, { role: 'transporter', vehicleType: 'unsupported', vehiclePlate: 'TEST-1234' },
    ]) {
      await status('POST', '/api/auth/register', 400, { body: { ...validRegistration, ...invalid } });
    }
    await status('POST', '/api/auth/login', 401, { body: {} });
  });
  it('rejects expired and malformed JWTs and checks the role before querying SQL', async () => {
    await status('GET', '/api/seller/state', 401, { token: 'invalid' });
    await status('GET', '/api/seller/state', 401, { token: tokenFor(1, 'seller', { expiresIn: -1 }) });
    await status('GET', '/api/seller/state', 403, { token: tokenFor(1, 'farmer') });
    await status('GET', '/api/admin/users', 403, { token: tokenFor(1, 'farmer') });
  });
  it('returns 500 on database failure without exposing details in shared login', async () => {
    const result = await status('POST', '/api/auth/login', 500, { body: credentials });
    assert.deepEqual(result, { success: false, message: 'Unable to sign in. Please try again.' });
  });
  for (const route of authenticatedRoutes) {
    it(route.method + ' ' + route.pattern + ' requires a token', async () => {
      await status(route.method, route.path, 401, { body: route.method === 'GET' ? undefined : {} });
    });
  }
});

const integration = process.env.GREEN_HIVE_TEST_DB_PORT
  ? false : 'Set GREEN_HIVE_TEST_DB_PORT for a dedicated loopback MySQL or MariaDB instance';

async function createDatabase() {
  const port = Number(process.env.GREEN_HIVE_TEST_DB_PORT);
  assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid local test database port');
  // The port and credentials must be passed specifically for tests. The host is always loopback.
  const config = {
    host: '127.0.0.1', port,
    user: process.env.GREEN_HIVE_TEST_DB_USER || 'root',
    password: process.env.GREEN_HIVE_TEST_DB_PASSWORD || '',
    connectTimeout: 5000,
  };
  connection = await mysql.createConnection(config);
  const name = 'green_hive_test_' + randomBytes(8).toString('hex');
  await connection.query('CREATE DATABASE ??', [name]);
  database = name;
  db = mysql.createPool({ ...config, database, connectionLimit: 4 });
  for (const file of ['schema.sql', 'shared_schema.sql', 'stripe_schema.sql', 'refunds.sql', 'seller_schema.sql']) {
    const sql = readFileSync(path.resolve(__dirname, '../database', file), 'utf8');
    for (const statement of sql.replace(/^\s*--.*$/gm, '').split(';')) {
      if (statement.trim()) await db.query(statement.trim());
    }
  }
  dbExports.pool = db;
}

async function removeDatabase() {
  dbExports.pool = unavailablePool;
  try {
    if (db) await db.end();
    if (database && /^green_hive_test_[a-f0-9]{16}$/.test(database)) {
      await connection.query('DROP DATABASE ??', [database]);
    }
  } finally {
    if (connection) await connection.end();
  }
}

let sequence = 0;
async function row(sql, values = []) {
  const [rows] = await db.execute(sql, values);
  return rows[0];
}
async function verifyRegistrationEmail(email) {
  const code = '123456';
  await db.execute('INSERT INTO email_otps (email, code_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE))',
    [email, await bcrypt.hash(code, 4)]);
  const result = await status('POST', '/api/auth/verify-otp', 200, { body: { email, code } });
  return result.emailVerificationToken;
}

async function fixture(role, registered = false) {
  const email = role + '-' + (++sequence) + '@example.com';
  const { password } = credentials;
  if (registered) {
    await status('POST', '/api/auth/register', 201, {
      body: { ...validRegistration, role, email, emailVerificationToken: await verifyRegistrationEmail(email), vehicleType: 'Small Lorry', vehiclePlate: 'TEST-2345' },
    });
  } else {
    await db.execute(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      ['Test ' + role, email, await bcrypt.hash(password, 4), role],
    );
  }
  const { id } = await row('SELECT id FROM users WHERE email = ?', [email]);
  const login = role === 'admin' ? '/api/admin/login' : '/api/auth/login';
  const { token } = await status('POST', login, 200, { body: { email, password } });
  return { token, id, email };
}

const productForm = { name: 'Test mango', quantity: 25, unitPrice: 120, category: 'Fruits', location: 'Matara' };
const requirementForm = { productName: 'Test mango', category: 'Fruits', quantityNeededKg: 10, maxBudgetPerKg: 180, deliveryLocation: 'Colombo', deadlineDate: '2099-01-01' };
const actor = (user, prefix) => (method, route, expected = 200, body) =>
  status(method, '/api/' + prefix + route, expected, { token: user.token, body });

async function newProduct(farmer, photo) {
  await actor(farmer, 'farmer')('POST', '/products', 201, { ...productForm, image: photo });
  return (await row('SELECT id FROM selling_ads WHERE farmer_id = ? ORDER BY id DESC LIMIT 1', [farmer.id])).id;
}

async function paidCheckout(seller, input) {
  const checkoutId = randomUUID();
  const api = actor(seller, 'stripe');
  const path = input.jobId ? '/transport-payment' : '/product-payment';
  const { data } = await api('POST', path, 200, { ...input, checkoutId });
  const intent = intents.get(data.clientSecret);
  Object.assign(intent, { status: 'succeeded', amount_received: intent.amount });
  return (await api('GET', '/payment-status/' + checkoutId)).data;
}

async function newOrder(seller, productId, deliveryMethod = 'TRANSPORTATION') {
  const { orderId } = await paidCheckout(seller, {
    source: { kind: 'product', productId, quantityKg: 5 }, deliveryMethod,
    transport: { deliveryLocation: 'Colombo', requiredDate: '2099-01-01' },
  });
  const { data } = await actor(seller, 'seller')('GET', '/state');
  return data.state.orders.find(order => order.id === orderId);
}
describe('Integration against an isolated SQL database', { skip: integration }, () => {
  let farmer, seller, transporter, otherTransporter, admin;
  before(async () => {
    await createDatabase();
    await require('../src/utils/authHelpers').ensureAuthSchema();
    await start();
    farmer = await fixture('farmer', true);
    seller = await fixture('seller', true);
    transporter = await fixture('transporter', true);
    otherTransporter = await fixture('transporter');
    admin = await fixture('admin');
  });
  after(async () => {
    try { await stop(); } finally { await removeDatabase(); }
  });

  it('starts without registration document storage and passes the database-backed health route', async () => {
    const [[result]] = await db.query('SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = \'identity_documents\'');
    assert.equal(Number(result.total), 0);
    await status('GET', '/api/admin/health', 200);
    assert.equal((await status('GET', '/api/health', 200)).sellerConfirmsDelivery, true);
    await status('GET', '/health', 200);
  });

  it('persists role-specific signup records, hashes passwords, and encrypts plates', async () => {
    for (const account of [farmer, seller, transporter]) {
      const user = await row('SELECT password_hash, verified FROM users WHERE id=?', [account.id]);
      assert(user.password_hash !== credentials.password, 'Password must never be stored in plaintext');
      assert(await bcrypt.compare(credentials.password, user.password_hash));
      assert.equal(user.verified, 1);
    }
    const profile = await row('SELECT vehicle_plate FROM transporter_profiles WHERE user_id=?', [transporter.id]);
    assert.equal(profile.vehicle_plate.startsWith('v1:'), true);
    assert.equal(profile.vehicle_plate.includes('TEST-2345'), false);
    await status('POST', '/api/auth/register', 409, { body: { ...validRegistration, email: farmer.email, emailVerificationToken: await verifyRegistrationEmail(farmer.email) } });
    await status('POST', '/api/auth/login', 401, { body: { email: seller.email, password: 'incorrect' } });
    await status('POST', '/api/farmer/login', 200, { body: { email: farmer.email, password: credentials.password } });
  });

  it('allows farmer profile reads and writes and persists notification settings', async () => {
    const call = actor(farmer, 'farmer');
    await call('GET', '/profile/' + farmer.id);
    await call('PUT', '/profile', 400, { name: '' });
    await call('PUT', '/profile', 200, { name: 'Updated farmer', email: farmer.email, phone: '0772222222', location: 'Matara' });
    assert.equal((await row('SELECT location FROM users WHERE id=?', [farmer.id])).location, 'Matara');
    const preferences = await call('GET', '/notification-settings');
    await call('PUT', '/notification-settings', 400, { orders: 'false' });
    await call('PUT', '/notification-settings', 200, { ...preferences, promotions: false });
    assert.equal((await call('GET', '/notification-settings')).promotions, false);
  });

  it('creates, reads and cancels photo listings, with ownership and malformed-input checks', async () => {
    const call = actor(farmer, 'farmer');
    await call('POST', '/products', 400, { ...productForm, quantity: -1 });
    await call('POST', '/products', 400, { ...productForm, image: 'invalid' });
    const productId = await newProduct(farmer, tinyPng);
    const noPhoto = await newProduct(farmer);
    const { products } = await call('GET', '/dashboard');
    assert.equal(products.find(product => product.id === noPhoto).image_url, null);
    const image = await request('GET', '/api/farmer/products/' + productId + '/image');
    assert.equal(image.status, 200);
    assert.match(image.type, /^image\/png/);
    checkedRoutes.add('GET /api/farmer/products/:id/image');
    await call('GET', '/products/' + noPhoto + '/image', 404);
    const sellerState = (await actor(seller, 'seller')('GET', '/state')).data.state;
    assert(sellerState.products.some(product => product.id === productId));
    const catalog = actor(transporter, 'transporter');
    assert((await catalog('GET', '/marketplace')).products.some(product => product.id === productId));
    const otherFarmer = await fixture('farmer');
    await actor(otherFarmer, 'farmer')('DELETE', '/products/' + productId, 404);
    await call('DELETE', '/products/not-a-number', 400);
    await call('DELETE', '/products/' + productId, 204);
    assert.equal((await row('SELECT status FROM selling_ads WHERE id=?', [productId])).status, 'cancelled');
    assert(!(await catalog('GET', '/marketplace')).products.some(product => product.id === productId));
  });

  it('reads and updates seller settings and posts and rejects fulfillment offers', async () => {
    const buyer = actor(seller, 'seller');
    const grower = actor(farmer, 'farmer');
    await buyer('PUT', '/profile', 200, { location: 'Colombo' });
    const { data: { state } } = await buyer('GET', '/state');
    await buyer('PUT', '/notification-settings', 200, { ...state.notificationSettings, promotions: false });
    await buyer('POST', '/requirements', 400, { ...requirementForm, deadlineDate: 'bad' });
    const { data: { requirementId } } = await buyer('POST', '/requirements', 200, requirementForm);
    await grower('GET', '/requirements');
    await grower('POST', '/requirements/' + requirementId + '/fulfill', 400, { offeredQuantityKg: 0 });
    await grower('POST', '/requirements/' + requirementId + '/fulfill', 201, { offeredQuantityKg: 5, offeredPricePerKg: 100 });
    await grower('GET', '/fulfillments');
    const offer = await row('SELECT id FROM fulfillment_requests WHERE requirement_id=? AND farmer_id=?', [requirementId, farmer.id]);
    await buyer('POST', '/fulfillment-requests/' + offer.id + '/reject', 200, {});
    assert.equal((await row('SELECT status FROM fulfillment_requests WHERE id=?', [offer.id])).status, 'REJECTED');
  });

  it('publishes a requirement delivery only after product payment and never for self pickup', async () => {
    const buyer = actor(seller, 'seller');
    const grower = actor(await fixture('farmer', true), 'farmer');
    const driver = actor(transporter, 'transporter');
    await buyer('POST', '/requirements', 400, { ...requirementForm, deliveryMethod: 'unknown' });
    await buyer('POST', '/requirements', 400, { ...requirementForm, deliveryMethod: 'TRANSPORTATION', deliveryLocation: '  ' });
    for (const deliveryMethod of ['SELF_PICKUP', 'TRANSPORTATION']) {
      const productName = 'Delivery test ' + deliveryMethod;
      const { data: { requirementId, state } } = await buyer('POST', '/requirements', 200, {
        ...requirementForm, productName, deliveryMethod,
      });
      const requirement = state.requirements.find(item => item.id === requirementId);
      assert.equal(requirement.deliveryMethod, deliveryMethod);
      assert.equal(requirement.deliveryLocation, deliveryMethod === 'SELF_PICKUP' ? '' : 'Colombo');
      const list = await grower('GET', '/requirements');
      assert.equal(list.requirements.find(item => item.rawId === requirementId).deliveryMethod, deliveryMethod);
      const jobs = async () => (await driver('GET', '/jobs/available')).data.filter(job => job.cropName === productName);
      assert.equal((await jobs()).length, 0);
      await grower('POST', '/requirements/' + requirementId + '/fulfill', 201, { offeredQuantityKg: 5, offeredPricePerKg: 100 });
      const offer = await row('SELECT id FROM fulfillment_requests WHERE requirement_id=?', [requirementId]);
      const source = { kind: 'fulfillment', requestId: offer.id };
      const transport = { deliveryLocation: 'Colombo', requiredDate: '2099-01-01' };
      const api = actor(seller, 'stripe');
      await api('POST', '/product-payment', 409, { source, transport, checkoutId: randomUUID(),
        deliveryMethod: deliveryMethod === 'SELF_PICKUP' ? 'TRANSPORTATION' : 'SELF_PICKUP' });
      const checkoutId = randomUUID();
      const { data } = await api('POST', '/product-payment', 200, { checkoutId, source, deliveryMethod, transport });
      assert.equal((await jobs()).length, 0);
      const intent = intents.get(data.clientSecret);
      Object.assign(intent, { status: 'succeeded', amount_received: intent.amount });
      const result = await api('GET', '/payment-status/' + checkoutId);
      assert.equal(result.data.status, 'paid');
      await api('GET', '/payment-status/' + checkoutId);
      const open = await jobs();
      assert.equal(open.length, deliveryMethod === 'SELF_PICKUP' ? 0 : 1);
      if (open.length) {
        assert.equal(open[0].orderId, result.data.orderId);
        assert.equal(open[0].dropoff, 'Colombo');
        assert.equal(open[0].pickup, validRegistration.location);
        assert.equal(Number.parseFloat(open[0].weight), 5);
      }
    }
  });

  it('updates a listing only for its owner and rejects a stale stock edit', async () => {
    const productId = await newProduct(farmer, tinyPng);
    const endpoint = '/products/' + productId;
    const update = { ...productForm, name: 'Revised mango', quantity: 30, unitPrice: 150, expectedQuantity: 25 };
    const anotherFarmer = await fixture('farmer');
    await actor(anotherFarmer, 'farmer')('PUT', endpoint, 404, update);
    const owner = actor(farmer, 'farmer');
    await owner('PUT', endpoint, 400, { ...update, unitPrice: '1.001' });
    await owner('PUT', endpoint, 204, update);
    const edited = await row('SELECT title, price_per_kg, image_url FROM selling_ads WHERE id=?', [productId]);
    assert.equal(edited.title, 'Revised mango');
    assert.equal(Number(edited.price_per_kg), 150);
    assert.equal(edited.image_url, tinyPng);
    await owner('PUT', endpoint, 409, update);
    await owner('PUT', endpoint, 204, { ...update, expectedQuantity: 30, image: null });
    assert.equal((await row('SELECT image_url FROM selling_ads WHERE id=?', [productId])).image_url, null);
    await owner('DELETE', endpoint, 204);
    await owner('PUT', endpoint, 404, { ...update, expectedQuantity: 30 });
  });

  it('exercises a complete transport order and keeps payment milestones and stock consistent', async () => {
    const buyer = actor(seller, 'seller');
    const driver = actor(transporter, 'transporter');
    const driver2 = actor(otherTransporter, 'transporter');
    const product = await newProduct(farmer);
    await buyer('POST', '/orders', 404, {});
    const order = await newOrder(seller, product);
    const job = '/jobs/' + order.transportJobId;
    const readOrder = async () => (await buyer('GET', '/state')).data.state.orders.find(o => o.id === order.id);
    assert.equal(order.invoices.length, 1);
    const [productInvoice] = order.invoices;
    assert.equal(productInvoice.kind, 'product');
    assert.equal(productInvoice.payeeName, order.farmer.name);
    assert.equal(productInvoice.paidMinor, 60000);
    assert.equal(productInvoice.refundedMinor, 0);
    assert.match(productInvoice.transaction, /^TX-\d+$/);
    assert.ok(Date.parse(productInvoice.paidAt));
    assert.equal(productInvoice.status, 'Held in Escrow');
    assert.equal(productInvoice.payload, undefined);
    assert.equal(productInvoice.intent_id, undefined);
    const approve = '/transport-jobs/' + order.transportJobId + '/offers/';
    const receipt = '/orders/' + order.id + '/confirm-receipt';
    assert.equal(Number((await row('SELECT quantity_available FROM selling_ads WHERE id=?', [product])).quantity_available), 20);
    await driver('GET', '/home');
    await driver('GET', '/jobs/available?search=mango');
    await driver('GET', job);
    await driver('POST', job + '/offers', 400, { quotePrice: 0 });
    const { data: { offerId } } = await driver('POST', job + '/offers', 201, { quotePrice: 150, estimatedDelivery: '2 hours' });
    await driver('POST', job + '/offers', 409, { quotePrice: 150 });
    const second = (await driver2('POST', job + '/offers', 201, { quotePrice: 200 })).data.offerId;
    await buyer('POST', approve + second + '/reject', 200, {});
    const job2 = (await newOrder(seller, product)).transportJobId;
    const withdrawn = (await driver2('POST', '/jobs/' + job2 + '/offers', 201, { quotePrice: 200 })).data.offerId;
    await driver2('DELETE', '/offers/' + withdrawn);
    await driver('GET', '/offers');
    await driver('GET', '/offers/latest');
    await paidCheckout(seller, { jobId: order.transportJobId, offerId });
    const paid = await readOrder();
    assert.equal(paid.invoices.length, 2);
    const fee = paid.invoices.find(i => i.kind === 'transport');
    assert.notEqual(fee.transaction, productInvoice.transaction);
    assert.equal(fee.paidMinor, 15000);
    assert.equal(fee.status, 'Held in Escrow');
    assert.equal(fee.destination, 'Colombo');
    assert.equal(fee.payeeName, (await row('SELECT name FROM users WHERE id=?', [transporter.id])).name);
    assert.ok(fee.jobNumber);
    await driver('GET', '/jobs/active');
    await driver2('POST', job + '/pickup', 404, {});
    await buyer('POST', receipt, 409, {});
    await driver('PATCH', job + '/delivery', 404, {});
    await driver('PATCH', job + '/pickup', 200, {});
    await driver('PATCH', job + '/pickup', 409, {});
    await driver('POST', job + '/delivery', 404, {});
    await driver('PATCH', job + '/status', 403, { status: 'Delivered' });
    await actor(transporter, 'seller')('POST', receipt, 403, {});
    await actor(await fixture('seller'), 'seller')('POST', receipt, 404, {});
    assert.equal((await driver('GET', '/jobs/active')).data.status, 'In Transit');
    assert.deepEqual((await driver('GET', '/home')).data.paymentSummary, { pendingRelease: 'Rs. 150', thisMonth: 'Rs. 0' });
    assert.equal((await row("SELECT status FROM payments WHERE order_id=? AND payment_type='transport_fee'", [order.id])).status, 'Held in Escrow');
    assert.equal((await row("SELECT status FROM payments WHERE order_id=? AND payment_type='product_purchase'", [order.id])).status, 'Held in Escrow');
    await buyer('POST', receipt, 200, {});
    assert.deepEqual((await readOrder()).invoices.map(i => i.status), ['Released', 'Released']);
    await buyer('POST', receipt, 409, {});
    assert.equal((await driver('GET', '/jobs/active')).data, null);
    assert.deepEqual((await driver('GET', '/home')).data.paymentSummary, { pendingRelease: 'Rs. 0', thisMonth: 'Rs. 150' });
    const completedJob = await row('SELECT job_code, status, delivery_timestamp FROM transport_jobs WHERE id=?', [order.transportJobId]);
    assert.equal(completedJob.status, 'Delivered');
    assert.ok(completedJob.delivery_timestamp);
    assert.equal(Number((await row("SELECT COUNT(*) AS total FROM payments WHERE order_id=? AND status='Released' AND released_at IS NOT NULL", [order.id])).total), 2);
    assert.equal(Number((await row("SELECT COUNT(*) AS total FROM transporter_notifications WHERE transporter_id=? AND job_id=? AND type='payment'", [transporter.id,completedJob.job_code])).total), 1);
    assert.equal((await row('SELECT order_status FROM orders WHERE id=?', [order.id])).order_status, 'Completed');
    const notice = await row('SELECT id FROM seller_notifications WHERE seller_id=? LIMIT 1', [seller.id]);
    assert(notice);
    await buyer('POST', '/notifications/' + notice.id + '/read', 200, {});
    await buyer('POST', '/notifications/read-all', 200, {});
    const driverNotice = await row('SELECT id FROM transporter_notifications WHERE transporter_id=? LIMIT 1', [transporter.id]);
    assert(driverNotice);
    await driver('GET', '/notifications');
    await driver('PATCH', '/notifications/' + driverNotice.id + '/read', 200, {});
    await driver('PATCH', '/notifications/read-all', 200, {});
  });

  it('supports self-pickup and alternate transport pickup methods', async () => {
    const buyer = actor(seller, 'seller');
    const driver = actor(transporter, 'transporter');
    const productId = await newProduct(farmer);
    const order = await newOrder(seller, productId, 'SELF_PICKUP');
    await buyer('POST', '/orders/' + order.id + '/confirm-receipt', 200, {});
    async function assignJob() {
      const order = await newOrder(seller, productId);
      const job = '/jobs/' + order.transportJobId;
      const { data: { offerId } } = await driver('POST', job + '/offers', 201, { quotePrice: 120 });
      await paidCheckout(seller, { jobId: order.transportJobId, offerId });
      return job;
    }
    const job = await assignJob();
    await driver('POST', job + '/pickup', 200, {});
    await driver('PATCH', job + '/delivery', 404, {});
    const legacyJob = await assignJob();
    await driver('PATCH', legacyJob + '/status', 400, { status: 'Open' });
    await driver('PATCH', legacyJob + '/status', 200, { status: 'In Transit' });
  });

  it('persists transporter profile, bank, support, settings, and license CRUD', async () => {
    const driver = actor(transporter, 'transporter');
    await driver('GET', '/profile');
    await driver('PUT', '/profile', 400, {});
    await driver('PUT', '/profile', 400, { name: 'Updated driver', vehicleType: 'Unknown vehicle' });
    await driver('PUT', '/profile', 200, { name: 'Updated driver', vehicleType: 'Mini Lorry - 1.5 Ton', vehiclePlate: 'TEST-4444' });
    assert.equal((await driver('GET', '/profile')).data.vehicleType, 'Small Lorry');
    await driver('POST', '/profile/avatar', 400, {});
    await driver('POST', '/profile/avatar', 200, { avatarUrl: 'https://example.invalid/avatar.png' });
    await driver('DELETE', '/profile/avatar');
    assert.equal((await row('SELECT avatar_url FROM transporter_profiles WHERE user_id=?', [transporter.id])).avatar_url, null);
    const bank = { accountHolderName: 'Test driver', bankName: 'Test bank', branchName: 'Test branch', accountNumber: '12345678', accountType: 'Savings' };
    await driver('PUT', '/bank-details', 400, {});
    await driver('PUT', '/bank-details', 200, bank);
    await driver('POST', '/bank-details', 200, { ...bank, accountNumber: '87654321' });
    assert.equal((await driver('GET', '/bank-details')).data.accountNumber, '87654321');
    const settings = await driver('GET', '/notification-settings');
    await driver('PUT', '/notification-settings', 200, settings.data);
    await driver('POST', '/support/tickets', 400, {});
    await driver('POST', '/support/tickets', 201, { subject: 'Test issue', message: 'Test support message' });
    await driver('GET', '/support/tickets');
    await driver('PUT', '/vehicle-license', 400, {});
    await driver('PUT', '/vehicle-license', 200, { licenseNumber: 'TEST-L123', vehiclePlate: 'TEST-4444', vehicleType: 'Small Lorry', maxCapacityKg: 100 });
    await driver('GET', '/vehicle-license');
    await driver('POST', '/vehicle-license/documents', 400, { target: 'bad', uri: 'https://example.invalid/photo.png' });
    await driver('POST', '/vehicle-license/documents', 200, { target: 'licenseFront', uri: 'https://example.invalid/front.png' });
    await driver('PATCH', '/vehicle-license/documents', 200, { target: 'licenseBack', uri: 'https://example.invalid/back.png' });
  });

  it('exercises admin lists, user and admin creation, moderation, payment and suspension', async () => {
    const supervisor = await fixture('admin');
    await db.execute("INSERT INTO admin_accounts (user_id, admin_role, is_super_admin) VALUES (?, 'Supervisor', 1)", [supervisor.id]);
    // Issue a fresh JWT after establishing the administrative fixture.
    const { token } = await status('POST', '/api/admin/login', 200, { body: { email: supervisor.email, password: credentials.password } });
    const call = actor({ token }, 'admin');
    for (const route of ['/me', '/admins', '/users', '/ads', '/operations', '/payments', '/dashboard/stats', '/dashboard/charts']) {
      await call('GET', route);
    }
    await call('POST', '/create-admin', 400, {});
    await call('POST', '/create-admin', 201, { email: 'created-admin@example.com', name: 'Created admin', password: credentials.password });
    await call('POST', '/users', 400, {});
    const created = { email: 'created-farmer@example.com', name: 'Created farmer', role: 'farmer' };
    for (const password of [undefined, 'short', '        ', 'x'.repeat(73)]) {
      await call('POST', '/users', 400, { ...created, password });
    }
    const login = { email: created.email, password: credentials.password };
    await call('POST', '/users', 400, { ...created, ...login, role: 'admin' });
    await call('POST', '/users', 201, { ...created, ...login });
    await status('POST', '/api/auth/login', 200, { body: login });
    await call('DELETE', '/ads/999999', 404);
    await call('DELETE', '/ads/' + await newProduct(farmer), 200);
    const order = await newOrder(seller, await newProduct(farmer), 'SELF_PICKUP');
    const payment = await row('SELECT id FROM payments WHERE order_id=?', [order.id]);
    await call('PATCH', '/payments/' + payment.id + '/release', 200, {});
    await call('PATCH', '/payments/' + payment.id + '/release', 400, {});
    const suspended = await fixture('farmer');
    await call('PATCH', '/users/' + suspended.id + '/status', 200, { status: 'suspended' });
    await actor(suspended, 'farmer')('GET', '/dashboard', 403);
    await status('POST', '/api/auth/login', 403, { body: { email: suspended.email, password: credentials.password } });
  });

  it('accepts fulfillment only after verified payment and refunds a stale product quote', async () => {
    const buyer = actor(seller, 'seller');
    const api = actor(seller, 'stripe');
    const { data: { requirementId } } = await buyer('POST', '/requirements', 200, requirementForm);
    await actor(farmer, 'farmer')('POST', '/requirements/' + requirementId + '/fulfill', 201,
      { offeredQuantityKg: 5, offeredPricePerKg: 100 });
    const offer = await row('SELECT id FROM fulfillment_requests WHERE requirement_id=?', [requirementId]);
    const checkoutId = randomUUID();
    const request = { checkoutId, source: { kind: 'fulfillment', requestId: offer.id }, deliveryMethod: 'SELF_PICKUP' };
    const { data } = await api('POST', '/product-payment', 200, request);
    assert.equal((await api('POST', '/product-payment', 200, request)).data.clientSecret, data.clientSecret);
    assert.equal((await row('SELECT status FROM fulfillment_requests WHERE id=?', [offer.id])).status, 'PENDING');
    const intent = intents.get(data.clientSecret);
    Object.assign(intent, { status: 'succeeded', amount_received: 1 });
    await api('GET', '/payment-status/' + checkoutId, 409);
    intent.amount_received = intent.amount;
    await api('GET', '/payment-status/' + checkoutId);
    assert.equal((await row('SELECT status FROM fulfillment_requests WHERE id=?', [offer.id])).status, 'ACCEPTED');

    const productId = await newProduct(farmer);
    const stale = (await api('POST', '/product-payment', 200, {
      checkoutId: randomUUID(), source: { kind: 'product', productId, quantityKg: 2.25 }, deliveryMethod: 'SELF_PICKUP',
    })).data;
    const staleIntent = intents.get(stale.clientSecret);
    assert.equal(staleIntent.amount, 27000);
    await db.execute('UPDATE selling_ads SET price_per_kg=150 WHERE id=?', [productId]);
    Object.assign(staleIntent, { status: 'succeeded', amount_received: staleIntent.amount });
    assert.equal((await api('GET', '/payment-status/' + stale.checkoutId)).data.status, 'refunded');
    assert.equal(Number((await row('SELECT quantity_available FROM selling_ads WHERE id=?', [productId])).quantity_available), 25);
  });

  it('runs a Stripe sandbox card payment and refund', { skip: process.env.GREEN_HIVE_STRIPE_SMOKE !== '1' }, async t => {
    const key = require('dotenv').parse(readFileSync(path.resolve(__dirname, '../.env'))).STRIPE_SECRET_KEY;
    if (!key?.startsWith('sk_test_')) throw new Error('Sandbox secret required');
    const real = new (require('stripe'))(key);
    t.mock.method(stripe.paymentIntents, 'create', real.paymentIntents.create.bind(real.paymentIntents));
    t.mock.method(stripe.paymentIntents, 'retrieve', real.paymentIntents.retrieve.bind(real.paymentIntents));
    t.mock.method(stripe.refunds, 'create', real.refunds.create.bind(real.refunds));
    const api = actor(seller, 'stripe');
    const checkoutId = randomUUID();
    const productId = await newProduct(farmer);
    await api('POST', '/product-payment', 200, {
      checkoutId, source: { kind: 'product', productId, quantityKg: 5 }, deliveryMethod: 'SELF_PICKUP',
    });
    const { intent_id } = await row('SELECT intent_id FROM stripe_checkouts WHERE id=?', [checkoutId]);
    const confirmed = await real.paymentIntents.confirm(intent_id, { payment_method: 'pm_card_visa' });
    assert.equal(confirmed.status, 'succeeded');
    assert.equal(confirmed.livemode, false);
    try {
      const result = await api('GET', '/payment-status/' + checkoutId);
      assert.equal(result.data.status, 'paid');
      assert.equal(Number((await row('SELECT amount FROM payments WHERE order_id=?', [result.data.orderId])).amount), 600);
    } finally {
      const intent = confirmed;
      const refund = await actor(admin, 'admin')('POST', '/payments/stripe/' + checkoutId + '/refund', 200, {remarks:'Sandbox test', confirmed:true, amountMinor: intent.amount});
      assert.equal((await row('SELECT status FROM refund_requests WHERE id=?',[refund.data.id])).status, 'refunded');
    }
  });

  it('checks server prices, ownership, cancellation, duplicate delivery and full refunds', async () => {
    const api = actor(seller, 'stripe');
    const productId = await newProduct(farmer);
    const input = { source: { kind: 'product', productId, quantityKg: 2 }, deliveryMethod: 'SELF_PICKUP', amount: 1 };
    const cancelled = randomUUID();
    await api('POST', '/product-payment', 200, { ...input, checkoutId: cancelled });
    await api('POST', '/recover', 200, {});
    await api('POST', '/cancel/' + cancelled, 200, {});
    assert.equal(Number((await row('SELECT quantity_available FROM selling_ads WHERE id=?', [productId])).quantity_available), 25);
    const checkoutId = randomUUID();
    const { data } = await api('POST', '/product-payment', 200, { ...input, checkoutId });
    const intent = intents.get(data.clientSecret);
    assert.equal(intent.amount, 24000);
    await actor(await fixture('seller'), 'stripe')('GET', '/payment-status/' + checkoutId, 404);
    Object.assign(intent, { status: 'succeeded', amount_received: intent.amount });
    const payload = JSON.stringify({ type: 'payment_intent.succeeded', data: { object: intent } });
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET });
    const webhook = sig => fetch('http://127.0.0.1:' + server.address().port + '/api/stripe/webhook', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': sig }, body: payload,
    });
    assert.equal((await webhook('invalid')).status, 400);
    assert.equal((await webhook(signature)).status, 200);
    assert.equal((await webhook(signature)).status, 200);
    const result = await api('GET', '/payment-status/' + checkoutId);
    assert.equal(result.data.status, 'paid');
    const extra = { ...intent, id:intent.id+'_extra' };
    intents.set(extra.id,extra);
    const duplicate = JSON.stringify({ type:'payment_intent.succeeded', data:{object:extra} });
    const sig = stripe.webhooks.generateTestHeaderString({ payload:duplicate,secret:process.env.STRIPE_WEBHOOK_SECRET });
    for (let i=0;i<2;i++) {
      const delivered = await fetch('http://127.0.0.1:'+server.address().port+'/api/stripe/webhook',{
        method:'POST',headers:{'Content-Type':'application/json','Stripe-Signature':sig},body:duplicate,
      });
      assert.equal(delivered.status,200);
    }
    assert.equal((await row('SELECT status FROM stripe_checkouts WHERE intent_id=?',[extra.id])).status,'refunded');
    assert.equal((await row('SELECT status FROM stripe_checkouts WHERE id=?',[checkoutId])).status,'paid');
    assert.equal(Number((await row('SELECT quantity_available FROM selling_ads WHERE id=?', [productId])).quantity_available), 23);
    await actor(admin, 'admin')('POST', '/payments/stripe/' + checkoutId + '/refund', 200, {remarks:'Sandbox test', confirmed:true, amountMinor: intent.amount});
    assert.equal((await row('SELECT status FROM payments WHERE order_id=?', [result.data.orderId])).status, 'Refunded');
  });

  it('holds disputed payments, restricts access, handles evidence and nets partial refunds', async () => {
    const order = await newOrder(seller, await newProduct(farmer), 'SELF_PICKUP');
    const api = actor(seller,'refunds');
    const review = actor(admin,'refunds');
    const {data:{options}} = await api('GET','?orderId='+order.id);
    const paymentId = options[0].id;
    const input = {orderId:order.id,reason:'Damaged or spoiled',description:'Two kg damaged',lines:[{paymentId,amountMinor:24000}]};
    await api('POST','',400,input);
    await api('POST','',400,{...input,noPhotoReason:'Camera broken',lines:[{paymentId,amountMinor:999999}]});
    const {data:{id}} = await api('POST','',200,{...input,photos:['data:image/jpeg;base64,/9j/2Q==']});
    await api('POST','',409,{...input,noPhotoReason:'No camera'});
    await actor(admin,'admin')('PATCH','/payments/'+paymentId+'/release',400,{});
    await actor(seller,'seller')('POST','/orders/'+order.id+'/confirm-receipt',409,{});
    const cases = (await actor(farmer,'refunds')('GET','')).data.requests;
    const photo = cases.find(r=>r.id===id).evidence[0].id;
    await actor(farmer,'refunds')('GET','/photos/'+photo);
    await actor(transporter,'refunds')('GET','/photos/'+photo,404);
    await actor(transporter,'refunds')('POST','/'+id+'/reply',403,{});
    await actor(farmer,'refunds')('POST','/'+id+'/reply',200,{position:'agree',message:'Confirmed'});
    await api('POST','/admin/'+id,403,{});
    await review('POST','/admin/'+id,200,{action:'awaiting_response',remarks:'Please clarify'});
    await api('POST','/'+id+'/reply',200,{message:'Confirmed weight'});
    const approval = {action:'approved',remarks:'1 kg credited',amounts:{[paymentId]:12000}};
    await review('POST','/admin/'+id,200,approval);
    await review('POST','/admin/'+id,409,approval);
    const payment = await row('SELECT * FROM payments WHERE id=?',[paymentId]);
    assert.equal(payment.status,'Held in Escrow');
    assert.equal(Number(payment.amount),480);
    const updated = (await actor(seller, 'seller')('GET', '/state')).data.state.orders.find(o => o.id === order.id);
    assert.equal(updated.invoices[0].paidMinor, 60000);
    assert.equal(updated.invoices[0].refundedMinor, 12000);
    assert.equal((await row('SELECT status FROM refund_requests WHERE id=?',[id])).status,'partially_refunded');
    await actor(seller,'seller')('POST','/orders/'+order.id+'/confirm-receipt',200,{});
    await db.execute('UPDATE refund_delivery_times SET delivered_at=DATE_SUB(NOW(),INTERVAL 25 HOUR) WHERE order_id=?',[order.id]);
    await api('POST','',409,{...input,noPhotoReason:'None'});
  });

  it('rejects with a reason and restocks eligible pre-pickup cancellations exactly once', async () => {
    const product = await newProduct(farmer);
    const order = await newOrder(seller, product);
    const api = actor(seller,'refunds');
    const review = actor(admin,'refunds');
    const paymentId = (await row('SELECT id FROM payments WHERE order_id=?',[order.id])).id;
    const body = {orderId:order.id,reason:'Change of plans',description:'Cancel before pickup',lines:[{paymentId,amountMinor:60000}]};
    const first = (await api('POST','',200,body)).data.id;
    await review('POST','/admin/'+first,400,{action:'rejected'});
    await review('POST','/admin/'+first,200,{action:'rejected',remarks:'Please confirm'});
    const second = (await api('POST','',200,body)).data.id;
    await review('POST','/admin/'+second,200,{action:'approved',remarks:'Confirmed',restock:true,amounts:{[paymentId]:60000}});
    assert.equal((await row('SELECT order_status FROM orders WHERE id=?',[order.id])).order_status,'Cancelled');
    const cancelled = (await actor(seller, 'seller')('GET', '/state')).data.state.orders.find(o => o.id === order.id);
    assert.equal(cancelled.invoices[0].status, 'Refunded');
    assert.equal(cancelled.invoices[0].refundedMinor, 60000);
    assert.equal((await row('SELECT status FROM transport_jobs WHERE order_id=?',[order.id])).status,'Cancelled');
    assert.equal(Number((await row('SELECT quantity_available FROM selling_ads WHERE id=?',[product])).quantity_available),25);
  });

  it('keeps transport held on delivery, reconciles a combined refund and ignores repeated events', async t => {
    const order=await newOrder(seller,await newProduct(farmer));
    const api=actor(seller,'refunds');
    const review=actor(admin,'refunds');
    const driver=actor(transporter,'transporter');
    const job='/jobs/'+order.transportJobId;
    const {data:{offerId}}=await driver('POST',job+'/offers',201,{quotePrice:150});
    await paidCheckout(seller,{jobId:order.transportJobId,offerId});
    await driver('PATCH',job+'/pickup',200,{});
    const {data:{options}}=await api('GET','?orderId='+order.id);
    assert.equal(options.length,2);
    const fee=options.find(o=>o.type==='transport_fee').id;
    const product=options.find(o=>o.type==='product_purchase').id;
    const {data:{id}}=await api('POST','',200,{orderId:order.id,reason:'Other',description:'Missed delivery window',
      lines:[{paymentId:fee,amountMinor:5000},{paymentId:product,amountMinor:10000}]});
    await actor(seller,'seller')('POST','/orders/'+order.id+'/confirm-receipt',409,{});
    assert.equal((await row('SELECT status FROM payments WHERE id=?',[fee])).status,'Disputed');
    await actor(transporter,'refunds')('POST','/'+id+'/reply',200,{message:'Traffic delay',position:'agree'});
    assert.equal((await review('GET','/admin')).data.find(r=>r.id===id).lines.length,2);
    const make=stripe.refunds.create;
    let delayed;
    t.mock.method(stripe.refunds,'create',async input=>{
      const result=await make(input);
      if(input.amount!==5000)return result;
      delayed=result;
      return {...result,status:'pending'};
    });
    await review('POST','/admin/'+id,200,{action:'approved',remarks:'Verified',amounts:{[fee]:5000,[product]:10000}});
    assert.equal((await row('SELECT status FROM refund_requests WHERE id=?',[id])).status,'processing');
    const {applyRefund}=require('../src/controllers/refunds');
    await applyRefund(delayed);
    await applyRefund(delayed);
    assert.equal(Number((await row('SELECT amount FROM payments WHERE id=?',[fee])).amount),100);
    assert.equal(Number((await row('SELECT amount FROM payments WHERE id=?',[product])).amount),500);
    await actor(seller,'seller')('POST','/orders/'+order.id+'/confirm-receipt',200,{});
  });

  it('retries a failed refund once and ignores events for the failed attempt', async t => {
    const order = await newOrder(seller,await newProduct(farmer),'SELF_PICKUP');
    const api = actor(seller,'refunds');
    const review = actor(admin,'refunds');
    const paymentId = (await api('GET','?orderId='+order.id)).data.options[0].id;
    const {data:{id}} = await api('POST','',200,{orderId:order.id,reason:'Other',description:'Adjustment',
      lines:[{paymentId,amountMinor:2500}]});
    const make = stripe.refunds.create;
    const attempts = [];
    let failed;
    t.mock.method(stripe.refunds,'list',async()=>({has_more:false,data:[failed]}));
    t.mock.method(stripe.refunds,'create',async(input,options)=>{
      attempts.push(options.idempotencyKey);
      const result=await make(input);
      if(attempts.length===1) {
        failed={...result,id:'re_failed_'+id,status:'failed',failure_reason:'lost_or_stolen_card'};
        return failed;
      }
      return result;
    });
    await review('POST','/admin/'+id,200,{action:'approved',remarks:'Verified',amounts:{[paymentId]:2500}});
    assert.equal((await row('SELECT status FROM payments WHERE id=?',[paymentId])).status,'Disputed');
    await review('POST','/admin/'+id,200,{action:'sync'});
    await require('../src/controllers/refunds').applyRefund(failed);
    await review('POST','/admin/'+id,409,{action:'sync'});
    assert.equal(attempts.length,2);
    assert.notEqual(attempts[0],attempts[1]);
    assert.equal(Number((await row('SELECT amount FROM payments WHERE id=?',[paymentId])).amount),575);
  });

  it('records a successful HTTP response on every mounted method and path', () => {
    const missing = routes.map(route => route.method + ' ' + route.pattern).filter(route => !checkedRoutes.has(route));
    assert.deepEqual(missing, []);
  });

  it('protects order mutations from a different seller', async () => {
    const original = await newOrder(seller, await newProduct(farmer), 'SELF_PICKUP');
    const otherSeller = await fixture('seller');
    await actor(otherSeller, 'seller')('POST', '/orders/' + original.id + '/confirm-receipt', 404, {});
    assert.equal((await row('SELECT order_status FROM orders WHERE id=?', [original.id])).order_status, 'Payment Held');
  });

  it('prevents overselling when two buyers compete for the last units', async () => {
    const productId = await newProduct(farmer);
    await db.execute('UPDATE selling_ads SET quantity_available=5 WHERE id=?', [productId]);
    const otherSeller = await fixture('seller');
    const body = { source: { kind: 'product', productId, quantityKg: 5 }, deliveryMethod: 'SELF_PICKUP' };
    const responses = await Promise.all([seller, otherSeller].map(account =>
      request('POST', '/api/stripe/product-payment', { token: account.token, body: { ...body, checkoutId: randomUUID() } })));
    assert.deepEqual(responses.map(result => result.status).sort(), [200, 409]);
    const winner = responses.find(result => result.status === 200).data.data;
    const intent = intents.get(winner.clientSecret);
    Object.assign(intent, { status: 'succeeded', amount_received: intent.amount });
    await actor([seller, otherSeller][responses.findIndex(result => result.status === 200)], 'stripe')('GET', '/payment-status/' + winner.checkoutId);
    const product = await row('SELECT status, quantity_available FROM selling_ads WHERE id=?', [productId]);
    assert.equal(product.status, 'sold_out');
    assert.equal(Number(product.quantity_available), 0);
    assert.equal(Number((await row('SELECT COUNT(*) AS total FROM orders WHERE selling_ad_id=?', [productId])).total), 1);
  });

  // These are regression expectations. A failure points to an application defect, not a test fixture.
  it('rejects a suspended admin session', async () => {
    await db.execute("UPDATE users SET status='suspended' WHERE id=?", [admin.id]);
    await actor(admin, 'admin')('GET', '/users', 403);
  });

  it('refuses fulfillment after a requirement is closed', async () => {
    const { data: { requirementId } } = await actor(seller, 'seller')('POST', '/requirements', 200, requirementForm);
    await db.execute("UPDATE requirement_ads SET status='cancelled' WHERE id=?", [requirementId]);
    await actor(farmer, 'farmer')('POST', '/requirements/' + requirementId + '/fulfill', 409, { offeredQuantityKg: 5, offeredPricePerKg: 100 });
  });

  it('refuses another transporter access to an assigned job', async () => {
    const order = await newOrder(seller, await newProduct(farmer));
    await db.execute("UPDATE transport_jobs SET status='Assigned', transporter_id=? WHERE id=?", [transporter.id, order.transportJobId]);
    const result = await request('GET', '/api/transporter/jobs/' + order.transportJobId, { token: otherTransporter.token });
    assert([403, 404].includes(result.status), 'Expected an ownership rejection, got HTTP ' + result.status);
  });

  it('leaves newly entered bank details pending verification', async () => {
    await actor(otherTransporter, 'transporter')('PUT', '/bank-details', 200, { accountHolderName: 'Driver', bankName: 'Test bank', accountNumber: '12345678' });
    const account = await row('SELECT is_verified FROM transporter_bank_details WHERE transporter_id=?', [otherTransporter.id]);
    assert.equal(account.is_verified, 0);
  });

  it('restricts admin provisioning to a super-admin', async () => {
    const moderator = await fixture('admin');
    await db.execute("INSERT INTO admin_accounts (user_id, admin_role, is_super_admin) VALUES (?, 'Moderator', 0)", [moderator.id]);
    await actor(moderator, 'admin')('POST', '/create-admin', 403, {
      email: 'moderator-attempt@example.com', name: 'Test admin', password: credentials.password,
    });
  });

  it('prevents an admin from releasing the transport fee before seller confirmation', async () => {
    const paymentAdmin = await fixture('admin');
    const order = await newOrder(seller, await newProduct(farmer));
    const job = order.transportJobId;
    const { data: { offerId } } = await actor(transporter, 'transporter')('POST', '/jobs/' + job + '/offers', 201, { quotePrice: 125 });
    await paidCheckout(seller, { jobId: job, offerId });
    const fee = await row("SELECT id FROM payments WHERE order_id=? AND payment_type='transport_fee'", [order.id]);
    await actor(paymentAdmin, 'admin')('PATCH', '/payments/' + fee.id + '/release', 409, {});
    assert.equal((await row('SELECT status FROM payments WHERE id=?', [fee.id])).status, 'Held in Escrow');
    const productPayment = await row("SELECT status FROM payments WHERE order_id=? AND payment_type='product_purchase'", [order.id]);
    assert.equal(productPayment.status, 'Held in Escrow');
    assert.equal((await row('SELECT payment_status FROM orders WHERE id=?', [order.id])).payment_status, 'Held by Green Hive');
  });
});
