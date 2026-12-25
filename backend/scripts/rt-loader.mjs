// Node module loader hook: replaces the Mongoose models with in-memory fakes
// so the REAL controllers + REAL socket server can be exercised end-to-end
// without a database. Used only by rt-e2e.mjs.
import { pathToFileURL } from "node:url";

// (unused; models are stubbed by fake-model.mjs, selected via ?name=)

export async function resolve(specifier, context, next) {
    const models = [
        "userModel", "messageModel", "friendRequestModel",
        "notificationModel", "groupModel", "pushSubscriptionModel",
        "passwordResetModel", "auditLogModel",
    ];
    if (specifier.endsWith("/models/" + "") || /\/models\/[a-zA-Z]+Model\.js$/.test(specifier)) {
        const name = specifier.split("/").pop().replace(".js", "");
        if (models.includes(name)) {
            return { url: new URL("./fake-model.mjs?name=" + name, import.meta.url).href, shortCircuit: true };
        }
    }
    return next(specifier, context);
}
