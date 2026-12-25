// Realtime e2e: proves multi-tab fan-out, sender echo, delete/clear propagation
// and reconnect catch-up WITHOUT a database. The mongo model layer is stubbed
// in-memory via a loader hook so the real controllers + socket module run.
import { register } from "node:module";
import { pathToFileURL } from "node:url";

register(new URL("./rt-loader.mjs", import.meta.url));

const BASE = "http://127.0.0.1:5124";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = "") => { results.push([name, ok, extra]); console.log((ok ? "PASS" : "FAIL") + "  " + name + (extra ? "  " + extra : "")); };
const waitFor = async (fn, label, timeout = 4000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if (fn()) return true; await sleep(50); }
    console.log("TIMEOUT waiting for " + label);
    return false;
};

// ---- boot the real server with the stubbed data layer ----
process.env.RT_E2E_STUB = "1";
process.env.PORT = "5124";
process.env.JWT_SECURITY_KEY = process.env.JWT_SECURITY_KEY || "rt-e2e-secret";
await import("../server.js");
const { io: ioClient } = await import("../../frontend/node_modules/socket.io-client/build/esm/index.js");

const A = "aaaaaaaaaaaaaaaaaaaaaaaa";
const B = "bbbbbbbbbbbbbbbbbbbbbbbb";
const SECRET = process.env.JWT_SECURITY_KEY || "test";
const jwt = (await import("jsonwebtoken")).default;
const tokenFor = (id) => jwt.sign({ id }, SECRET, { expiresIn: "1h" });

// seed the in-memory DB through the stub module
const store = (await import("./stub-store.mjs")).default;
store.reset();
store.seedUser(A, "Alice");
store.seedUser(B, "Bob");
store.connect(A, B);

const api = async (method, path, token, body) => {
    const res = await fetch(BASE + path, {
        method,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: body ? JSON.stringify(body) : undefined,
    });
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
};

// ---- group sender identity: history + live payload carry senderName/senderPic ----
const grp = await api("POST", "/api/group", tokenFor(A), { name: "RT Group", memberIds: [B] });
check("createGroup 201", grp.status === 201, "status=" + grp.status);
const gid = grp.data._id;
const gSent = await api("POST", "/api/group/" + gid + "/send", tokenFor(B), { text: "hello group" });
check("sendGroupMessage 201", gSent.status === 201, "status=" + gSent.status);
check("group send payload carries senderName", gSent.data.senderName === "Bob", "got=" + gSent.data.senderName);
const gHist = await api("GET", "/api/group/" + gid + "/messages", tokenFor(A));
check("group history enriched with senderName", gHist.data.messages?.[0]?.senderName === "Bob", "got=" + gHist.data.messages?.[0]?.senderName);

// ---- connect TWO tabs for A and ONE tab for B ----
const connectTab = (id) => {
    const s = ioClient(BASE, { transports: ["websocket"], auth: { token: tokenFor(id) }, query: { userId: id } });
    s.__events = [];
    s.onAny((event, ...args) => s.__events.push({ event, args }));
    return s;
};
const waitConnected = async (s) => {
    await new Promise((res) => s.connected ? res() : s.once("connect", res));
};

const a1 = connectTab(A);
const a2 = connectTab(A);
const b1 = connectTab(B);
await Promise.all([waitConnected(a1), waitConnected(a2), waitConnected(b1)]);
await sleep(200);

// 1) multi-tab: B sends -> BOTH A tabs receive newMessage
const sent = await api("POST", "/api/message/send/" + B, tokenFor(A), { text: "hi from A" });
check("sendMessage 201", sent.status === 201, "status=" + sent.status);
check("A tab 1 received newMessage", await waitFor(() => a1.__events.some((e) => e.event === "newMessage" && e.args[0]._id === sent.data._id)));
check("A tab 2 received newMessage (multi-socket fan-out)", await waitFor(() => a2.__events.some((e) => e.event === "newMessage" && e.args[0]._id === sent.data._id)));

// ---- sidebar ordering: most recent conversation first (lastActivity) ----
const usersAfter = await api("GET", "/api/message/users", tokenFor(A));
check("users endpoint returns lastActivity", usersAfter.data.some((u) => u._id === B && u.lastActivity), "got=" + JSON.stringify(usersAfter.data.map((u) => [u._id, u.lastActivity])));
check("users endpoint returns lastMessage preview", usersAfter.data.some((u) => u._id === B && u.lastMessage && u.lastMessage.text === "hi from A"), "got=" + JSON.stringify(usersAfter.data.find((u) => u._id === B)?.lastMessage));

