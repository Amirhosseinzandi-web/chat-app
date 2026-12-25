// In-memory stand-in for a Mongoose model. Selected by the ?name= query the
// rt-loader injects. Implements only the query surface the controllers use.

import store from "./stub-store.mjs";

const params = new URLSearchParams(new URL(import.meta.url).search);
const kind = params.get("name") || "";

const coll = () => {
    if (kind === "userModel") return store.users;
    if (kind === "messageModel") return store.messages;
    if (kind === "groupModel") return store.groups;
    return store.friendRequests; // array-backed kinds (friend requests etc.)
};

// minimal matcher: equality, $ne, $in, $or, $gte (createdAt windows)
const matchCond = (docVal, cond) => {
    if (cond && typeof cond === "object" && !(cond instanceof Date) && !Array.isArray(cond)) {
        if ("$ne" in cond) return String(docVal) !== String(cond.$ne);
        if ("$in" in cond) return cond.$in.map(String).includes(String(docVal));
        if ("$gte" in cond) return new Date(docVal).getTime() >= new Date(cond.$gte).getTime();
        if ("$exists" in cond) return cond.$exists ? docVal !== undefined : docVal === undefined;
        if ("$type" in cond) return typeof docVal === cond.$type;
        if ("$ne" in cond) return String(docVal) !== String(cond.$ne);
        return true;
    }
    return String(docVal) === String(cond);
};

const matches = (doc, query) => {
    for (const [k, v] of Object.entries(query || {})) {
        if (k === "$or") { if (!v.some((sub) => matches(doc, sub))) return false; continue; }
        if (k === "$and") { if (!v.every((sub) => matches(doc, sub))) return false; continue; }
        if (!matchCond(doc[k], v)) return false;
    }
    return true;
};

const rows = () => {
    const c = coll();
    return Array.isArray(c) ? [...c] : [...c.values()];
};

// ObjectId-like: a string wrapper with .equals() (the controllers call it on
// senderId/receiverId/member ids) and the usual array helpers.
const oid = (v) => {
    const s = String(v);
    const o = new String(s);
    o.equals = (other) => String(other) === s;
    o.toString = () => s;
    o.valueOf = () => s;
    return o;
};

const docView = (doc) => {
    if (!doc) return null;
    const view = { ...doc };
    view._id = oid(doc._id);
    view.senderId = doc.senderId ? oid(doc.senderId) : doc.senderId;
    view.receiverId = doc.receiverId ? oid(doc.receiverId) : doc.receiverId;
    view.createdBy = doc.createdBy ? oid(doc.createdBy) : doc.createdBy;
    view.deletedFor = (doc.deletedFor || []).map(oid);
    view.readBy = (doc.readBy || []).map(oid);
    view.members = (doc.members || []).map(oid);
    view.admins = (doc.admins || []).map(oid);
    view.equals = (other) => String(doc._id) === String(other);
    view.toObject = () => { const { equals, toObject, ...rest } = view; return rest; };
    view.save = async () => { saveView(view); return view; };
    return view;
};

const saveView = (view) => {
    const c = coll();
    const copy = { ...view };
    delete copy.equals; delete copy.toObject; delete copy.save;
    copy._id = String(view._id); copy.senderId = view.senderId ? String(view.senderId) : view.senderId; copy.receiverId = view.receiverId ? String(view.receiverId) : view.receiverId; copy.createdBy = view.createdBy ? String(view.createdBy) : view.createdBy;
    copy.deletedFor = (view.deletedFor || []).map(String); copy.readBy = (view.readBy || []).map(String); copy.members = (view.members || []).map(String); copy.admins = (view.admins || []).map(String);
    if (Array.isArray(c)) {
        const i = c.findIndex((d) => String(d._id) === String(view._id));
        if (i >= 0) c[i] = copy; else c.push(copy);
    } else {
        c.set(String(view._id), copy);
    }
};

const applySelect = (view, fields) => {
    if (!fields || !view) return view;
    const keep = String(fields).split(/\s+/).filter(Boolean);
    const out = {};
    for (const f of keep) {
        if (f.startsWith("-")) continue;
        if (f in view) out[f] = view[f];
    }
    if (!keep.includes("-_id")) out._id = view._id;
    if (view.equals) out.equals = view.equals;
    if (view.senderId && typeof view.senderId === "object") out.senderId = view.senderId;
    if (view.receiverId && typeof view.receiverId === "object") out.receiverId = view.receiverId;
    if (keep.includes("-password")) delete out.password;
    out.toObject = () => { const { toObject, ...rest } = out; return rest; };
    out.save = async () => view;
    return out;
};

