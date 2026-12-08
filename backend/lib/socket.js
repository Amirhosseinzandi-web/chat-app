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




export const getReciverSocketId = (userId) => {
    return userSocketMap[userId]
}

export const getUserSocketMap = () => userSocketMap



// used to store online users
const userSocketMap = {}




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
    if (userId) userSocketMap[userId] = socket.id

    io.emit("getOnlineUsers", Object.keys(userSocketMap))


    socket.on("disconnect", () => {
        // only remove the mapping if it still points to this socket (handles multi-tab/multi-device)
        if (userSocketMap[userId] === socket.id) {
            delete userSocketMap[userId]
            // stamp lastSeen so "last seen X" works (throttled: only if >60s
            // since the previous stamp, to avoid a write per tab-close)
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
        io.emit("getOnlineUsers", Object.keys(userSocketMap))
    })

})




export { io, app, server }
