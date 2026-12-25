// Shared in-memory stub store for the realtime e2e test.
// Models are replaced by rt-loader.mjs with a tiny queryable fake.
const users = new Map();
const messages = new Map();
const friendRequests = [];
const groups = new Map();
let seq = 0;
const id = () => (++seq).toString(16).padStart(24, "0");
const now = () => new Date().toISOString();

export const store = {
    users, messages, friendRequests, groups,
    reset() { users.clear(); messages.clear(); friendRequests.length = 0; groups.clear(); seq = 0; },
    seedUser(_id, fullName, extra = {}) {
        const u = {
            _id, fullName, email: fullName.toLowerCase() + "@test.dev",
            profilePic: "", username: fullName.toLowerCase() + "_id",
            password: "x", role: "user", notificationsEnabled: true,
            mutedChats: {}, lastSeen: null, lastSeenVisibility: "contacts",
            tokens: [], createdAt: now(), updatedAt: now(), ...extra,
        };
        users.set(String(_id), u);
        return u;
    },
    connect(a, b) { friendRequests.push({ _id: id(), senderId: a, receiverId: b, status: "accepted" }); },
    seedMessage(m) { const doc = { _id: id(), createdAt: now(), updatedAt: now(), deletedFor: [], readBy: [], edited: false, isGroup: false, replyTo: null, forwardedFrom: null, forwardedFromName: null, ...m }; messages.set(doc._id, doc); return doc; },
};
export default store;
