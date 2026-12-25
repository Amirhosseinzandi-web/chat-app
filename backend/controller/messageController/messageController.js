import messageModel from "../../models/messageModel.js";
import userModel from "../../models/userModel.js";
import mongoose from "mongoose";
import { io, getReciverSocketId, getUserSocketMap, getUserSocketIds, emitToUser } from "../../lib/socket.js";
import { pushMessageIfOffline } from "../pushController/pushController.js";
import { areConnected, getConnectedUserIds } from "../../lib/connections.js";




// GET /api/message/users - the chat list.
//
// PRIVACY: this used to return every account in the database, so anyone who
// signed up saw all other users (and their names/photos) without any consent.
// Now it only returns people you are actually connected with: an accepted
// connection request, or a conversation you already had before this shipped.
// Reach new people by their @id through the friend search instead.
// GET /api/message/unread
// Exact badge numbers for MY conversations (Telegram-style). One aggregate;
// readBy membership makes it idempotent under any number of reloads.
export const getUnreadCounts = async (req, res) => {
    try {
        const myId = mongoose.Types.ObjectId.createFromHexString(String(req.user._id));
        const rows = await messageModel.aggregate([
            {
                $match: {
                    receiverId: myId,
                    deletedFor: { $ne: myId },
                },
            },
            { $project: { senderId: 1, readBy: 1 } },
            { $unwind: { path: "$readBy", preserveNullAndEmptyArrays: true } },
            { $match: { $expr: { $ne: ["$readBy", myId] } } },
            { $group: { _id: "$senderId", count: { $sum: 1 } } },
        ]);
        const counts = {};
        for (const row of rows) counts[String(row._id)] = row.count;
        res.status(200).json(counts);
    } catch (err) {
        console.log(`error in getUnreadCounts controller, error is ==> ${err}`);
        return res.status(500).json({ message: "server-error" });
    }
};

export const getUsersForSidebar = async (req, res) => {
    try {
        const loggedInUserId = req.user._id;
        const connectedIds = await getConnectedUserIds(loggedInUserId);

        const filteredUsers = await userModel
            .find({ _id: { $in: connectedIds } })
            .select("_id fullName username email profilePic createdAt lastSeen lastSeenVisibility");

        // last activity per contact: the most recent message in EITHER
        // direction (drives the Telegram-style "most recent on top" order)
        const myId = mongoose.Types.ObjectId.createFromHexString(String(loggedInUserId));
        const lastMsgRows = await messageModel.aggregate([
            {
                $match: {
                    $or: [{ senderId: myId }, { receiverId: myId }],
                    deletedFor: { $ne: myId },
                    isGroup: { $ne: true },
                },
            },
            { $sort: { createdAt: -1 } },
            {
                $group: {
                    _id: {
                        $cond: [{ $eq: ["$senderId", myId] }, "$receiverId", "$senderId"],
                    },
                    last: { $first: "$$ROOT" },
                },
            },
        ]);
        const lastByPeer = new Map();
        for (const row of lastMsgRows) {
            lastByPeer.set(String(row._id), {
                lastActivity: row.last.createdAt,
                lastMessage: { text: row.last.text || "", senderId: String(row.last.senderId), createdAt: row.last.createdAt },
            });
        }

        // unread badge per conversation, Telegram-style: messages THEY sent that
        // I have not opened yet. One aggregate, no N+1.
        const unreadRows = await messageModel.aggregate([
            {
                $match: {
                    receiverId: mongoose.Types.ObjectId.createFromHexString(String(loggedInUserId)),
                    deletedFor: { $ne: mongoose.Types.ObjectId.createFromHexString(String(loggedInUserId)) },
                },
            },
            { $project: { senderId: 1, readBy: 1 } },
            { $unwind: { path: "$readBy", preserveNullAndEmptyArrays: true } },
            {
                $match: {
                    $expr: { $ne: ["$readBy", mongoose.Types.ObjectId.createFromHexString(String(loggedInUserId))] },
                },
            },
            { $group: { _id: "$senderId", count: { $sum: 1 } } },
        ]);
        const unreadCounts = {};
        for (const row of unreadRows) unreadCounts[String(row._id)] = row.count;

        // Telegram rule: "nobody" means NOBODY sees the timestamp - including
        // the owner themself (they only ever see the vague "last seen
        // recently" label). So gate on BOTH the viewer's and the target's
        // visibility setting.
        const viewerIsNobody = req.user.lastSeenVisibility === "nobody";
        const enriched = filteredUsers.map((u) => {
            const obj = u.toObject();
            if (viewerIsNobody || obj.lastSeenVisibility === "nobody") {
                obj.lastSeen = null;
            }
            delete obj.lastSeenVisibility; // not needed by the client
            const last = lastByPeer.get(String(u._id));
            return {
                ...obj,
                unreadCount: unreadCounts[String(u._id)] || 0,
                lastActivity: last?.lastActivity || null,
                lastMessage: last?.lastMessage || null,
            };
        });
        // Telegram order: most recent conversation first; contacts without
        // any message sink to the bottom (stable by name then)
        enriched.sort((a, b) => {
            const ta = a.lastActivity ? new Date(a.lastActivity).getTime() : 0;
            const tb = b.lastActivity ? new Date(b.lastActivity).getTime() : 0;
            if (tb !== ta) return tb - ta;
            return String(a.fullName).localeCompare(String(b.fullName));
        });
        res.status(200).json(enriched);
    } catch (error) {
        console.log(`error in getUsersForSidebar controller, error is ==> ${error}`);
        return res.status(500).json({ message: "server-error" });
    }
}