class Query {
    constructor(docs) { this._docs = docs; this._sort = null; this._limitN = null; this._selectFields = null; this._lean = false; }
    sort(spec) { this._sort = spec; return this; }
    limit(n) { this._limitN = n; return this; }
    select(f) { this._selectFields = f; return this; }
    populate() { return this; }
    lean() { this._lean = true; return this; }
    then(resolve, reject) { return Promise.resolve(this._exec()).then(resolve, reject); }
    async _exec() {
        let docs = [...this._docs];
        if (this._sort) {
            const [k, dir] = Object.entries(this._sort)[0];
            docs.sort((a, b) => (new Date(a[k]) - new Date(b[k])) * (dir === -1 ? -1 : 1));
        }
        if (this._limitN != null) docs = docs.slice(0, this._limitN);
        return docs.map((d) => this._lean ? d : applySelect(docView(d), this._selectFields));
    }
};

const findOneQuery = (docs) => {
    const q = new Query(docs);
    q.then = (resolve, reject) => Promise.resolve(q._exec()).then((arr) => (arr.length ? arr[0] : null)).then(resolve, reject);
    q._exec = async () => {
        let docs2 = [...q._docs];
        if (q._sort) { const [k, dir] = Object.entries(q._sort)[0]; docs2.sort((a, b) => (new Date(a[k]) - new Date(b[k])) * (dir === -1 ? -1 : 1)); }
        if (q._limitN != null) docs2 = docs2.slice(0, q._limitN);
        // applySelect must run per-doc HERE (not via Query._exec) so the
        // selected projection (e.g. "members name") actually applies
        return docs2.map((d) => applySelect(docView(d), q._selectFields));
    };
    return q;
};

// findById: the controllers chain .select("...") BEFORE awaiting, so the
// projection has to be captured on the returned Query (Query.select already
// does this) - the earlier custom select stub was redundant but harmless.

