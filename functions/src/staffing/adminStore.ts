import {
  FieldPath,
  FieldValue,
  getFirestore,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type Query,
  type Transaction,
} from 'firebase-admin/firestore'
import { DELETE_FIELD, SERVER_TIMESTAMP, type ListQuery, type Store, type StoreTx } from './store'

function isPlain(value: object): boolean {
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * Turns sentinels into the Admin SDK values the schedule page writes.
 * Firestore Timestamps and other class instances are copied through unchanged.
 */
export function toFirestoreValue(value: unknown): unknown {
  if (value === SERVER_TIMESTAMP) return FieldValue.serverTimestamp()
  if (value === DELETE_FIELD) return FieldValue.delete()
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(toFirestoreValue)
  if (!isPlain(value)) return value
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (child !== undefined) out[key] = toFirestoreValue(child)
  }
  return out
}

/**
 * Admin SDK access under clients/{clientId}/apps/{appId}. Security rules do not apply.
 * The caller must already have checked that the ids belong to Humane Care.
 */
export function createAdminStore(clientId: string, appId: string, db: Firestore = getFirestore()): Store {
  const root = db.collection('clients').doc(clientId).collection('apps').doc(appId)

  return {
    async get(collection, id) {
      const snap = await root.collection(collection).doc(id).get()
      return snap.exists ? (snap.data() as Record<string, unknown>) : null
    },
    async list(collection, query) {
      let ref: Query = root.collection(collection)
      if (query?.whereField !== undefined) ref = ref.where(query.whereField, '==', query.whereValue)
      if (query?.orderBy) ref = ref.orderBy(query.orderBy, query.direction ?? 'asc')
      if (query?.limit !== undefined) ref = ref.limit(query.limit)
      const snap = await ref.get()
      return snap.docs.map((doc) => ({ id: doc.id, data: doc.data() }))
    },
    async runTransaction(fn) {
      return db.runTransaction(async (tx) => fn(adminTx(tx, root)))
    },
  }
}

function adminTx(tx: Transaction, root: DocumentReference): StoreTx {
  let writing = false
  const update = tx.update as unknown as (ref: DocumentReference, ...fieldValues: unknown[]) => Transaction
  return {
    async get(collection, id) {
      if (writing) throw new Error('Reads must happen before writes')
      const snap = await tx.get(root.collection(collection).doc(id))
      return snap.exists ? (snap.data() as Record<string, unknown>) : null
    },
    update(collection, id, fields) {
      writing = true
      if (fields.length === 0) return
      const args: unknown[] = []
      for (const field of fields) {
        if (field.path.length === 0) throw new Error('Empty field path')
        args.push(new FieldPath(...(field.path as [string, ...string[]])), toFirestoreValue(field.value))
      }
      update(root.collection(collection).doc(id), ...args)
    },
    set(collection, id, data) {
      writing = true
      tx.set(root.collection(collection).doc(id), toFirestoreValue(data) as DocumentData)
    },
    delete(collection, id) {
      writing = true
      tx.delete(root.collection(collection).doc(id))
    },
    add(collection, data) {
      writing = true
      tx.set(root.collection(collection).doc(), toFirestoreValue(data) as DocumentData)
    },
  }
}

// ListQuery is part of the store contract; re-exported so callers can name it from one place.
export type { ListQuery }
