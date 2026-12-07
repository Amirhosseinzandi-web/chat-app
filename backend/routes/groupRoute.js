import express from 'express';
import { protectRoute } from '../middlewares/protectRoute.js';
import { createGroup, getMyGroups, getGroupMessages, sendGroupMessage } from '../controller/groupController/groupController.js';

const router = express.Router();

router.post('/', protectRoute, createGroup)
router.get('/', protectRoute, getMyGroups)
router.get('/:id/messages', protectRoute, getGroupMessages)
router.post('/:id/send', protectRoute, sendGroupMessage)

export default router;