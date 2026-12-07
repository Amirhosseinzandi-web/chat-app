import groupModel from "../../models/groupModel.js";
import messageModel from "../../models/messageModel.js";
import userModel from "../../models/userModel.js";
import { io, getReciverSocketId, getUserSocketMap } from "../../lib/socket.js";
import { getConnectedUserIds } from "../../lib/connections.js";
import mongoose from "mongoose";

// POST /api/group  { name, memberIds: [] }
export const createGroup = async (req, res) => {
    try {
        const { name, memberIds } = req.body;
        const me = req.user._id;
        if (!name || !String(name).trim()) {
            return res.status(400).json({ message: "group name is required" });
        }
        if (!Array.isArray(memberIds)) {
            return res.status(400).json({ message: "memberIds must be an array" });
        }
        // only connected users can be added (privacy rule of this app)
        const myConnections = await getConnectedUserIds(me);
        const validMembers = [...new Set(memberIds.map(String))].filter((id) => myConnections.includes(id));
        const members = [...new Set([String(me), ...validMembers])];
        if (members.length < 2) {
            return res.status(400).json({ message: "a group needs at least one other member" });
        }
        const group = await groupModel.create({
            name: String(name).trim(),
            members,
            createdBy: me,
        });
        res.status(201).json(group);
    } catch (err) {
        console.log("error in createGroup, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// GET /api/group  -> my groups (with member count + last message preview)
export const getMyGroups = async (req, res) => {
    try {
        const me = req.user._id;
        const groups = await groupModel.find({ members: me })
            .select("name avatar members createdBy createdAt")
            .sort({ updatedAt: -1 });
        // attach last message + unread count per group
        const enriched = await Promise.all(groups.map(async (g) => {
            const last = await messageModel.findOne({ receiverId: g._id, isGroup: true })
                .sort({ createdAt: -1 })
                .select("text senderId createdAt");
            const unread = await messageModel.countDocuments({
                receiverId: g._id,
                isGroup: true,
                senderId: { $ne: me },
                readBy: { $ne: me },
            });
            return {
                _id: g._id,
                name: g.name,
                avatar: g.avatar,
                memberCount: g.members.length,
                createdAt: g.createdAt,
                lastMessage: last ? { text: last.text, senderId: last.senderId, createdAt: last.createdAt } : null,
                unreadCount: unread,
            };
        }));
        res.status(200).json(enriched);
    } catch (err) {
        console.log("error in getMyGroups, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// GET /api/group/:id/messages  -> group message history
export const getGroupMessages = async (req, res) => {
    try {
        const { id } = req.params;
        const me = req.user._id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "invalid group id" });
        }
        const group = await groupModel.findById(id).select("members name");
        if (!group) return res.status(404).json({ message: "group not found" });
        if (!group.members.some((m) => m.equals(me))) {
            return res.status(403).json({ message: "not a member of this group" });
        }
        const messages = await messageModel.find({ receiverId: id, isGroup: true })
            .sort({ createdAt: 1 });
        // mark received group messages as read by me
        await messageModel.updateMany(
            { receiverId: id, isGroup: true, senderId: { $ne: me }, readBy: { $ne: me } },
            { $addToSet: { readBy: me } }
        );
        res.status(200).json({ group: { _id: group._id, name: group.name, memberCount: group.members.length }, messages });
    } catch (err) {
        console.log("error in getGroupMessages, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// POST /api/group/:id/send  { text, imageUrl, forwardedFrom }
export const sendGroupMessage = async (req, res) => {
    try {
        const { id } = req.params;
        const { text, imageUrl, forwardedFrom } = req.body;
        const me = req.user._id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "invalid group id" });
        }
        const group = await groupModel.findById(id).select("members name");
        if (!group) return res.status(404).json({ message: "group not found" });
        if (!group.members.some((m) => m.equals(me))) {
            return res.status(403).json({ message: "not a member of this group" });
        }
        if (!text && !imageUrl) {
            return res.status(400).json({ message: "message is empty" });
        }
        if (text && text.length > 2000) {
            return res.status(400).json({ message: "text too long" });
        }
        // forward provenance (same rules as 1:1)
        let forwardedFromId = null;
        let forwardedFromName = null;
        if (forwardedFrom) {
            if (!mongoose.Types.ObjectId.isValid(forwardedFrom)) {
                return res.status(400).json({ message: "invalid forwardedFrom id" });
            }
            const orig = await messageModel.findById(forwardedFrom).select("_id senderId receiverId");
            const isParty = orig && (orig.senderId.equals(me) || orig.receiverId.equals(me));
            if (!isParty) return res.status(403).json({ message: "cannot forward a message you are not part of" });
            forwardedFromId = orig.senderId.equals(me) ? orig.receiverId : orig.senderId;
            const origSender = await userModel.findById(forwardedFromId).select("fullName");
            forwardedFromName = origSender?.fullName || "Unknown";
        }
        const newMessage = await messageModel.create({
            senderId: me,
            receiverId: id,
            isGroup: true,
            text,
            image: imageUrl,
            forwardedFrom: forwardedFromId,
            forwardedFromName,
        });
        res.status(201).json(newMessage);
        // real-time: emit to every online member except the sender
        const socketMap = getUserSocketMap();
        for (const memberId of group.members) {
            if (String(memberId) === String(me)) continue;
            const sid = socketMap[String(memberId)];
            if (sid) {
                io.to(sid).emit("newGroupMessage", { ...newMessage.toObject(), groupId: id, groupName: group.name });
            }
        }
    } catch (err) {
        console.log("error in sendGroupMessage, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};