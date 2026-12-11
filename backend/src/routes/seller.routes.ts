import { Router } from 'express';
import { MarketplaceRequest, requireMarketplaceRole } from '../middleware/marketplaceAuth';
import * as seller from '../controllers/seller.controller';
import { SellerRequest } from '../controllers/seller.controller';

const router = Router();

router.use(requireMarketplaceRole('seller'));
router.use((req: SellerRequest & MarketplaceRequest, _res, next) => {
  req.sellerId = req.user!.id;
  next();
});

router.get('/state', seller.getState);
router.put('/profile', seller.updateProfile);
router.post('/requirements', seller.createRequirement);
router.post('/fulfillment-requests/:id/reject', seller.rejectFulfillmentRequest);
router.post('/orders', seller.placeOrder);
router.post('/orders/:id/confirm-receipt', seller.confirmReceipt);
router.post('/transport-jobs/:jobId/offers/:offerId/approve', seller.approveTransportOffer);
router.post('/transport-jobs/:jobId/offers/:offerId/reject', seller.rejectTransportOffer);
router.post('/notifications/read-all', seller.markAllNotificationsRead);
router.post('/notifications/:id/read', seller.markNotificationRead);
router.put('/notification-settings', seller.saveNotificationSettings);

export default router;
