import _ from "lodash";
import userModel from "../../models/userModel.js";
import bcrypt from "bcrypt"
import { io, getReciverSocketId } from "../../lib/socket.js"
import crypto from "crypto";
import { sendMail } from "../../lib/mailer.js";
import passwordResetModel from "../../models/passwordResetModel.js";

export const signUp = async (req, res) => {
    try {
        const userData = _.pick(req.body, ["fullName", "email", "password"]);
        if (!userData.email || !userData.password || !userData.fullName) {
            return res.status(400).json({ message: "all fields are required" });
        }
        if (userData.password.length < 6) {
            return res.status(400).json({ message: "weak password" });
        }
        const isUserExist = await userModel.findOne({ email: userData.email });
        if (isUserExist) {
            return res.status(400).json({ message: "user already exist" });
        }
        const user = await userModel.create(userData);
        if (user) {
            // generate auth token
            const token = await user.generateAuthToken(res);

            res.status(201).json({
                token,
                _id: user._id,
                fullName: user.fullName,
                email: user.email,
                username: user.username ?? null,
                profilePic: user.profilePic,
                role: user.role,
                createdAt: user.createdAt,
                lastSeen: user.lastSeen ?? null,
                lastSeenVisibility: user.lastSeenVisibility,
            });

        } else {
            return res.status(400).json({ message: "invalid user data" });
        }

    } catch (error) {
        console.log(`error in signUp controller, error is ==> ${error}`);
        return res.status(500).json({ message: "server-error" });
    }
}


export const login = async (req, res) => {
    try {
        const userData = _.pick(req.body, ["email", "password"]);
        const currentUser = await userModel.findOne({ email: userData.email });

        if (!currentUser) {
            return res.status(400).json({ message: "User not found." });
        }

        const isPasswordMatch = await bcrypt.compare(userData.password, currentUser.password);
        if (!isPasswordMatch) {
            return res.status(400).json({ message: "Invalid password" });
        }
        const token = await currentUser.generateAuthToken(res);
        res.status(200).json({
            token,
            _id: currentUser._id,
            fullName: currentUser.fullName,
            email: currentUser.email,
            username: currentUser.username ?? null,
            profilePic: currentUser.profilePic,
            role: currentUser.role,
            createdAt: currentUser.createdAt,
            lastSeen: currentUser.lastSeen ?? null,
            lastSeenVisibility: currentUser.lastSeenVisibility,
        });
    }
    catch (err) {
        console.log(`error in login controller, error is ==> ${err}`);
        return res.status(500).json({ message: "server-error" });
    }
}


export const logout = async (req, res) => {
    try {
        // res.cookie("jwt", "", { maxAge: 0 });
        const currentToken = req.token
        await userModel.findOneAndUpdate({ _id: req.user._id }, { $pull: { tokens: { tokenKey: currentToken } } });

        res.clearCookie("jwt", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: process.env.NODE_ENV === "production" ? "None" : "Lax",
        });

        res.status(200).json({ message: "logout success" });
    } catch (err) {
        console.log(`error in logout controller, error is ==> ${err}`);
        return res.status(500).json({ message: "server-error" });
    }
}


export const updateProfile = async (req, res) => {
    try {

        const { profilePic, fullName, email } = req.body;
        const userId = req.user._id;

        // at least one editable field must be present
        if (!profilePic && fullName === undefined && email === undefined) {
            return res.status(400).json({ message: "nothing to update" });
        }

        // build only the fields that are being changed
        const update = {};
        if (profilePic) update.profilePic = profilePic;

        if (fullName !== undefined) {
            const name = String(fullName).trim();
            if (name.length < 2 || name.length > 40) {
                return res.status(400).json({ message: "invalid-fullname" });
            }
            update.fullName = name;
        }

        if (email !== undefined) {
            const mail = String(email).trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
                return res.status(400).json({ message: "invalid-email" });
            }
            // email must stay unique across accounts (case-insensitive)
            const taken = await userModel.findOne({ email: mail, _id: { $ne: userId } }).select("_id");
            if (taken) return res.status(400).json({ message: "email-taken" });
            update.email = mail;
        }

        const updatedUser = await userModel.findByIdAndUpdate(
            userId,
            update,
            { new: true, select: "_id fullName email username profilePic createdAt" }
        );
        if (!updatedUser) {
            return res.status(404).json({ message: "user not found" });
        }
        res.status(200).json(updatedUser);

        // live refresh for connected clients only (never broadcast to strangers).
        // best-effort: the response is already sent, so NEVER let a socket or
        // network hiccup here re-enter the catch block (it would crash the
        // process with ERR_HTTP_HEADERS_SENT).
        try {
            const { getConnectedUserIds } = await import("../../lib/connections.js");
            const contactIds = await getConnectedUserIds(updatedUser._id);
            for (const contactId of contactIds) {
                const socketId = getReciverSocketId(contactId);
                if (socketId) {
                    io.to(socketId).emit("userUpdated", {
                        _id: updatedUser._id,
                        fullName: updatedUser.fullName,
                        email: updatedUser.email,
                        username: updatedUser.username,
                        profilePic: updatedUser.profilePic,
                    });
                }
            }
        } catch (liveErr) {
            console.log("userUpdated fan-out skipped:", liveErr?.message || liveErr);
        }

    } catch (err) {
        if (err?.code === 11000) {
            return res.status(400).json({ message: "email-taken" });
        }
        console.log(`error in updateProfile controller, error is ==> ${err}`);
        return res.status(500).json({ message: "server-error" });
    }
}