export const getMessages = async (req, res) => {
    try {

        const { id: userToChatId } = req.params;
        const myId = req.user._id;

        if (!mongoose.Types.ObjectId.isValid(userToChatId)) {
            return res.status(400).json({ message: "invalid user id" });
        }
        // only contacts may open a conversation (Saved Messages always can)
        const allowed = await areConnected(myId, userToChatId);
        if (!allowed) {
            return res.status(403).json({ message: "not-connected" });
        }

        const messages = await messageModel.find({
            $or: [
                { senderId: myId, receiverId: userToChatId },
                { senderId: userToChatId, receiverId: myId }
            ]
        }).sort({ createdAt: 1 })

        // hide messages the viewer deleted "for me"
        const visible = messages.filter((m) => !m.deletedFor?.some((id) => id.equals(myId)))

        // opening the conversation = VIEWING it: mark the messages the other side
        // sent as read by ME. $addToSet keeps it idempotent (requirement 7), the
        // sender filter guarantees my own messages never count (requirement 5).
        const unreadIds = visible
            .filter((m) => String(m.senderId) !== String(myId))
            .filter((m) => !m.readBy?.some((id) => id.equals(myId)))
            .map((m) => m._id);
        if (unreadIds.length > 0) {
            await messageModel.updateMany(
                { _id: { $in: unreadIds } },
                { $addToSet: { readBy: myId } }
            );
            // the list the client receives already reflects the read state
            for (const m of visible) {
                if (unreadIds.some((id) => id.equals(m._id))) {
                    m.readBy = [...(m.readBy || []), myId];
                }
            }
        }

        // real-time read receipts: tell every sender whose messages I just
        // read that they are now seen (drives the double-tick on their side)
        const readSenders = [...new Set(unreadIds.map((id) => {
            const m = visible.find((x) => x._id.equals(id));
            return m ? String(m.senderId) : null;
        }).filter(Boolean))];
        for (const senderId of readSenders) {
            emitToUser(senderId, "messagesRead", {
                readerId: String(myId),
                messageIds: unreadIds.map(String),
            });
        }

        res.status(200).json(visible)

    } catch (err) {

        console.log(`error in getMessages controller, error is ==> ${err}`);
        return res.status(500).json({ message: "server-error" });

    }
}


