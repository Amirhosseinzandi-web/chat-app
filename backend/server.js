import "dotenv/config";
import cookieParser from "cookie-parser";
import express from "express";
import connectToDatabase from "./lib/db.js";
import { usersIntegrityCheck, dropUsersTtlKillerIndex } from "./lib/integrityGuard.js";
import { app, server } from "./lib/socket.js";
import authRoute from "./routes/authRoute.js";
import messageRoute from "./routes/messageRoute.js";
import adminRoute from "./routes/adminRoute.js";
import pushRoute from "./routes/pushRoute.js";
import friendRoute from "./routes/friendRoute.js";
import groupRoute from "./routes/groupRoute.js";
import { setVapidKeys } from "./lib/push.js";
import cors from "cors";






const corsOptions = {
    origin: ["http://localhost:3000", "https://chat-app-frontend-ten-alpha.vercel.app"],
    credentials: true,
    optionsSuccessStatus: 200,
    allowedHeaders: ["Content-Type", "Authorization"]
};


app.use(cors(corsOptions));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

await connectToDatabase();

// baseline + shrink detection for the users collection (see lib/integrityGuard.js)
usersIntegrityCheck();
// email provider check: prints which mail env vars are visible at boot
{
    const emailVars = ["EMAILJS_SERVICE_ID", "EMAILJS_TEMPLATE_ID", "EMAILJS_PUBLIC_KEY", "EMAILJS_PRIVATE_KEY", "BREVO_API_KEY", "BREVO_FROM", "MAIL_DIRECT", "MAIL_USER", "MAIL_PASS"];
    console.log("[mail] boot env: " + emailVars.map((v) => v + "=" + (process.env[v] ? "set" : "MISSING")).join(" "));
}
dropUsersTtlKillerIndex();


// *************Auth Routes*************************************

app.use("/api/auth", authRoute)
app.use("/api/message", messageRoute)
app.use("/api/admin", adminRoute)
app.use("/api/push", pushRoute)
app.use("/api/friend", friendRoute)
app.use("/api/group", groupRoute)

// initialize the VAPID keypair (generated once by scripts/generate-vapid-keys.js)
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    setVapidKeys(JSON.parse(process.env.VAPID_PRIVATE_KEY));
    console.log("VAPID push keys loaded");
} else {
    console.log("WARNING: VAPID keys missing - run scripts/generate-vapid-keys.js (push disabled)");
}

server.listen(process.env.PORT, () => {
    console.log(`server is running on port ${process.env.PORT}`);
})