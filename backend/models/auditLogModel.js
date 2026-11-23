import mongoose from "mongoose";

// Immutable trail for destructive actions. Append-only by convention:
// nothing in the API ever edits or removes entries.
const auditLogSchema = new mongoose.Schema(
    {
        action: { type: String, required: true },   // e.g. admin.reset.all
        actorEmail: { type: String, required: true },
        actorId: { type: mongoose.Schema.Types.ObjectId, ref: "userModel", required: true },
        details: { type: mongoose.Schema.Types.Mixed, default: {} },
        ip: { type: String, default: "" },
    },
    { timestamps: true }
);

const auditLogModel = mongoose.model("auditLogModel", auditLogSchema, "auditlogs");

export default auditLogModel;