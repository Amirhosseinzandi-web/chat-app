import mongoose from "mongoose";

/**
 * One-time password reset codes. TTL on THIS collection only (10 minutes) -
 * unlike the users.tokens.time incident, the expireAfterSeconds lives on the
 * dedicated collection so documents here vanish, never user accounts.
 */
const passwordResetSchema = new mongoose.Schema(
    {
        email: { type: String, required: true, lowercase: true, trim: true },
        codeHash: { type: String, required: true },
        attempts: { type: Number, default: 0 },
        createdAt: { type: Date, default: Date.now, expires: 600 },
    },
    { versionKey: false }
);

const passwordResetModel = mongoose.model("passwordResetModel", passwordResetSchema, "passwordresets");

export default passwordResetModel;