import express from 'express';
import { protectRoute } from '../middlewares/protectRoute.js';
import { createGroup, getMyGroups, getGroupMessages, sendGroupMessage, getGroupInfo, updateGroup, addMembers, removeMember, setAdmin, leaveGroup, deleteGroup } from '../controller/groupController/groupController.js';

const router = express.Router();

router.post('/', protectRoute, createGroup)
router.get('/', protectRoute, getMyGroups)
router.get('/:id/messages', protectRoute, getGroupMessages)
router.post('/:id/send', protectRoute, sendGroupMessage)
router.get('/:id/info', protectRoute, getGroupInfo)
router.put('/:id', protectRoute, updateGroup)
router.post('/:id/members', protectRoute, addMembers)
router.delete('/:id/members/:userId', protectRoute, removeMember)
router.post('/:id/admins', protectRoute, setAdmin)
router.post('/:id/leave', protectRoute, leaveGroup)
router.delete('/:id', protectRoute, deleteGroup)

export default router;