export const sendMessage = async (req, res) => {
    try {

        const { text, imageUrl, replyTo, forwardedFrom } = req.body;
        const { id: receiverId } = req.params;
        const senderId = req.user._id;

        // validation: receiver must be a valid user id and exist; text must have a sane length
        if (!mongoose.Types.ObjectId.isValid(receiverId)) {
            return res.status(400).json({ message: "invalid receiver id" });
        }
        // parallelize the independent lookups (receiver + connection check)
        const [receiver, allowed] = await Promise.all([
            userModel.findById(receiverId).select("_id notificationsEnabled mutedChats"),
            areConnected(senderId, receiverId),
        ]);
        if (!receiver) {
            return res.status(404).json({ message: "receiver not found" });
        }
        // nobody can message a stranger: a connection request must be accepted first
        if (!allowed) {
            return res.status(403).json({ message: "not-connected" });
        }
        if (text && typeof text !== "string") {
            return res.status(400).json({ message: "invalid text" });
        }
        if (text && text.length > 2000) {
            return res.status(400).json({ message: "text too long" });
        }
        if (!text && !imageUrl) {
            return res.status(400).json({ message: "message is empty" });
        }

        // optional reply target must be a real message of THIS conversation
        let replyToId = null;
        if (replyTo) {
            if (!mongoose.Types.ObjectId.isValid(replyTo)) {
                return res.status(400).json({ message: "invalid replyTo id" });
            }
            const target = await messageModel.findById(replyTo).select("_id senderId receiverId deletedFor");
            const visibleToMe = target && !target.deletedFor?.some((x) => x.equals(senderId));
            const inConversation = target && (target.senderId.equals(senderId) || target.receiverId.equals(senderId));
            if (!visibleToMe || !inConversation) {
                return res.status(400).json({ message: "reply target not found" });
            }
            replyToId = target._id;
        }

        // forward provenance: the ORIGINAL message must exist and the sender
        // must be a party to it (they can only forward what they can see)
        let forwardedFromId = null;
        let forwardedFromName = null;
        if (forwardedFrom) {
            if (!mongoose.Types.ObjectId.isValid(forwardedFrom)) {
                return res.status(400).json({ message: "invalid forwardedFrom id" });
            }
            const orig = await messageModel.findById(forwardedFrom).select("_id senderId receiverId");
            const isParty = orig && (orig.senderId.equals(senderId) || orig.receiverId.equals(senderId));
            if (!isParty) {
                return res.status(403).json({ message: "cannot forward a message you are not part of" });
            }
            forwardedFromId = orig.senderId.equals(senderId) ? orig.receiverId : orig.senderId;
            const origSender = await userModel.findById(forwardedFromId).select("fullName");
            forwardedFromName = origSender?.fullName || "Unknown";
        }

        const newMessage = await messageModel.create({
            senderId,
            receiverId,
            text: text,
            image: imageUrl,
            replyTo: replyToId,
            forwardedFrom: forwardedFromId,
            forwardedFromName
        })

        res.status(201).json(newMessage)

        // real-time chat fan-out (best-effort, response already sent).
        // Receiver: EVERY live tab/device. Sender: every OTHER device (the
        // tab that sent it already appended the bubble locally).
        const receiverSocketids = getUserSocketIds(receiverId);
        // unreadCount is an OPTIMIZATION for the badge - compute it WITHOUT
        // blocking the emit (the old code awaited countDocuments first, which
        // delayed delivery by a full DB round-trip on every message)
        if (receiverSocketids.length > 0) {
            const payload = { ...newMessage.toObject() };
            for (const sid of receiverSocketids) io.to(sid).emit("newMessage", payload);
            messageModel.countDocuments({
                senderId: senderId,
                receiverId: receiverId,
                readBy: { $ne: receiver._id },
            }).then((receiverUnread) => {
                for (const sid of receiverSocketids) io.to(sid).emit("unreadBadge", { peerId: String(senderId), unreadCount: receiverUnread });
            }).catch(() => {});
        } else {
            // receiver is OFFLINE -> web push notification to all their devices
            // (honors app-level and per-chat mute; fire-and-forget)
            pushMessageIfOffline(receiver, newMessage).catch((e) =>
                console.log("offline push failed:", e.message)
            );
        }

        // echo to the SENDER's other tabs/devices so multi-device stays in sync
        // without a refresh (Saved Messages: skip the origin tab itself - the
        // HTTP response already appended the bubble there)
        emitToUser(senderId, "newMessage", { ...newMessage.toObject(), unreadCount: 0, echo: true })

    } catch (err) {
        console.log(`error in sendMessage controller, error is ==> ${err}`);
        return res.status(500).json({ message: "server-error" });
    }
}



