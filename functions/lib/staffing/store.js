"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DELETE_FIELD = exports.SERVER_TIMESTAMP = void 0;
exports.createMemoryStore = createMemoryStore;
const errors_1 = require("./errors");
/** Replaced with a Firestore server timestamp when the write is saved. */
exports.SERVER_TIMESTAMP = Symbol('serverTimestamp');
/** Removes one field. Only valid in an update, matching FieldValue.delete(). */
exports.DELETE_FIELD = Symbol('deleteField');
const keyOf = (collection, id) => `${collection}/${id}`;
function resolveSentinels(value) {
    if (value === exports.SERVER_TIMESTAMP)
        return 'SERVER_TIMESTAMP';
    if (value === exports.DELETE_FIELD)
        throw new errors_1.ActionError('Cannot store a delete marker.');
    if (value === null || typeof value !== 'object')
        return value;
    if (Array.isArray(value))
        return value.map(resolveSentinels);
    const out = {};
    for (const [key, child] of Object.entries(value)) {
        if (child !== undefined)
            out[key] = resolveSentinels(child);
    }
    return out;
}
function applyField(doc, path, value) {
    let cursor = doc;
    for (let i = 0; i < path.length - 1; i++) {
        const key = path[i];
        const next = cursor[key];
        if (next == null || typeof next !== 'object' || Array.isArray(next))
            cursor[key] = {};
        cursor = cursor[key];
    }
    const leaf = path[path.length - 1];
    if (value === exports.DELETE_FIELD)
        delete cursor[leaf];
    else
        cursor[leaf] = value;
}
function compareValues(a, b) {
    const left = stampMillis(a);
    const right = stampMillis(b);
    if (left !== null && right !== null)
        return left - right;
    const as = a == null ? '' : String(a);
    const bs = b == null ? '' : String(b);
    return as < bs ? -1 : as > bs ? 1 : 0;
}
function stampMillis(value) {
    if (value instanceof Date)
        return value.getTime();
    if (value && typeof value === 'object' && typeof value.toDate === 'function') {
        const date = value.toDate();
        return date instanceof Date ? date.getTime() : null;
    }
    return null;
}
/** In-memory Firestore stand-in. Writes inside a transaction are kept only when the function returns. */
function createMemoryStore(initial = {}) {
    const docs = new Map();
    for (const [collection, entries] of Object.entries(initial)) {
        for (const [id, data] of Object.entries(entries))
            docs.set(keyOf(collection, id), structuredClone(data));
    }
    let sequence = 0;
    function listFrom(source, collection, query) {
        let rows = [];
        const prefix = `${collection}/`;
        for (const [key, data] of source) {
            if (!key.startsWith(prefix))
                continue;
            rows.push({ id: key.slice(prefix.length), data: structuredClone(data) });
        }
        if ((query === null || query === void 0 ? void 0 : query.whereField) !== undefined) {
            const field = query.whereField;
            rows = rows.filter((row) => row.data[field] === query.whereValue);
        }
        if (query === null || query === void 0 ? void 0 : query.orderBy) {
            const field = query.orderBy;
            rows = rows.filter((row) => row.data[field] !== undefined);
            rows.sort((a, b) => compareValues(a.data[field], b.data[field]));
            if (query.direction === 'desc')
                rows.reverse();
        }
        if ((query === null || query === void 0 ? void 0 : query.limit) !== undefined)
            rows = rows.slice(0, query.limit);
        return rows;
    }
    return {
        async get(collection, id) {
            const doc = docs.get(keyOf(collection, id));
            return doc ? structuredClone(doc) : null;
        },
        async list(collection, query) {
            return listFrom(docs, collection, query);
        },
        async runTransaction(fn) {
            const scratch = new Map();
            for (const [key, data] of docs)
                scratch.set(key, structuredClone(data));
            const tx = {
                async get(collection, id) {
                    const doc = scratch.get(keyOf(collection, id));
                    return doc ? structuredClone(doc) : null;
                },
                update(collection, id, fields) {
                    const doc = scratch.get(keyOf(collection, id));
                    if (!doc)
                        throw new errors_1.ActionError('That could not be saved because a required record is missing.');
                    for (const field of fields) {
                        if (field.path.length === 0)
                            throw new errors_1.ActionError('That could not be saved.');
                        const value = field.value === exports.DELETE_FIELD ? exports.DELETE_FIELD : resolveSentinels(field.value);
                        applyField(doc, field.path, value);
                    }
                },
                set(collection, id, data) {
                    scratch.set(keyOf(collection, id), resolveSentinels(data));
                },
                delete(collection, id) {
                    scratch.delete(keyOf(collection, id));
                },
                add(collection, data) {
                    sequence += 1;
                    scratch.set(keyOf(collection, `audit_${sequence}`), resolveSentinels(data));
                },
            };
            const result = await fn(tx);
            docs.clear();
            for (const [key, data] of scratch)
                docs.set(key, data);
            return result;
        },
        dump() {
            var _a;
            const out = {};
            for (const [key, data] of docs) {
                const slash = key.indexOf('/');
                const collection = key.slice(0, slash);
                const id = key.slice(slash + 1);
                (_a = out[collection]) !== null && _a !== void 0 ? _a : (out[collection] = {});
                out[collection][id] = structuredClone(data);
            }
            return out;
        },
    };
}
//# sourceMappingURL=store.js.map