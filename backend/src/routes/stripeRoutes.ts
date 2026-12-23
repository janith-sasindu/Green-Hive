import { Router } from 'express';
import { requireMarketplaceRole } from '../middleware/marketplaceAuth';
import { startCheckout, checkPayment, recoverPayments } from '../controllers/stripeController';

const router = Router();
router.use(requireMarketplaceRole('seller'));
router.post('/product-payment', startCheckout('product'));
router.post('/transport-payment', startCheckout('transport'));
router.post('/recover', recoverPayments);
router.get('/payment-status/:id', checkPayment());
router.post('/cancel/:id', checkPayment(true));
export default router;