// DELETE /api/message/:id   body: { scope: "me" | "all" }
// scope "me"  -> hides the message only for the current user (Telegram "delete for me")
// scope "all" -> deletes it for both sides (Telegram "delete for everyone").
// Rules (like Telegram):
//   - you can always delete your OWN messages (both scopes).
//   - you can delete "for me" any message in the conversation.
//   - "for everyone" on the OTHER person's message is NOT allowed here (Telegram only allows
//     it within 48h and only your own). We keep it simple: own messages only for "all".
export const deleteMessage = async (req, res) => {
    try {
        const { id: messageId } = req.params;
        const { scope } = req.body; // "me" | "all"
        const myId = req.user._id;

        if (!["me", "all"].includes(scope)) {
            return res.status(400).json({ message: "invalid scope" });
        }

        const message = await messageModel.findById(messageId);
        if (!message) {
            return res.status(404).json({ message: "message not found" });
        }

        // must be part of this user's conversation
        const isInConversation = message.senderId.equals(myId) || message.receiverId.equals(myId);
        if (!isInConversation) {
            return res.status(403).json({ message: "not your message" });
        }

        if (scope === "all") {
            // only the sender can delete for everyone
            if (!message.senderId.equals(myId)) {
                return res.status(403).json({ message: "you can only delete your own messages for everyone" });
            }
            await messageModel.findByIdAndDelete(messageId);

            res.status(200).json({ message: "deleted", scope });

            // notify the other side in real time (every tab/device)
            const otherId = message.senderId.equals(myId) ? message.receiverId : message.senderId;
            emitToUser(otherId, "messageDeleted", { messageId, scope: "all" });
        } else {
            // "me": add to deletedFor (idempotent)
            if (!message.deletedFor.some((x) => x.equals(myId))) {
                message.deletedFor.push(myId);
                await message.save();
            }
            res.status(200).json({ message: "deleted", scope });
        }
    } catch (err) {
        console.log(`error in deleteMessage controller, error is ==> ${err}`);
        return res.status(500).json({ message: "server-error" });
    }
}




// DELETE /api/message/clear/:id   body: { scope: "me" | "all" }
// Telegram-style "clear history" for a whole conversation.
// :id is the other user's id, OR your own id for Saved Messages.
// scope "me"  -> hides every message in the conversation for you only.
// scope "all" -> deletes every message in the conversation for both sides.
export const clearConversation = async (req, res) => {
    try {
        const { id: otherId } = req.params;
        const { scope } = req.body;
        const myId = req.user._id;

        if (!["me", "all"].includes(scope)) {
            return res.status(400).json({ message: "invalid scope" });
        }

        const isSaved = String(otherId) === String(myId);

        if (!isSaved && !mongoose.Types.ObjectId.isValid(otherId)) {
            return res.status(400).json({ message: "invalid user id" });
        }

        const query = isSaved
            ? { senderId: myId, receiverId: myId }
            : {
                $or: [
                    { senderId: myId, receiverId: otherId },
                    { senderId: otherId, receiverId: myId },
                ],
            };

        if (scope === "all") {
            const result = await messageModel.deleteMany(query);
            res.status(200).json({ message: "conversation cleared", deleted: result.deletedCount });
            if (!isSaved) {
                // real-time: the other side loses the conversation instantly
                emitToUser(otherId, "conversationCleared", { peerId: String(myId) });
            }
            return;
        }

        // "me": hide the conversation from my view only
        const result = await messageModel.updateMany(query, { $addToSet: { deletedFor: myId } });
        return res.status(200).json({ message: "conversation cleared for you", updated: result.modifiedCount });
    } catch (err) {
        console.log(`error in clearConversation controller, error is ==> ${err}`);
        return res.status(500).json({ message: "server-error" });
    }
}


// PUT /api/message/:id   body: { text }
// Telegram-style edit: only the sender, only the text, marks the message "edited".
// The other side gets the change live through the "messageEdited" socket event.
export const editMessage = async (req, res) => {
    try {
        const { id: messageId } = req.params;
        const { text } = req.body;
        const myId = req.user._id;

        if (typeof text !== "string" || !text.trim()) {
            return res.status(400).json({ message: "text is required" });
        }
        if (text.length > 2000) {
            return res.status(400).json({ message: "text too long" });
        }

        const message = await messageModel.findById(messageId);
        if (!message) {
            return res.status(404).json({ message: "message not found" });
        }
        if (!message.senderId.equals(myId)) {
            return res.status(403).json({ message: "you can only edit your own messages" });
        }
        if (message.image && !message.text) {
            return res.status(400).json({ message: "image-only messages cannot be edited" });
        }

        message.text = text.trim();
        message.edited = true;
        await message.save();

        res.status(200).json(message);

        // live update on the other side + the sender's other devices
        const otherId = message.receiverId.equals(myId) ? message.senderId : message.receiverId;
        emitToUser(otherId, "messageEdited", message);
        if (String(otherId) !== String(myId)) emitToUser(myId, "messageEdited", message);
    } catch (err) {
        console.log(`error in editMessage controller, error is ==> ${err}`);
        return res.status(500).json({ message: "server-error" });
    }
}
