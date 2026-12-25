import mongoose from "mongoose";

const connectToDatabase = async () => {
    try {
        await mongoose.connect(process.env.CHAT_APP_API_URL, {
            // wait longer than the default 30s? No - the default is fine; but if Atlas/DNS is
            // temporarily unreachable we want a clear error instead of a crash.
            serverSelectionTimeoutMS: 30000,
        });
        console.log("connected to database");
        return true;
    } catch (err) {
        console.error("error connecting to database:", err.message);
        // RT_E2E_STUB=1: the realtime e2e test runs with an in-memory data
        // layer, so a real MongoDB connection is not required to boot.
        if (process.env.RT_E2E_STUB === "1") {
            console.log("[rt-e2e] database skipped (stubbed data layer)");
            return false;
        }
        process.exit(1);
    }
}


export default connectToDatabase
