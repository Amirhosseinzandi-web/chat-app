import { Server } from "socket.io";
import http from "http";
import express from "express";
import jwt from "jsonwebtoken";
import userModel from "../models/userModel.js";



const app = express()
const server = http.createServer(app);




const io = new Server(server, {
    cors: {
        origin: ["http://localhost:3000", "https://chat-app-frontend-ten-alpha.vercel.app"],
        credentials: true,
        allowedHeaders: ["Content-Type", "Authorization"]
    },
    transports: ['websocket', 'polling']
});




// used to store online users - userId -> SET of socket ids, because one user
// may have many tabs / devices at once. The old single-entry map let a
// second tab silently kill the first one: messages then went to only one
// tab and the other one only caught up after a page refresh.
const userSocketMap = {}


// legacy single-socket accessor: returns the FIRST live socket of the user.
// Prefer emitToUser() - it reaches EVERY tab/device of the user.
export const getReciverSocketId = (userId) => {
    return userSocketMap[String(userId)]?.values().next().value
}

// all live socket ids of a user (multi-tab / multi-device).
// Returns a SNAPSHOT array (a Set itself is not iterable by for..of in
// older engines, and callers must not mutate the live set while iterating).
export const getUserSocketIds = (userId) => [...(userSocketMap[String(userId)] || [])]

// real-time fan-out: deliver an event to EVERY live tab/device of a user.
// Call it AFTER res.json() (best-effort) so a socket hiccup can never
// re-enter the request handler.
export const emitToUser = (userId, event, payload) => {
    for (const sid of getUserSocketIds(userId)) {
        try { io.to(sid).emit(event, payload); } catch { /* a dead socket never blocks the fan-out */ }
    }
}

export const getUserSocketMap = () => userSocketMap



// authenticate the socket handshake with a JWT (auth.token) and derive userId from it.
// fallback: legacy clients may still pass userId in the handshake query.
io.use((socket, next) => {
    try {
        const token = socket.handshake.auth?.token;
        if (token) {
            const decoded = jwt.verify(token, process.env.JWT_SECURITY_KEY);
            socket.data.userId = decoded.id;
            return next();
        }

        // legacy fallback (deprecated): query-based identity. Remove once all clients send tokens.
        const { userId } = socket.handshake.query;
        if (userId) {
            socket.data.userId = userId;
            return next();
        }

        return next(new Error("authentication required"));
    } catch (err) {
        return next(new Error("authentication failed"));
    }
});



io.on("connection", (socket) => {
    const userId = socket.data.userId;
    if (userId) {
        if (!userSocketMap[userId]) userSocketMap[userId] = new Set();
        userSocketMap[userId].add(socket.id);
    }

    // tell THIS socket which users are online so it can render dots without
    // waiting for the next connect/disconnect event
    socket.emit("getOnlineUsers", Object.keys(userSocketMap))

    io.emit("getOnlineUsers", Object.keys(userSocketMap))


    socket.on("disconnect", () => {
        const remaining = userSocketMap[userId];
        if (remaining) {
            remaining.delete(socket.id);
            if (remaining.size === 0) {
                delete userSocketMap[userId];
                // last tab gone: stamp lastSeen so "last seen X" works (throttled:
                // only if >60s since the previous stamp, to avoid a write per tab-close)
                userModel.findById(userId).select("lastSeen").then((u) => {
                    if (!u) return;
                    const since = u.lastSeen ? Date.now() - new Date(u.lastSeen).getTime() : Infinity;
                    if (since > 60000) {
                        const stamp = new Date();
                        return userModel.findByIdAndUpdate(userId, { lastSeen: stamp }).then((updated) => {
                            if (!updated) return;
                            // respect the user's own privacy setting: only broadcast
                            // the timestamp when they allow contacts/everyone to see it
                            if (updated.lastSeenVisibility === "nobody") return;
                            io.emit("userLastSeen", { userId: String(userId), lastSeen: stamp });
                        }).catch(() => {});
                    }
                }).catch(() => {});
            }
        }
        io.emit("getOnlineUsers", Object.keys(userSocketMap))
    })

})




export { io, app, server }
