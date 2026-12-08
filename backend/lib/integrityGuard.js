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

        // one-time backfill: users created before the lastSeenVisibility
        // field existed have it undefined - give them the schema default
        await db.collection("users").updateMany(
            { lastSeenVisibility: { $exists: false } },
            { $set: { lastSeenVisibility: "contacts" } }
        );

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
/**
 * THE ROOT CAUSE of the recurring account wipes ("هیچ وقت نفهمیدم"): a
 * TTL index on users.tokens.time with expireAfterSeconds=604800 (7 days).
 * Mongo TTL on an ARRAY field deletes the ENTIRE DOCUMENT once the newest
 * array element is older than the TTL - so every user who did not log in
 * for a week was auto-deleted by the database itself. The index was
 * probably created once in the Atlas UI ("expire my tokens") and no
 * source file ever contained it, which is why it survived every deploy.
 *
 * Fix: drop it at boot if it exists (self-healing), and keep the token
 * housekeeping in userModel.generateAuthToken instead.
 */
export const dropUsersTtlKillerIndex = async () => {
    try {
        const db = mongoose.connection.db;
        const idx = await db.collection("users").indexes();
        const killer = idx.find(
            (i) => i.name === "tokens.time_1" || (i.expireAfterSeconds !== undefined && i.key && i.key["tokens.time"] !== undefined)
        );
        if (killer) {
            await db.collection("users").dropIndex(killer.name);
            console.log(`!!! REMOVED KILLER TTL INDEX "${killer.name}" from users (was auto-deleting accounts after 7 days) !!!`);
            await db.collection("auditlogs").insertOne({
                action: "integrity.ttl-index-dropped",
                actorEmail: "system",
                details: { index: killer.name, droppedAt: new Date() },
            });
        }
    } catch (err) {
        console.log("ttl killer check skipped:", err.message);
    }
};