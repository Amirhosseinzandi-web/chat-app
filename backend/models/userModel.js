import mongoose from "mongoose";
import jwt from "jsonwebtoken"
import _ from "lodash"
import bcrypt from "bcrypt"



const userSchema = new mongoose.Schema(
    {
        email: {
            type: String,
            required: true,
            unique: true
        },
        fullName: {
            type: String,
            required: true
        },
        password: {
            type: String,
            required: true,
            minLength: 6
        },
        profilePic: {
            type: String,
            default: ""
        },
        role: {
            type: String,
            enum: ["user", "admin"],
            default: "user"
        },
        username: {
            type: String,
            default: null,
            lowercase: true,
            trim: true
        },
        // notifications: false = no push at all (the app-level mute, like Telegram)
        notificationsEnabled: {
            type: Boolean,
            default: true
        },
        // chats muted one-by-one, e.g. { "<otherUser's id>": true }
        mutedChats: {
            type: Map,
            of: Boolean,
            default: {}
        },
        // last time the user was connected (Telegram-style "last seen")
        lastSeen: {
            type: Date,
            default: null
        },
        // privacy: who can see "last seen" - telegram-like granularity
        // "everyone" | "contacts" | "nobody"
        lastSeenVisibility: {
            type: String,
            enum: ["everyone", "contacts", "nobody"],
            default: "contacts"
        },
        tokens: [
            { tokenKey: String, time: { type: Date, default: Date.now } }
        ]
    },
    { timestamps: true }
);



userSchema.index({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: "string" } } });


// Mongoose 9: pre-save hooks are async-only (no next() callback).
userSchema.pre("save", async function () {
    if (this.isNew || this.isModified("password")) {
        const salt = await bcrypt.genSalt(10);
        this.password = await bcrypt.hash(this.password, salt);
    }
})


userSchema.methods.generateAuthToken = async function (res) {
    try {
        // housekeeping: keep only tokens from the last 7 days (old TTL index
        // on tokens.time used to delete the WHOLE user document instead)
        const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        if (this.tokens.length > 0) {
            this.tokens = this.tokens.filter((t) => new Date(t.time) > weekAgo);
        }
        const payload = { id: this._id };
        const token = jwt.sign(payload, `${process.env.JWT_SECURITY_KEY}`, { expiresIn: "7d" })
        this.tokens.push({ tokenKey: token })
        await this.save()
        res.cookie("jwt", token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production", // در تولید: true, در توسعه: false
            sameSite: process.env.NODE_ENV === "production" ? "None" : "Lax", // در تولید: None, در توسعه: Lax
            maxAge: 7 * 24 * 60 * 60 * 1000,
        });
        return token
    }
    catch (err) {
        console.log(`error in generateAuthToken model, error is ==> ${err}`);
    }
}


const userModel = mongoose.model("userModel", userSchema, "users");


export default userModel