const model = {
    find(query = {}) { return new Query(rows().filter((d) => matches(d, query))); },
    findOne(query = {}) { return findOneQuery(rows().filter((d) => matches(d, query))); },
    findById(id) {
        const doc = rows().find((d) => String(d._id) === String(id));
        return findOneQuery(doc ? [doc] : []);
    },
    findByIdAndUpdate(id, update, opts = {}) {
        const doc = rows().find((d) => String(d._id) === String(id));
        if (!doc) return Promise.resolve(null);
        if (update.$set) Object.assign(doc, update.$set);
        else Object.assign(doc, update);
        doc.updatedAt = new Date().toISOString();
        const view = applySelect(docView(doc), opts.select);
        return Promise.resolve(opts.new ? view : view);
    },
    findOneAndUpdate(query, update, opts = {}) {
        const doc = rows().find((d) => matches(d, query));
        if (doc) { if (update.$set) Object.assign(doc, update.$set); else Object.assign(doc, update); doc.updatedAt = new Date().toISOString(); return Promise.resolve(applySelect(docView(doc), opts.select)); }
        if (opts.upsert) { const doc2 = { _id: Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0") + Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0") + Math.floor(Math.random() * 0xffff).toString(16).padStart(8, "0"), ...((update.$setOnInsert || {})), ...((update.$set || {})) }; const c = coll(); if (Array.isArray(c)) c.push(doc2); else c.set(doc2._id, doc2); return Promise.resolve(docView(doc2)); }
        return Promise.resolve(null);
    },
    findByIdAndDelete(id) {
        const c = coll();
        if (Array.isArray(c)) { const i = c.findIndex((d) => String(d._id) === String(id)); if (i < 0) return Promise.resolve(null); const [gone] = c.splice(i, 1); return Promise.resolve(docView(gone)); }
        const doc = c.get(String(id)); if (!doc) return Promise.resolve(null); c.delete(String(id)); return Promise.resolve(docView(doc));
    },
    findOneAndDelete(query) {
        const doc = rows().find((d) => matches(d, query));
        if (!doc) return Promise.resolve(null);
        const c = coll();
        if (Array.isArray(c)) { const i = c.findIndex((d) => String(d._id) === String(doc._id)); c.splice(i, 1); } else c.delete(String(doc._id));
        return Promise.resolve(docView(doc));
    },
    deleteOne(query) {
        const c = coll();
        if (Array.isArray(c)) { const i = c.findIndex((d) => matches(d, query)); if (i < 0) return Promise.resolve({ deletedCount: 0 }); c.splice(i, 1); return Promise.resolve({ deletedCount: 1 }); }
        for (const [k, v] of c) { if (matches(v, query)) { c.delete(k); return Promise.resolve({ deletedCount: 1 }); } }
        return Promise.resolve({ deletedCount: 0 });
    },
    deleteMany(query) {
        const c = coll();
        if (Array.isArray(c)) { const before = c.length; for (let i = c.length - 1; i >= 0; i--) if (matches(c[i], query)) c.splice(i, 1); return Promise.resolve({ deletedCount: before - c.length }); }
        let n = 0; for (const [k, v] of [...c]) { if (matches(v, query)) { c.delete(k); n++; } }
        return Promise.resolve({ deletedCount: n });
    },
    updateOne(query, update, opts = {}) {
        const doc = rows().find((d) => matches(d, query));
        if (!doc) return Promise.resolve({ matchedCount: 0, modifiedCount: 0 });
        if (update.$addToSet) {
            for (const [field, val] of Object.entries(update.$addToSet)) {
                const vals = val.$each || [val];
                doc[field] = [...new Set([...(doc[field] || []), ...vals.map(String)])];
            }
        }
        if (update.$set) Object.assign(doc, update.$set);
        if (update.$unset) { for (const k of Object.keys(update.$unset)) delete doc[k]; }
        return Promise.resolve({ matchedCount: 1, modifiedCount: 1 });
    },
    updateMany(query, update) {
        let n = 0;
        for (const doc of rows()) {
            if (!matches(doc, query)) continue;
            if (update.$addToSet) {
                for (const [field, val] of Object.entries(update.$addToSet)) {
                    const vals = val.$each || [val];
                    doc[field] = [...new Set([...(doc[field] || []), ...vals.map(String)])];
                }
            }
            if (update.$set) Object.assign(doc, update.$set);
            n++;
        }
        return Promise.resolve({ modifiedCount: n });
    },
    countDocuments(query = {}) { return Promise.resolve(rows().filter((d) => matches(d, query)).length); },
    async create(data) {
        // real ObjectIds are 24 hex chars - the controllers validate them
        // with ObjectId.isValid, so the stub ids must be hex too
        const doc = { _id: Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0") + Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0") + Math.floor(Math.random() * 0xffff).toString(16).padStart(8, "0"), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), deletedFor: [], readBy: [], edited: false, isGroup: false, ...data };
        const c = coll();
        if (Array.isArray(c)) c.push(doc); else c.set(doc._id, doc);
        return docView(doc);
    },
    async aggregate(pipeline) {
        // minimal support for the aggregations used by messageController:
        // $match -> $project -> $unwind -> $match -> $group, plus the new
        // last-activity pipeline ($sort + $group with $cond key + $first)
        let docs = rows();
        for (const stage of pipeline) {
            if (stage.$match) docs = docs.filter((d) => matches(d, stage.$match));
            else if (stage.$sort) {
                const [k, dir] = Object.entries(stage.$sort)[0];
                docs = [...docs].sort((a, b) => (new Date(a[k]) - new Date(b[k])) * (dir === -1 ? -1 : 1));
            } else if (stage.$group) {
                const map = new Map();
                const keySpec = stage.$group._id;
                const keyOf = (d) => {
                    if (typeof keySpec === "string") return d[keySpec.replace("$", "")];
                    if (keySpec && keySpec.$cond) {
                        // $cond: [ ["$eq", "$field", value], "$thenField", "$elseField" ]
                        const [cond, thenV, elseV] = keySpec.$cond;
                        const [field, mine] = [cond[1], cond[2]];
                        const val = d[String(field).replace("$", "")];
                        return String(val) === String(mine) ? d[String(thenV).replace("$", "")] : d[String(elseV).replace("$", "")];
                    }
                    return d._id;
                };
                for (const d of docs) {
                    const k = String(keyOf(d));
                    if (!map.has(k)) {
                        const out = { _id: keyOf(d) };
                        for (const [field, acc] of Object.entries(stage.$group)) {
                            if (field === "_id") continue;
                            if (acc.$sum === 1) out[field] = 0;
                            else if (acc.$first === "$$ROOT") out[field] = d;
                        }
                        map.set(k, out);
                    }
                    if (stage.$group.count && stage.$group.count.$sum === 1) map.get(k).count += 1;
                }
                docs = [...map.values()];
            } else if (stage.$unwind) {
                const path = stage.$unwind.path.replace("$", "");
                const out = [];
                for (const d of docs) {
                    const arr = d[path] || [];
                    if (arr.length === 0) { if (stage.$unwind.preserveNullAndEmptyArrays) out.push(d); }
                    else for (const v of arr) out.push({ ...d, [path]: v });
                }
                docs = out;
            } else if (stage.$project) { /* keep */ }
        }
        return docs;
    },
};

// userModel: password hashing + generateAuthToken used by auth flow
if (kind === "userModel") {
    model.generateAuthToken = async function (res) { return "stub-token"; };
}

export default model;