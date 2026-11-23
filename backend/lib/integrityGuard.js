import mongoose from "mongoose";
import dotenv from "dotenv";

/**
 * Boot-time users-collection integrity guard.
 *
 * This app has suffered unexplained loss of the users collection (messages
 * survived, accounts vanished). Atlas M0 keeps no data-operations audit, so
 * we keep our own: on every boot the baseline of accounts is snapshotted; a
 * SHRINKING users collection is recorded loudly in auditlogs so the next
 * wipe at least leaves a fingerprint of WHEN it was noticed.
 */
export const usersIntegrityCheck = async () => {
    try {
        const db = mongoose.connection.db;
        const users = await db.collection("users").find({}, { projection: { email: 1 } }).toArray();
        const emails = users.map((u) => u.email).sort();

        const marker = await db.collection("auditlogs").findOne(
            { action: "integrity.baseline" },
            { sort: { createdAt: -1 } }
        );

        if (!marker) {
            await db.collection("auditlogs").insertOne({
                action: "integrity.baseline",
                actorEmail: "system",
                details: { count: users.length, emails },
                createdAt: new Date(),
            });
            console.log(`integrity baseline stored (${users.length} users)`);
            return;
        }

        const before = (marker.details && marker.details.emails) || [];
        const lost = before.filter((e) => !emails.includes(e));
        if (lost.length > 0) {
            await db.collection("auditlogs").insertOne({
                action: "integrity.users-lost",
                actorEmail: "system",
                details: { lost, before: before.length, now: users.length, detectedAt: new Date() },
            });
            console.log(`!!! USERS LOST SINCE LAST BOOT: ${lost.join(", ")} !!!`);
        }
        // refresh the baseline after every comparison
        await db.collection("auditlogs").insertOne({
            action: "integrity.baseline",
            actorEmail: "system",
            details: { count: users.length, emails },
            createdAt: new Date(),
        });
    } catch (err) {
        console.log("integrity check skipped:", err.message);
    }
};