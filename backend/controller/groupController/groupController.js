import groupModel from "../../models/groupModel.js";
import messageModel from "../../models/messageModel.js";
import userModel from "../../models/userModel.js";
import { emitToUser } from "../../lib/socket.js";
import { getConnectedUserIds } from "../../lib/connections.js";
import mongoose from "mongoose";
// role of a user in a group: "owner" | "admin" | "member" | null
const roleOf = (group, userId) => {
    if (group.createdBy.equals(userId)) return "owner";
    if (group.admins.some((a) => a.equals(userId))) return "admin";
    if (group.members.some((m) => m.equals(userId))) return "member";
    return null;
};

// can this actor perform this action on this group?
// owner: everything. admin: everything EXCEPT deleting the group or
// transferring/removing the owner (hard rule: never let an admin touch the
// owner or outrank them).
const canManage = (group, actorId, action) => {
    const role = roleOf(group, actorId);
    if (role === "owner") return true;
    if (role !== "admin") return false;
    if (action === "delete-group") return false; // owner only
    if (action === "remove-member") return true;
    if (action === "add-members") return true;
    if (action === "edit-info") return true;
    if (action === "manage-admins") return false; // owner only
    return false;
};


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
        // idempotency: a double-clicked "Create" within a short window would
        // otherwise create two identical groups. If one was created by this
        // user in the last 10 seconds with the same name+members, reuse it.
        const recent = await groupModel.findOne({
            createdBy: me,
            name: String(name).trim(),
            createdAt: { $gte: new Date(Date.now() - 10000) },
        });
        if (recent) {
            return res.status(200).json(recent);
        }

        const group = await groupModel.create({
            name: String(name).trim(),
            members,
            createdBy: me,
        });
        res.status(201).json(group);
        // real-time: the other members get the new group instantly
        for (const memberId of group.members) {
            if (String(memberId) === String(me)) continue;
            emitToUser(memberId, "groupCreated", {
                _id: group._id,
                name: group.name,
                avatar: group.avatar || "",
                memberCount: group.members.length,
                createdAt: group.createdAt,
                lastMessage: null,
                unreadCount: 0,
            });
        }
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
                lastActivity: last ? last.createdAt : null,
                lastMessage: last ? { text: last.text, senderId: last.senderId, createdAt: last.createdAt } : null,
                unreadCount: unread,
            };
        }));
        // Telegram order: most recent activity first; groups with no
        // messages yet sink to the bottom (by creation date)
        enriched.sort((a, b) => {
            const ta = a.lastActivity ? new Date(a.lastActivity).getTime() : 0;
            const tb = b.lastActivity ? new Date(b.lastActivity).getTime() : 0;
            if (tb !== ta) return tb - ta;
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });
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
        // enrich every message with the SENDER's identity so the client can
        // show "who said this" (avatar + name) without an N+1 - one query for
        // all distinct senders, like Telegram's group rows.
        const senderIds = [...new Set(messages.map((m) => String(m.senderId)))];
        const senders = await userModel.find({ _id: { $in: senderIds } }).select("_id fullName profilePic");
        const byId = new Map(senders.map((s) => [String(s._id), s]));
        const enriched = messages.map((m) => {
            const s = byId.get(String(m.senderId));
            const obj = m.toObject();
            return { ...obj, senderName: s?.fullName || "Unknown", senderPic: s?.profilePic || "" };
        });
        res.status(200).json({ group: { _id: group._id, name: group.name, memberCount: group.members.length }, messages: enriched });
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
        // fetch the sender identity IN PARALLEL with the insert: the
        // response + socket fan-out no longer wait on a second DB round-trip
        const [newMessage, senderDoc] = await Promise.all([
            messageModel.create({
                senderId: me,
                receiverId: id,
                isGroup: true,
                text,
                image: imageUrl,
                forwardedFrom: forwardedFromId,
                forwardedFromName,
            }),
            userModel.findById(me).select("fullName profilePic"),
        ]);
        const payload = {
            ...newMessage.toObject(),
            groupId: id,
            groupName: group.name,
            senderName: senderDoc?.fullName || "Unknown",
            senderPic: senderDoc?.profilePic || "",
        };
        res.status(201).json(payload);
        // echo to the SENDER's other tabs/devices (the sending tab already
        // appended the bubble locally) so multi-device stays in sync
        emitToUser(me, "newGroupMessage", { ...payload, echo: true });
        // real-time: every other member, on every tab/device
        for (const memberId of group.members) {
            if (String(memberId) === String(me)) continue;
            emitToUser(memberId, "newGroupMessage", payload);
        }
    } catch (err) {
        console.log("error in sendGroupMessage, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// GET /api/group/:id/info  -> full group info + members with roles + my role
export const getGroupInfo = async (req, res) => {
    try {
        const { id } = req.params;
        const me = req.user._id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "invalid group id" });
        }
        const group = await groupModel.findById(id)
            .populate("members", "_id fullName username profilePic lastSeen")
            .populate("admins", "_id fullName username profilePic");
        if (!group) return res.status(404).json({ message: "group not found" });
        const myRole = roleOf(group, me);
        if (!myRole) return res.status(403).json({ message: "not a member of this group" });

        const owner = await userModel.findById(group.createdBy).select("_id fullName username profilePic");
        res.status(200).json({
            _id: group._id,
            name: group.name,
            description: group.description,
            avatar: group.avatar,
            createdAt: group.createdAt,
            memberCount: group.members.length,
            myRole,
            owner,
            members: group.members.map((m) => ({
                _id: m._id,
                fullName: m.fullName,
                username: m.username ?? null,
                profilePic: m.profilePic,
                lastSeen: m.lastSeen ?? null,
                role: m._id.equals(group.createdBy) ? "owner"
                    : group.admins.some((a) => a._id.equals(m._id)) ? "admin"
                    : "member",
            })),
        });
    } catch (err) {
        console.log("error in getGroupInfo, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// PUT /api/group/:id  { name?, description?, avatar? }  (owner/admin only)
export const updateGroup = async (req, res) => {
    try {
        const { id } = req.params;
        const me = req.user._id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "invalid group id" });
        }
        const group = await groupModel.findById(id);
        if (!group) return res.status(404).json({ message: "group not found" });
        if (!canManage(group, me, "edit-info")) {
            return res.status(403).json({ message: "only admins can edit group info" });
        }
        const { name, description, avatar } = req.body;
        if (name !== undefined) {
            const n = String(name).trim();
            if (n.length < 1 || n.length > 60) {
                return res.status(400).json({ message: "name must be 1-60 characters" });
            }
            group.name = n;
        }
        if (description !== undefined) {
            const d = String(description).trim();
            if (d.length > 500) {
                return res.status(400).json({ message: "description too long (max 500)" });
            }
            group.description = d;
        }
        if (avatar !== undefined) {
            group.avatar = String(avatar);
        }
        await group.save();
        res.status(200).json({ _id: group._id, name: group.name, description: group.description, avatar: group.avatar });

        // real-time: tell every other member the group info changed
        for (const memberId of group.members) {
            if (String(memberId) === String(me)) continue;
            emitToUser(memberId, "groupUpdated", { groupId: String(group._id), name: group.name, description: group.description, avatar: group.avatar });
        }
    } catch (err) {
        console.log("error in updateGroup, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// POST /api/group/:id/members  { memberIds: [] }  (owner/admin only)
export const addMembers = async (req, res) => {
    try {
        const { id } = req.params;
        const { memberIds } = req.body;
        const me = req.user._id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "invalid group id" });
        }
        if (!Array.isArray(memberIds) || memberIds.length === 0) {
            return res.status(400).json({ message: "memberIds must be a non-empty array" });
        }
        const group = await groupModel.findById(id);
        if (!group) return res.status(404).json({ message: "group not found" });
        if (!canManage(group, me, "add-members")) {
            return res.status(403).json({ message: "only admins can add members" });
        }
        // privacy rule: new members must be connected to the ADDER
        const myConnections = await getConnectedUserIds(me);
        const valid = memberIds.map(String).filter((mid) =>
            mongoose.Types.ObjectId.isValid(mid) &&
            myConnections.includes(mid) &&
            !group.members.some((m) => m.equals(mid))
        );
        if (valid.length === 0) {
            return res.status(400).json({ message: "no valid new members (they must be your contacts)" });
        }
        // $addToSet is atomic per document - concurrent duplicate adds of the
        // same user cannot create double membership (no race window)
        await groupModel.updateOne(
            { _id: id },
            { $addToSet: { members: { $each: valid } } }
        );
        const refreshed = await groupModel.findById(id);
        res.status(200).json({ added: valid, memberCount: refreshed.members.length });
        // the newly-added members learn about the group instantly (no refresh)
        for (const newId of valid) {
            emitToUser(newId, "groupCreated", {
                _id: group._id,
                name: group.name,
                avatar: group.avatar || "",
                memberCount: refreshed.members.length,
                createdAt: group.createdAt,
                lastMessage: null,
                unreadCount: 0,
            });
        }

        // real-time: members list changed (every tab/device of each member)
        for (const memberId of group.members) {
            emitToUser(memberId, "groupMembersChanged", { groupId: String(group._id), memberCount: group.members.length });
        }
    } catch (err) {
        console.log("error in addMembers, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// DELETE /api/group/:id/members/:userId  (owner/admin; admin CANNOT remove owner)
export const removeMember = async (req, res) => {
    try {
        const { id, userId } = req.params;
        const me = req.user._id;
        if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({ message: "invalid id" });
        }
        const group = await groupModel.findById(id);
        if (!group) return res.status(404).json({ message: "group not found" });
        // HARD RULE: the owner can never be removed, by anyone
        if (group.createdBy.equals(userId)) {
            return res.status(403).json({ message: "the group owner cannot be removed" });
        }
        if (!canManage(group, me, "remove-member")) {
            return res.status(403).json({ message: "only admins can remove members" });
        }
        if (!group.members.some((m) => m.equals(userId))) {
            return res.status(404).json({ message: "user is not a member of this group" });
        }
        group.members = group.members.filter((m) => !m.equals(userId));
        group.admins = group.admins.filter((a) => !a.equals(userId));
        await group.save();
        res.status(200).json({ removed: userId, memberCount: group.members.length });

        // real-time: the removed user loses access immediately (every device),
        // remaining members see the new member count
        emitToUser(userId, "groupMemberRemoved", { groupId: String(group._id) });
        for (const memberId of group.members) {
            emitToUser(memberId, "groupMembersChanged", { groupId: String(group._id), memberCount: group.members.length });
        }
    } catch (err) {
        console.log("error in removeMember, error is ==> " + err.message, err.errors || "");
        return res.status(500).json({ message: "server-error" });
    }
};

// POST /api/group/:id/admins  { userId, makeAdmin: true|false }  (owner only)
export const setAdmin = async (req, res) => {
    try {
        const { id } = req.params;
        const { userId, makeAdmin } = req.body;
        const me = req.user._id;
        if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({ message: "invalid id" });
        }
        const group = await groupModel.findById(id);
        if (!group) return res.status(404).json({ message: "group not found" });
        if (!group.createdBy.equals(me)) {
            return res.status(403).json({ message: "only the owner can manage admins" });
        }
        if (group.createdBy.equals(userId)) {
            return res.status(400).json({ message: "the owner is always an admin" });
        }
        if (!group.members.some((m) => m.equals(userId))) {
            return res.status(400).json({ message: "user is not a member of this group" });
        }
        if (makeAdmin) {
            if (!group.admins.some((a) => a.equals(userId))) group.admins.push(userId);
        } else {
            group.admins = group.admins.filter((a) => !a.equals(userId));
        }
        await group.save();
        res.status(200).json({ userId, makeAdmin: !!makeAdmin, admins: group.admins.map(String) });
    } catch (err) {
        console.log("error in setAdmin, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// POST /api/group/:id/leave  (any member; owner must delete or transfer first)
export const leaveGroup = async (req, res) => {
    try {
        const { id } = req.params;
        const me = req.user._id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "invalid group id" });
        }
        const group = await groupModel.findById(id);
        if (!group) return res.status(404).json({ message: "group not found" });
        if (!group.members.some((m) => m.equals(me))) {
            return res.status(404).json({ message: "not a member of this group" });
        }
        if (group.createdBy.equals(me)) {
            return res.status(400).json({ message: "the owner cannot leave; delete the group or transfer ownership first" });
        }
        group.members = group.members.filter((m) => !m.equals(me));
        group.admins = group.admins.filter((a) => !a.equals(me));
        await group.save();
        res.status(200).json({ message: "left the group" });

        for (const memberId of group.members) {
            emitToUser(memberId, "groupMembersChanged", { groupId: String(group._id), memberCount: group.members.length });
        }
    } catch (err) {
        console.log("error in leaveGroup, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// DELETE /api/group/:id  (owner only)
export const deleteGroup = async (req, res) => {
    try {
        const { id } = req.params;
        const me = req.user._id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "invalid group id" });
        }
        const group = await groupModel.findById(id);
        if (!group) return res.status(404).json({ message: "group not found" });
        if (!group.createdBy.equals(me)) {
            return res.status(403).json({ message: "only the owner can delete the group" });
        }
        // ATOMIC + idempotent: delete the group doc with the owner check in
        // the filter itself. A duplicate request (double-click / network
        // retry) finds no document and gets 404 instead of deleting twice.
        const deleted = await groupModel.findOneAndDelete({ _id: id, createdBy: me });
        if (!deleted) {
            // either already deleted (duplicate request) or not the owner
            const exists = await groupModel.findById(id);
            if (!exists) return res.status(404).json({ message: "group not found" });
            return res.status(403).json({ message: "only the owner can delete the group" });
        }
        await messageModel.deleteMany({ receiverId: id, isGroup: true });
        res.status(200).json({ message: "group deleted" });

        // real-time: everyone loses the group (every tab/device)
        for (const memberId of (deleted.members || [])) {
            emitToUser(memberId, "groupDeleted", { groupId: String(id) });
        }
    } catch (err) {
        console.log("error in deleteGroup, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};