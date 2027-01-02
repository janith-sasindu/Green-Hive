
import http from 'http';
import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { pool } from './config/db';
import adminRoutes from './routes/admin.routes';
import transporterRoutes from './routes/transporter.routes';
import farmerRoutes from './routes/farmer.routes';
import accountRoutes from './routes/account.routes';
import refunds from './controllers/refunds';
import stripeRoutes from './routes/stripeRoutes';
import { handleStripeWebhook } from './controllers/stripeController';
import sellerRoutes from './routes/seller.routes';
import chatRoutes from './routes/chat.routes';
import { initChatSocket } from './realtime/chatSocket';

dotenv.config();

const app: Application = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), handleStripeWebhook);
app.use('/api/auth', accountRoutes);

app.use('/api/farmer/products', express.json({ limit: '3mb' }));
app.use('/api/refunds', express.json({ limit: '4mb' }), refunds);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Admin Routes
app.use('/api/admin', adminRoutes);

// Transporter Routes
app.use('/api/transporter', transporterRoutes);

// Farmer Routes
app.use('/api/farmer', farmerRoutes);

// Seller Routes
app.use('/api/stripe', stripeRoutes);
app.use('/api/seller', sellerRoutes);

// Chat Routes
app.use('/api/chat', chatRoutes);

// Health Check
app.get('/api/health', (req: Request, res: Response) => {
  res.status(200).json({
    status: 'online',
    project: 'Green Hive REST API',
    sellerConfirmsDelivery: true,
    uptime: process.uptime(),
  });
});

// Legacy Health Check
app.get('/health', (req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: 'green-hive-backend',
  });
});

// Start Server & Test Database Connection
export function startServer(port: number | string = PORT, host?: string) {
  const server = http.createServer(app);
  initChatSocket(server);
  if (host) {
    server.listen(Number(port), host);
  } else {
    server.listen(port);
  }

  server.once('listening', async () => {
    const address = server.address();
    console.log(`🚀 Green Hive Backend listening on ${typeof address === 'object' ? address?.port : address}`);
    try {
      const connection = await pool.getConnection();
      console.log('✅ Database connection established.');
      connection.release();
    } catch (error) {
      console.error('❌ Database connection failed!');
      console.error((error as Error).message);
    }
  });
  return server;
}

if (require.main === module) startServer();

export { app };
