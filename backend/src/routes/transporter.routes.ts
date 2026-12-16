import { pool } from '../config/db';
import { Router } from 'express';
import {
  getHomeScreenData,
  updateJobStatus,
  confirmJobPickup,
  confirmJobDelivery,
  getAvailableJobs,
  getActiveJob,
  getJobById,
  submitJobOffer,
  getMyOffers,
  withdrawOffer,
  getLatestOffer,
  getProfile,
  updateProfile,
  updateAvatar,
  removeAvatar,
  getBankDetails,
  updateBankDetails,
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getNotificationSettings,
  updateNotificationSettings,
  getSupportTickets,
  createSupportTicket,
  getVehicleLicense,
  updateVehicleLicense,
  updateVehicleLicenseDocument,
} from '../controllers/transporter.controller';
import { requireMarketplaceRole } from '../middleware/marketplaceAuth';
const authenticateToken = requireMarketplaceRole('transporter');

const router = Router();

// Dashboard Home Screen
router.get('/marketplace', authenticateToken, async (_req, res, next) => {
  try {
    const [products] = await pool.query(
      `SELECT a.id, a.title, a.category, a.location, a.quantity_available, a.unit, u.name AS farmer,
         CASE WHEN a.image_url LIKE 'data:image/%' THEN CONCAT('/farmer/products/', a.id, '/image?v=', UNIX_TIMESTAMP(a.updated_at)) ELSE a.image_url END AS image_url
       FROM selling_ads a JOIN users u ON u.id = a.farmer_id
       WHERE a.status = 'active' AND a.quantity_available > 0 ORDER BY a.created_at DESC, a.id DESC`,
    );
    res.json({ products });
  } catch (error) {
    next(error);
  }
});

router.get('/home', authenticateToken, getHomeScreenData);

// Active Job Endpoint (Must be registered before :id route)
router.get('/jobs/active', authenticateToken, getActiveJob);

// Available Jobs Endpoints
router.get('/jobs/available', authenticateToken, getAvailableJobs);

// Single Job Details & Offers
router.get('/jobs/:id', authenticateToken, getJobById);
router.post('/jobs/:id/offers', authenticateToken, submitJobOffer);

// Transporter My Offers Endpoints
router.get('/offers', authenticateToken, getMyOffers);
router.get('/offers/latest', authenticateToken, getLatestOffer);
router.delete('/offers/:id', authenticateToken, withdrawOffer);

// Update Status (Confirm pickup / Confirm delivery)
router.patch('/jobs/:id/status', authenticateToken, updateJobStatus);
router.patch('/jobs/:id/pickup', authenticateToken, confirmJobPickup);
router.post('/jobs/:id/pickup', authenticateToken, confirmJobPickup);
router.patch('/jobs/:id/delivery', authenticateToken, confirmJobDelivery);
router.post('/jobs/:id/delivery', authenticateToken, confirmJobDelivery);

// Profile Endpoints
router.get('/profile', authenticateToken, getProfile);
router.put('/profile', authenticateToken, updateProfile);

// Avatar Endpoints
router.post('/profile/avatar', authenticateToken, updateAvatar);
router.delete('/profile/avatar', authenticateToken, removeAvatar);

// Bank Details Endpoints
router.get('/bank-details', authenticateToken, getBankDetails);
router.put('/bank-details', authenticateToken, updateBankDetails);
router.post('/bank-details', authenticateToken, updateBankDetails);

// Notification Endpoints
router.get('/notifications', authenticateToken, getNotifications);
router.patch('/notifications/read-all', authenticateToken, markAllNotificationsRead);
router.patch('/notifications/:id/read', authenticateToken, markNotificationRead);

// Notification Settings Endpoints
router.get('/notification-settings', authenticateToken, getNotificationSettings);
router.put('/notification-settings', authenticateToken, updateNotificationSettings);

// Help & Support Endpoints
router.get('/support/tickets', authenticateToken, getSupportTickets);
router.post('/support/tickets', authenticateToken, createSupportTicket);

// Vehicle & Driver License Endpoints
router.get('/vehicle-license', authenticateToken, getVehicleLicense);
router.put('/vehicle-license', authenticateToken, updateVehicleLicense);
router.post('/vehicle-license/documents', authenticateToken, updateVehicleLicenseDocument);
router.patch('/vehicle-license/documents', authenticateToken, updateVehicleLicenseDocument);

export default router;