export const getAllUsers = async (req, res) => {
    try {
        const allUsers = await userModel.find({}).select("_id fullName email profilePic createdAt")
        res.json(allUsers)
    } catch (err) {
        console.log("error in get all users, error is ==>", err);
        return res.status(500).json({ message: "server-error" })
    }
}


export const checkAuth = (req, res) => {
    try {
        res.status(200).json(req.user);
    } catch (err) {
        console.log(`error in checkAuth controller, error is ==> ${err}`);
        return res.status(500).json({ message: "server-error" });
    }
}


// ---------- password management ----------

// POST /api/auth/change-password  (logged-in user)
export const changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        if (!currentPassword || !newPassword) {
            return res.status(400).json({ message: "both fields are required" });
        }
        if (String(newPassword).length < 6) {
            return res.status(400).json({ message: "new password must be at least 6 characters" });
        }
        const user = await userModel.findById(req.user._id).select("+password");
        if (!user) {
            return res.status(404).json({ message: "user not found" });
        }
        const ok = await bcrypt.compare(String(currentPassword), user.password);
        if (!ok) {
            return res.status(401).json({ message: "current password is wrong" });
        }
        user.password = String(newPassword); // pre-save hook hashes it
        user.tokens = []; // log out every other device
        await user.save();

        // fresh token for THIS device so the user stays logged in
        await user.generateAuthToken(res);

        // best-effort email notice, never block the response on it
        sendMail({
            to: user.email,
            subject: "Your Chat App password was changed",
            text: "Your password was just changed. If this was not you, contact support immediately.",
        }).catch(() => {});

        return res.status(200).json({ message: "password changed" });
    } catch (err) {
        console.log("error in changePassword, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// POST /api/auth/forgot-password  (public) - emails a 6-digit code
export const forgotPassword = async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({ message: "email is required" });
        }
        const user = await userModel.findOne({ email: String(email).toLowerCase().trim() });
        // always answer the same way: never reveal whether the account exists
        if (!user) {
            return res.status(200).json({ message: "if that account exists, a code was sent" });
        }
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
        const codeHash = await bcrypt.hash(code, 10);
        await passwordResetModel.deleteMany({ email: user.email }); // one active code per email
        await passwordResetModel.create({ email: user.email, codeHash });

        // Brevo is a fast HTTPS call (port 443, ~1s) so awaiting is safe
        // and lets the UI report a real failure instead of a silent drop.
        const sent = await sendMail({
            to: user.email,
            subject: "Your Chat App password reset code",
            text: "Your reset code is: " + code + " (valid for 10 minutes)",
            html: "<p>Your reset code is:</p><h2 style=\"letter-spacing:6px\">" + code + "</h2><p>Valid for 10 minutes. If you did not request this, ignore this email.</p>",
        });
        if (!sent) {
            return res.status(500).json({ message: "could not send email right now, try later" });
        }
        return res.status(200).json({ message: "if that account exists, a code was sent" });
    } catch (err) {
        console.log("error in forgotPassword, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};

// POST /api/auth/reset-password  (public) - verify code, set new password
export const resetPassword = async (req, res) => {
    try {
        const { email, code, newPassword } = req.body;
        if (!email || !code || !newPassword) {
            return res.status(400).json({ message: "email, code and newPassword are required" });
        }
        if (String(newPassword).length < 6) {
            return res.status(400).json({ message: "new password must be at least 6 characters" });
        }
        const record = await passwordResetModel.findOne({ email: String(email).toLowerCase().trim() }).sort({ createdAt: -1 });
        if (!record) {
            return res.status(400).json({ message: "no active reset code, request a new one" });
        }
        if (record.attempts >= 5) {
            await passwordResetModel.deleteMany({ email: record.email });
            return res.status(429).json({ message: "too many attempts, request a new code" });
        }
        const ok = await bcrypt.compare(String(code), record.codeHash);
        if (!ok) {
            record.attempts += 1;
            await record.save();
            return res.status(400).json({ message: "wrong code" });
        }
        const user = await userModel.findOne({ email: record.email });
        if (!user) {
            return res.status(404).json({ message: "user not found" });
        }
        user.password = String(newPassword);
        user.tokens = [];
        await user.save();
        await passwordResetModel.deleteMany({ email: record.email });
        return res.status(200).json({ message: "password reset, you can log in now" });
    } catch (err) {
        console.log("error in resetPassword, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};


// PUT /api/auth/last-seen-visibility  { visibility: "everyone"|"contacts"|"nobody" }
export const updateLastSeenVisibility = async (req, res) => {
    try {
        const { visibility } = req.body;
        if (!["everyone", "contacts", "nobody"].includes(visibility)) {
            return res.status(400).json({ message: "visibility must be everyone, contacts, or nobody" });
        }
        const updated = await userModel.findByIdAndUpdate(
            req.user._id,
            { lastSeenVisibility: visibility },
            { new: true, select: "lastSeenVisibility" }
        );
        res.status(200).json({ lastSeenVisibility: updated.lastSeenVisibility });
    } catch (err) {
        console.log("error in updateLastSeenVisibility, error is ==> " + err.message);
        return res.status(500).json({ message: "server-error" });
    }
};
