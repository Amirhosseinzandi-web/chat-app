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

const sendViaEmailJs = async ({ to, subject, text, html }) => {
    const res = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            service_id: process.env.EMAILJS_SERVICE_ID,
            template_id: process.env.EMAILJS_TEMPLATE_ID,
            user_id: process.env.EMAILJS_PUBLIC_KEY,
            accessToken: process.env.EMAILJS_PRIVATE_KEY,
            template_params: {
                to_email: to,
                subject,
                message: text || "",
                message_html: html || "",
            },
        }),
    });
    const body = await res.text();
    if (!res.ok) {
        throw new Error("emailjs " + res.status + ": " + body.slice(0, 200));
    }
    return "emailjs:" + res.status;
};

export const sendMail = async ({ to, subject, text, html }) => {
    try {
        if (process.env.EMAILJS_SERVICE_ID && process.env.EMAILJS_TEMPLATE_ID && process.env.EMAILJS_PUBLIC_KEY) {
            const messageId = await sendViaEmailJs({ to, subject, text, html });
            console.log("[mail] sent (emailjs) to " + to + ": " + messageId);
            return true;
        }
        if (process.env.MAIL_DIRECT === "1" && process.env.MAIL_USER && process.env.MAIL_PASS) {
            const messageId = await sendViaSmtp({ to, subject, text, html });
            if (!messageId) return false;
            console.log("[mail] sent (direct) to " + to + ": " + messageId);
            return true;
        }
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
        // DIAGNOSTIC: which provider vars exist? (never log values)
        const vars = ["EMAILJS_SERVICE_ID", "EMAILJS_TEMPLATE_ID", "EMAILJS_PUBLIC_KEY", "EMAILJS_PRIVATE_KEY", "BREVO_API_KEY", "BREVO_FROM", "MAIL_DIRECT", "MAIL_USER", "MAIL_PASS"];
        const state = vars.map((v) => v + "=" + (process.env[v] ? "set(len " + process.env[v].length + ")" : "MISSING")).join(" ");
        console.log("[mail] provider env state: " + state);
        console.log("[mail] no mail provider configured - message dropped");
        return false;
    } catch (err) {
        console.log("[mail] send failed to " + to + ":", err.message);
        return false;
    }
};