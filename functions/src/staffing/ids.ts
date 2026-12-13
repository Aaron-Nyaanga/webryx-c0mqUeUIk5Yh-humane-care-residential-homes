import { ActionError } from './errors'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const SHIFT = /^(s1|s2|s3)$/
const STAFF = /^[A-Za-z0-9]+$/
const REQUEST = /^(\d{4}-\d{2}-\d{2})_(s[123])_([A-Za-z0-9]+)$/

export interface ShiftTarget {
  id: string
  date: string
  shift: string
  staffId: string
}

export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function parseMonth(value: unknown, fallback: string): string {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || !MONTH.test(value)) throw new ActionError('month must be YYYY-MM.')
  return value
}

export function parseDate(value: unknown, field = 'date'): string {
  if (typeof value !== 'string' || !isRealDate(value)) throw new ActionError(`${field} must be a real date, YYYY-MM-DD.`)
  return value
}

export function parseShift(value: unknown): string {
  if (typeof value !== 'string' || !SHIFT.test(value)) {
    throw new ActionError('shift must be s1 (9am–9pm), s2 (5pm–9pm), or s3 (9pm–9am).')
  }
  return value
}

export function parseStaffId(value: unknown): string {
  if (typeof value !== 'string' || !STAFF.test(value)) throw new ActionError('staffId must be the staff record id.')
  return value
}

export function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'boolean') throw new ActionError(`${field} must be true or false.`)
  return value
}

/** requestId, or the same id built from date + shift + staffId. Both may be sent if they agree. */
export function resolveShiftTarget(input: {
  requestId?: unknown
  date?: unknown
  shift?: unknown
  staffId?: unknown
}): ShiftTarget {
  const hasParts = input.date !== undefined || input.shift !== undefined || input.staffId !== undefined
  let fromId: ShiftTarget | null = null
  if (input.requestId !== undefined) {
    if (typeof input.requestId !== 'string') throw new ActionError('requestId must be a string.')
    const match = REQUEST.exec(input.requestId)
    if (!match || !isRealDate(match[1])) throw new ActionError('requestId must look like 2026-04-03_s1_staffId.')
    fromId = { id: input.requestId, date: match[1], shift: match[2], staffId: match[3] }
  }
  if (!fromId && !hasParts) throw new ActionError('Pass requestId, or date, shift, and staffId.')
  if (fromId && !hasParts) return fromId
  const parts: ShiftTarget = {
    date: parseDate(input.date),
    shift: parseShift(input.shift),
    staffId: parseStaffId(input.staffId),
    id: '',
  }
  parts.id = `${parts.date}_${parts.shift}_${parts.staffId}`
  if (fromId && fromId.id !== parts.id) throw new ActionError('requestId does not match date, shift, and staffId.')
  return fromId ?? parts
}