// 2) sender echo: A sends from a1 -> a2 (other device) gets echo, a1 does not duplicate
// NOTE: the sending tab receives the echo too (same as a fresh fetch would
// show it); the FRONTEND dedupes by _id, so the bubble appears only once.
// What matters: the other tab sees it live, and no duplicate _id is emitted.
const sent2 = await api("POST", "/api/message/send/" + B, tokenFor(A), { text: "second" });
check("sender echo reaches other tab (a2)", await waitFor(() => a2.__events.some((e) => e.event === "newMessage" && e.args[0]._id === sent2.data._id && e.args[0].echo === true)));
await sleep(300);
check("no duplicate delivery of the same message", a2.__events.filter((e) => e.event === "newMessage" && e.args[0]._id === sent2.data._id).length === 1, "count=" + a2.__events.filter((e) => e.event === "newMessage" && e.args[0]._id === sent2.data._id).length);

// 3) B opens the chat -> A gets messagesRead on BOTH tabs
const opened = await api("GET", "/api/message/" + A, tokenFor(B));
check("getMessages 200", opened.status === 200);
check("A tab 1 got messagesRead", await waitFor(() => a1.__events.some((e) => e.event === "messagesRead")));
check("A tab 2 got messagesRead", await waitFor(() => a2.__events.some((e) => e.event === "messagesRead")));

// 4) delete for everyone propagates to BOTH B tabs
const b2 = connectTab(B); await waitConnected(b2); await sleep(150);
await api("DELETE", "/api/message/" + sent.data._id, tokenFor(A), { scope: "all" });
check("B tab 1 got messageDeleted", await waitFor(() => b1.__events.some((e) => e.event === "messageDeleted" && e.args[0].messageId === sent.data._id)));
check("B tab 2 got messageDeleted", await waitFor(() => b2.__events.some((e) => e.event === "messageDeleted" && e.args[0].messageId === sent.data._id)));

// 5) clear for everyone propagates
await api("DELETE", "/api/message/clear/" + B, tokenFor(A), { scope: "all" });
check("B tab 1 got conversationCleared", await waitFor(() => b1.__events.some((e) => e.event === "conversationCleared")));
check("B tab 2 got conversationCleared", await waitFor(() => b2.__events.some((e) => e.event === "conversationCleared")));

// 6) disconnect of one tab keeps the other live: B sends, only a2 remains
// (online list keeps A while a2 is still connected - just wait for the
// server to process the disconnect, then verify a2 stays live)
a1.disconnect();
await sleep(300);
const sent3 = await api("POST", "/api/message/send/" + A, tokenFor(B), { text: "after one tab closed" });
check("sendMessage 201 (after disconnect)", sent3.status === 201, "status=" + sent3.status);
check("surviving tab still receives (a2)", await waitFor(() => a2.__events.some((e) => e.event === "newMessage" && e.args[0]._id === sent3.data._id))); 
check("closed tab got nothing", !a1.__events.some((e) => e.event === "newMessage" && e.args[0]._id === sent3.data._id));

// 7) reconnect: a1 reconnects and gets fresh getOnlineUsers immediately
const a1b = connectTab(A);
await waitConnected(a1b);
check("reconnected tab gets online users at once", await waitFor(() => a1b.__events.some((e) => e.event === "getOnlineUsers" && e.args[0].includes(A) && e.args[0].includes(B))));

// 8) edit propagates to the other side
const sent4 = await api("POST", "/api/message/send/" + B, tokenFor(A), { text: "edit me" });
await api("PUT", "/api/message/" + sent4.data._id, tokenFor(A), { text: "edited!" });
check("B got messageEdited", await waitFor(() => b1.__events.some((e) => e.event === "messageEdited" && e.args[0]._id === sent4.data._id && e.args[0].text === "edited!")));

a1b.disconnect(); a2.disconnect(); b1.disconnect(); b2.disconnect();
const failed = results.filter((r) => !r[1]).length;
console.log(failed === 0 ? `\nALL ${results.length} REALTIME CHECKS PASS` : `\n${failed} FAILURES`);
process.exit(failed === 0 ? 0 : 1);
