import nodemailer from "nodemailer";
import "dotenv/config";

/**
 * App mail - Gmail SMTP with an App Password (no third-party API service).
 * Required env: MAIL_USER (the gmail address), MAIL_PASS (the 16-char App
 * Password). Missing config degrades gracefully: sendMail returns false and
 * the app keeps working without email features.
 */
let transporter = null;

export const getTransporter = () => {
    if (transporter) return transporter;
    if (!process.env.MAIL_USER || !process.env.MAIL_PASS) {
        console.log("[mail] MAIL_USER/MAIL_PASS not set - email features disabled");
        return null;
    }
    transporter = nodemailer.createTransport({
        // 465 (implicit TLS) is blocked from Render's region; 587 +
        // STARTTLS is the standard workaround and is verified reachable
        host: "smtp.gmail.com",
        port: 587,
        secure: false,
        auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
        // hard limits: a stalled SMTP session must never hang the request
        connectionTimeout: 15000,
        socketTimeout: 30000,
    });
    console.log("[mail] gmail transporter ready for", process.env.MAIL_USER);
    return transporter;
};

const smtpTimeout = (ms, what) =>
    new Promise((_, reject) => {
        const t = setTimeout(() => reject(new Error("smtp " + what + " timeout (" + ms + "ms)")), ms);
        t.unref?.();
    });

export const sendMail = async ({ to, subject, text, html }) => {
    try {
        const t = getTransporter();
        if (!t) return false;
        const info = await Promise.race([
            t.sendMail({
                from: "Chat App <" + process.env.MAIL_USER + ">",
                to,
                subject,
                text,
                html,
            }),
            smtpTimeout(45000, "send"),
        ]);
        console.log("[mail] sent to " + to + ": " + info.messageId);
        return true;
    } catch (err) {
        console.log("[mail] send failed to " + to + ":", err.message);
        return false;
    }
};