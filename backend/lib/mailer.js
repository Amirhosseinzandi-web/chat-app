import nodemailer from "nodemailer";
import "dotenv/config";

/**
 * App mail.
 *
 * PRODUCTION (Render): SMTP egress is blocked from Render's region
 * (verified 2026-12-02: smtp.gmail.com 465 AND 587 both ETIMEDOUT from
 * the deployed instance), so production uses the Brevo transactional API
 * over plain HTTPS (port 443, always allowed). Free tier: 300 emails/day.
 * Env: BREVO_API_KEY (transmitter key), BREVO_FROM (verified sender email).
 *
 * LOCAL DEV: SMTP via Gmail App Password (MAIL_USER/MAIL_PASS) is kept
 * because it works from a laptop and needs no API key.
 *
 * sendMail() returns true/false and NEVER throws: mail must not break
 * requests; every failure is logged.
 */

let smtpTransporter = null;

const getSmtpTransporter = () => {
    if (smtpTransporter) return smtpTransporter;
    if (!process.env.MAIL_USER || !process.env.MAIL_PASS) return null;
    smtpTransporter = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 587,
        secure: false,
        auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
        connectionTimeout: 15000,
        socketTimeout: 30000,
    });
    console.log("[mail] local SMTP transporter ready for", process.env.MAIL_USER);
    return smtpTransporter;
};

const smtpTimeout = (ms, what) =>
    new Promise((_, reject) => {
        const t = setTimeout(() => reject(new Error("smtp " + what + " timeout (" + ms + "ms)")), ms);
        t.unref?.();
    });

const sendViaBrevo = async ({ to, subject, text, html }) => {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
            "api-key": process.env.BREVO_API_KEY,
            "Content-Type": "application/json",
            accept: "application/json",
        },
        body: JSON.stringify({
            sender: { name: "Chat App", email: process.env.BREVO_FROM },
            to: [{ email: to }],
            subject,
            htmlContent: html || "",
            textContent: text || "",
        }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error("brevo " + res.status + ": " + (body.message || res.statusText));
    }
    return body.messageId;
};

const sendViaSmtp = async ({ to, subject, text, html }) => {
    const t = getSmtpTransporter();
    if (!t) return null; // no local creds: treat as "not sent"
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
    return info.messageId;
};

export const sendMail = async ({ to, subject, text, html }) => {
    try {
        if (process.env.BREVO_API_KEY && process.env.BREVO_FROM) {
            const messageId = await sendViaBrevo({ to, subject, text, html });
            console.log("[mail] sent (brevo) to " + to + ": " + messageId);
            return true;
        }
        if (process.env.MAIL_USER && process.env.MAIL_PASS) {
            const messageId = await sendViaSmtp({ to, subject, text, html });
            if (!messageId) return false;
            console.log("[mail] sent (smtp) to " + to + ": " + messageId);
            return true;
        }
        console.log("[mail] no mail provider configured - message dropped");
        return false;
    } catch (err) {
        console.log("[mail] send failed to " + to + ":", err.message);
        return false;
    }
};