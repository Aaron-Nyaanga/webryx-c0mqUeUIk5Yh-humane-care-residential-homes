"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.toFirestoreValue = toFirestoreValue;
exports.createAdminStore = createAdminStore;
exports.transactionUpdate = transactionUpdate;
const firestore_1 = require("firebase-admin/firestore");
const store_1 = require("./store");
function isPlain(value) {
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}
/**
 * Turns sentinels into the Admin SDK values the schedule page writes.
 * Firestore Timestamps and other class instances are copied through unchanged.
 */
function toFirestoreValue(value) {
    if (value === store_1.SERVER_TIMESTAMP)
        return firestore_1.FieldValue.serverTimestamp();
    if (value === store_1.DELETE_FIELD)
        return firestore_1.FieldValue.delete();
    if (value === null || typeof value !== 'object')
        return value;
    if (Array.isArray(value))
        return value.map(toFirestoreValue);
    if (!isPlain(value))
        return value;
    const out = {};
    for (const [key, child] of Object.entries(value)) {
        if (child !== undefined)
            out[key] = toFirestoreValue(child);
    }
    return out;
}
/**
 * Admin SDK access under clients/{clientId}/apps/{appId}. Security rules do not apply.
 * The caller must already have checked that the ids belong to Humane Care.
 */
function createAdminStore(clientId, appId, db = (0, firestore_1.getFirestore)()) {
    const root = db.collection('clients').doc(clientId).collection('apps').doc(appId);
    return {
        async get(collection, id) {
            const snap = await root.collection(collection).doc(id).get();
            return snap.exists ? snap.data() : null;
        },
        async list(collection, query) {
            var _a;
            let ref = root.collection(collection);
            if ((query === null || query === void 0 ? void 0 : query.whereField) !== undefined)
                ref = ref.where(query.whereField, '==', query.whereValue);
            if (query === null || query === void 0 ? void 0 : query.orderBy)
                ref = ref.orderBy(query.orderBy, (_a = query.direction) !== null && _a !== void 0 ? _a : 'asc');
            if ((query === null || query === void 0 ? void 0 : query.limit) !== undefined)
                ref = ref.limit(query.limit);
            const snap = await ref.get();
            return snap.docs.map((doc) => ({ id: doc.id, data: doc.data() }));
        },
        async runTransaction(fn) {
            return db.runTransaction(async (tx) => fn(adminTx(tx, root)));
        },
    };
}
/** Applies a nested field update. `tx.update` must be bound or Firestore never sees `this`. */
function transactionUpdate(tx, ref, fields) {
    if (fields.length === 0)
        return;
    const args = [];
    for (const field of fields) {
        if (field.path.length === 0)
            throw new Error('Empty field path');
        args.push(new firestore_1.FieldPath(...field.path), toFirestoreValue(field.value));
    }
    const update = tx.update.bind(tx);
    update(ref, ...args);
}
function adminTx(tx, root) {
    let writing = false;
    return {
        async get(collection, id) {
            if (writing)
                throw new Error('Reads must happen before writes');
            const snap = await tx.get(root.collection(collection).doc(id));
            return snap.exists ? snap.data() : null;
        },
        update(collection, id, fields) {
            writing = true;
            // bind keeps the Transaction as `this`. A bare call throws
            // "Cannot read properties of undefined (reading '_writeBatch')" and commits nothing.
            transactionUpdate(tx, root.collection(collection).doc(id), fields);
        },
        set(collection, id, data) {
            writing = true;
            tx.set(root.collection(collection).doc(id), toFirestoreValue(data));
        },
        delete(collection, id) {
            writing = true;
            tx.delete(root.collection(collection).doc(id));
        },
        add(collection, data) {
            writing = true;
            tx.set(root.collection(collection).doc(), toFirestoreValue(data));
        },
    };
}
//# sourceMappingURL=adminStore.js.map