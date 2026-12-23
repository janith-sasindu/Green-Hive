import { Router } from 'express';
import { requireMarketplaceRoles } from '../middleware/marketplaceAuth';
import {
  deleteConversationForUser,
  findOrCreateConversation,
  getConversationMessages,
  getUserPresenceStatus,
  listConversations,
  markConversationRead,
  markMessageRead,
  sendMessage,
} from '../controllers/chat.controller';

const router = Router();

router.use(requireMarketplaceRoles(['farmer', 'seller']));

router.get('/conversations', listConversations);
router.post('/conversations', findOrCreateConversation);
router.get('/conversations/:conversationId/messages', getConversationMessages);
router.delete('/conversations/:conversationId', deleteConversationForUser);
router.patch('/conversations/:conversationId/read', markConversationRead);

router.post('/messages', sendMessage);
router.patch('/messages/:messageId/read', markMessageRead);

router.get('/users/:userId/status', getUserPresenceStatus);

export default router;
