import mongoose from "mongoose";

/**
 * Telegram-style group: a named room many connected users can post into.
 * Messages in a group use receiverId = the group _id (same message model,
 * so unread/read receipts keep working per member).
 */
const groupSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
        description: { type: String, default: "", trim: true, maxlength: 500 },
        avatar: { type: String, default: "" },
        // admins alongside the owner (createdBy). Role checks always happen
        // server-side; the client only renders what the API says.
        admins: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: "userModel" }],
            default: [],
        },
        members: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: "userModel" }],
            default: [],
            validate: [(arr) => arr.length >= 1, "a group needs at least 1 member"],
        },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "userModel", required: true },
    },
    { timestamps: true }
);

const groupModel = mongoose.model("groupModel", groupSchema, "groups");

export default groupModel;