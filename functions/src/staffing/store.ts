import { ActionError } from './errors'

/** Replaced with a Firestore server timestamp when the write is saved. */
export const SERVER_TIMESTAMP = Symbol('serverTimestamp')
/** Removes one field. Only valid in an update, matching FieldValue.delete(). */
export const DELETE_FIELD = Symbol('deleteField')

export interface NestedField {
  path: string[]
  value: unknown
}

export interface ListQuery {
  whereField?: string
  whereValue?: unknown
  orderBy?: string
  direction?: 'asc' | 'desc'
  limit?: number
}

export interface StoredDoc {
  id: string
  data: Record<string, unknown>
}

export interface StoreTx {
  get(collection: string, id: string): Promise<Record<string, unknown> | null>
  update(collection: string, id: string, fields: NestedField[]): void
  set(collection: string, id: string, data: Record<string, unknown>): void
  delete(collection: string, id: string): void
  add(collection: string, data: Record<string, unknown>): void
}

export interface Store {
  get(collection: string, id: string): Promise<Record<string, unknown> | null>
  list(collection: string, query?: ListQuery): Promise<StoredDoc[]>
  runTransaction<T>(fn: (tx: StoreTx) => Promise<T>): Promise<T>
}

type Doc = Record<string, unknown>
type Docs = Map<string, Doc>

const keyOf = (collection: string, id: string) => `${collection}/${id}`

function resolveSentinels(value: unknown): unknown {
  if (value === SERVER_TIMESTAMP) return 'SERVER_TIMESTAMP'
  if (value === DELETE_FIELD) throw new ActionError('Cannot store a delete marker.')
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(resolveSentinels)
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (child !== undefined) out[key] = resolveSentinels(child)
  }
  return out
}

function applyField(doc: Doc, path: string[], value: unknown) {
  let cursor: Doc = doc
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i]
    const next = cursor[key]
    if (next == null || typeof next !== 'object' || Array.isArray(next)) cursor[key] = {}
    cursor = cursor[key] as Doc
  }
  const leaf = path[path.length - 1]
  if (value === DELETE_FIELD) delete cursor[leaf]
  else cursor[leaf] = value
}

function compareValues(a: unknown, b: unknown): number {
  const left = stampMillis(a)
  const right = stampMillis(b)
  if (left !== null && right !== null) return left - right
  const as = a == null ? '' : String(a)
  const bs = b == null ? '' : String(b)
  return as < bs ? -1 : as > bs ? 1 : 0
}

function stampMillis(value: unknown): number | null {
  if (value instanceof Date) return value.getTime()
  if (value && typeof value === 'object' && typeof (value as { toDate?: unknown }).toDate === 'function') {
    const date = (value as { toDate: () => Date }).toDate()
    return date instanceof Date ? date.getTime() : null
  }
  return null
}

export interface MemoryStore extends Store {
  dump(): Record<string, Record<string, Doc>>
}

/** In-memory Firestore stand-in. Writes inside a transaction are kept only when the function returns. */
export function createMemoryStore(initial: Record<string, Record<string, Doc>> = {}): MemoryStore {
  const docs: Docs = new Map()
  for (const [collection, entries] of Object.entries(initial)) {
    for (const [id, data] of Object.entries(entries)) docs.set(keyOf(collection, id), structuredClone(data))
  }
  let sequence = 0

  function listFrom(source: Docs, collection: string, query?: ListQuery): StoredDoc[] {
    let rows: StoredDoc[] = []
    const prefix = `${collection}/`
    for (const [key, data] of source) {
      if (!key.startsWith(prefix)) continue
      rows.push({ id: key.slice(prefix.length), data: structuredClone(data) })
    }
    if (query?.whereField !== undefined) {
      const field = query.whereField
      rows = rows.filter((row) => row.data[field] === query.whereValue)
    }
    if (query?.orderBy) {
      const field = query.orderBy
      rows = rows.filter((row) => row.data[field] !== undefined)
      rows.sort((a, b) => compareValues(a.data[field], b.data[field]))
      if (query.direction === 'desc') rows.reverse()
    }
    if (query?.limit !== undefined) rows = rows.slice(0, query.limit)
    return rows
  }

  return {
    async get(collection, id) {
      const doc = docs.get(keyOf(collection, id))
      return doc ? structuredClone(doc) : null
    },
    async list(collection, query) {
      return listFrom(docs, collection, query)
    },
    async runTransaction(fn) {
      const scratch: Docs = new Map()
      for (const [key, data] of docs) scratch.set(key, structuredClone(data))
      const tx: StoreTx = {
        async get(collection, id) {
          const doc = scratch.get(keyOf(collection, id))
          return doc ? structuredClone(doc) : null
        },
        update(collection, id, fields) {
          const doc = scratch.get(keyOf(collection, id))
          if (!doc) throw new ActionError('That could not be saved because a required record is missing.')
          for (const field of fields) {
            if (field.path.length === 0) throw new ActionError('That could not be saved.')
            const value = field.value === DELETE_FIELD ? DELETE_FIELD : resolveSentinels(field.value)
            applyField(doc, field.path, value)
          }
        },
        set(collection, id, data) {
          scratch.set(keyOf(collection, id), resolveSentinels(data) as Doc)
        },
        delete(collection, id) {
          scratch.delete(keyOf(collection, id))
        },
        add(collection, data) {
          sequence += 1
          scratch.set(keyOf(collection, `audit_${sequence}`), resolveSentinels(data) as Doc)
        },
      }
      const result = await fn(tx)
      docs.clear()
      for (const [key, data] of scratch) docs.set(key, data)
      return result
    },
    dump() {
      const out: Record<string, Record<string, Doc>> = {}
      for (const [key, data] of docs) {
        const slash = key.indexOf('/')
        const collection = key.slice(0, slash)
        const id = key.slice(slash + 1)
        out[collection] ??= {}
        out[collection][id] = structuredClone(data)
      }
      return out
    },
  }
}
