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
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
    });
    console.log("[mail] gmail transporter ready for", process.env.MAIL_USER);
    return transporter;
};

export const sendMail = async ({ to, subject, text, html }) => {
    try {
        const t = getTransporter();
        if (!t) return false;
        const info = await t.sendMail({
            from: `"Chat App" <${process.env.MAIL_USER}>`,
            to,
            subject,
            text,
            html,
        });
        console.log(`[mail] sent to ${to}: ${info.messageId}`);
        return true;
    } catch (err) {
        console.log(`[mail] send failed to ${to}:`, err.message);
        return false;
    }
};