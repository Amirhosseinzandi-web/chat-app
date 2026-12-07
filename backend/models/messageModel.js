import mongoose from "mongoose";




const messageSchema = new mongoose.Schema(
    {
        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "userModel",
            required: true
        },
        receiverId: {
            type: mongoose.Schema.Types.ObjectId,
            // may be a user id OR a group id (see groupModel); ref is kept for
            // user chats and ignored for groups
            ref: "userModel",
            required: true
        },
        // true when receiverId points at a group (Telegram-style group chat)
        isGroup: {
            type: Boolean,
            default: false
        },
        text: {
            trim: true,
            type: String,
        },
        image: {
            type: String
        },
        // users who hid this message ONLY for themselves ("delete for me", Telegram-style).
        // The message still exists for the other side.
        deletedFor: {
            type: [mongoose.Schema.Types.ObjectId],
            ref: "userModel",
            default: []
        },
        // Telegram-style reply: the message this one answers (optional)
        replyTo: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "messageModel",
            default: null
        },
        // set when the sender edited the text
        edited: {
            type: Boolean,
            default: false
        },
        // Telegram-style read receipts: WHO has actually SEEN this message.
        // Idempotent - an id can appear at most once, so re-reads and
        // re-syncs can never double-count.
        readBy: {
            type: [mongoose.Schema.Types.ObjectId],
            ref: "userModel",
            default: []
        },
        // Telegram-style forward provenance: set when this message was
        // forwarded from another chat. forwardedFromName is denormalized so
        // the label survives the original account being deleted.
        forwardedFrom: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "userModel",
            default: null
        },
        forwardedFromName: {
            type: String,
            default: null
        }
    },
    { timestamps: true }
)



const messageModel = mongoose.model("messageModel", messageSchema, "messages");


export default messageModel