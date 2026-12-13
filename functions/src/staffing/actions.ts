import { customTimes, formatTimes, openSpots, scheduleId, SHIFTS } from '../scheduling/rules.js'
import { ActionError } from './errors'
import { optionalBoolean, resolveShiftTarget, type ShiftTarget } from './ids'
import { DELETE_FIELD, SERVER_TIMESTAMP, type NestedField, type Store } from './store'
import type { Clock } from './clock'

// These writes follow ManageSchedule.jsx (callOut, undoCallOut, answerCallOut, decide).
// The posted schedule is what staff see. callOuts stay on the draft and are never copied over.
// There is no separate "needs coverage" flag: removing the person opens the spot.

const SPOT_CHANGED = 'That spot was filled or its hours changed. Check the day, post any changes, then try again.'
const CALL_OUT_CHANGED = 'They cancelled this call-out, or someone already answered it.'

type Assignments = Record<string, any>
type Doc = Record<string, unknown>

interface Person {
  name: string
  job: unknown
}

function personOf(data: Doc | null): Person {
  if (!data || typeof data.name !== 'string' || !data.name.trim()) throw new ActionError('No staff member with that id.')
  return { name: data.name, job: data.job }
}

function assignmentsOf(doc: Doc | null): Assignments {
  const value = doc?.assignments
  if (value == null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) throw new ActionError('That schedule could not be read.')
  return value as Assignments
}

function requireSchedule(doc: Doc | null, kind: 'draft' | 'posted'): Doc {
  if (!doc) {
    throw new ActionError(
      kind === 'posted'
        ? 'That month is not posted yet, so staff would not see the change. Post the schedule on the admin page first.'
        : 'There is no draft schedule for that month.'
    )
  }
  return doc
}

function idsOn(all: Assignments, date: string, shift: string): string[] {
  const value = all?.[date]?.[shift]
  if (value == null) return []
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string')) {
    throw new ActionError('The schedule data for that shift is not a list of people.')
  }
  return value
}

/** Same field paths as shiftUpdate in ManageSchedule.jsx. Dates stay one segment, so hyphens are safe. */
function shiftFields(date: string, shift: string, ids: string[], times: Record<string, unknown> | undefined): NestedField[] {
  const kept = Object.fromEntries(Object.entries(times ?? {}).filter(([id]) => ids.includes(id)))
  return [
    { path: ['assignments', date, shift], value: ids },
    { path: ['assignments', date, 'times', shift], value: kept },
  ]
}

function withoutId(times: Record<string, unknown> | undefined, staffId: string) {
  return Object.fromEntries(Object.entries(times ?? {}).filter(([id]) => id !== staffId))
}

function spotFor(month: string, all: Assignments, target: ShiftTarget) {
  return (openSpots(month, all) as Array<{ date: string, shift: string, from: number, to: number, partial: boolean }>)
    .find((spot) => spot.date === target.date && spot.shift === target.shift)
}

function audit(action: string, summary: string, target: ShiftTarget): Doc {
  return {
    actor: 'mcp',
    action,
    at: SERVER_TIMESTAMP,
    staffId: target.staffId,
    date: target.date,
    shift: target.shift,
    requestId: target.id,
    summary,
  }
}

function hoursOf(from: number, to: number) {
  return { from, to, hoursLabel: formatTimes({ from, to }) as string }
}

function shiftName(shift: string): string {
  return (SHIFTS as Record<string, { name: string }>)[shift].name
}

function targetFrom(input: Record<string, unknown>): ShiftTarget {
  return resolveShiftTarget(input)
}

export async function approveShiftRequest(store: Store, input: Record<string, unknown>) {
  const target = targetFrom(input)
  const confirmPartial = optionalBoolean(input.confirmPartial, 'confirmPartial') === true
  const month = target.date.slice(0, 7)
  const scheduleKey = scheduleId(month) as string

  return store.runTransaction(async (tx) => {
    const request = await tx.get('shiftRequests', target.id)
    const staffDoc = await tx.get('staff', target.staffId)
    const draftDoc = await tx.get('schedules', scheduleKey)
    const postedDoc = await tx.get('published', scheduleKey)
    if (!request) throw new ActionError('No shift request with that id.')
    if (request.status !== 'pending') throw new ActionError('That request is not waiting for a decision.')
    if (request.date !== target.date || request.shift !== target.shift || request.staffId !== target.staffId || request.month !== month) {
      throw new ActionError('That request does not match the shift.')
    }
    const staff = personOf(staffDoc)
    const draft = requireSchedule(draftDoc, 'draft')
    const posted = requireSchedule(postedDoc, 'posted')

    const draftAssignments = assignmentsOf(draft)
    const postedAssignments = assignmentsOf(posted)
    const offered = spotFor(month, postedAssignments, target)
    const draftSpot = spotFor(month, draftAssignments, target)
    // The hours on the draft and the posted copy must still be the ones being approved.
    if (!offered || draftSpot?.from !== offered.from || draftSpot?.to !== offered.to) throw new ActionError(SPOT_CHANGED)
    if (idsOn(postedAssignments, target.date, target.shift).includes(target.staffId) || idsOn(draftAssignments, target.date, target.shift).includes(target.staffId)) {
      throw new ActionError('That person is already on that shift.')
    }
    if (offered.partial && !confirmPartial) {
      throw new ActionError(`This spot is only ${formatTimes(offered)}. Pass confirmPartial true to approve ${staff.name} for those hours.`)
    }

    const fill = (all: Assignments) => shiftFields(
      target.date,
      target.shift,
      [...idsOn(all, target.date, target.shift), target.staffId],
      {
        ...(all[target.date]?.times?.[target.shift] ?? {}),
        ...(offered.partial ? { [target.staffId]: { from: offered.from, to: offered.to } } : {}),
      }
    )
    const message = 'Request approved and the posted schedule is updated.'
    tx.update('schedules', scheduleKey, [...fill(draftAssignments), { path: ['updatedAt'], value: SERVER_TIMESTAMP }])
    tx.update('published', scheduleKey, [
      ...fill(postedAssignments),
      { path: ['people', target.staffId], value: { name: staff.name, job: staff.job ?? null } },
      { path: ['publishedAt'], value: SERVER_TIMESTAMP },
    ])
    tx.update('shiftRequests', target.id, [
      { path: ['status'], value: 'approved' },
      { path: ['decidedAt'], value: SERVER_TIMESTAMP },
    ])
    tx.add('auditLog', audit('approve_shift_request', message, target))
    return {
      message,
      requestId: target.id,
      staffId: target.staffId,
      staffName: staff.name,
      date: target.date,
      shift: target.shift,
      shiftName: shiftName(target.shift),
      partial: offered.partial,
      ...hoursOf(offered.from, offered.to),
      audited: true,
    }
  })
}

export async function declineShiftRequest(store: Store, input: Record<string, unknown>) {
  const target = targetFrom(input)
  return store.runTransaction(async (tx) => {
    const request = await tx.get('shiftRequests', target.id)
    const staffDoc = await tx.get('staff', target.staffId)
    if (!request) throw new ActionError('No shift request with that id.')
    if (request.status !== 'pending') throw new ActionError('That request is not waiting for a decision.')
    if (request.date !== target.date || request.shift !== target.shift || request.staffId !== target.staffId) {
      throw new ActionError('That request does not match the shift.')
    }
    const message = 'Request declined.'
    tx.update('shiftRequests', target.id, [
      { path: ['status'], value: 'declined' },
      { path: ['decidedAt'], value: SERVER_TIMESTAMP },
    ])
    tx.add('auditLog', audit('decline_shift_request', message, target))
    return {
      message,
      requestId: target.id,
      staffId: target.staffId,
      staffName: typeof staffDoc?.name === 'string' ? staffDoc.name : null,
      date: target.date,
      shift: target.shift,
      shiftName: shiftName(target.shift),
      audited: true,
    }
  })
}

function customHours(value: unknown): { from: number, to: number } | null {
  if (value == null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new ActionError('That call-out has hours this tool does not understand.')
  const from = (value as { from?: unknown }).from
  const to = (value as { to?: unknown }).to
  if (typeof from !== 'number' || typeof to !== 'number') throw new ActionError('That call-out has hours this tool does not understand.')
  return { from, to }
}

function assertCallOutShape(request: Doc, target: ShiftTarget) {
  const month = target.date.slice(0, 7)
  if (request.date !== target.date || request.shift !== target.shift || request.staffId !== target.staffId || request.month !== month) {
    throw new ActionError('That call-out request does not match the shift.')
  }
}

export async function recordCallOut(store: Store, input: Record<string, unknown>, clock: Clock) {
  const target = targetFrom(input)
  const confirmRequest = optionalBoolean(input.confirmRequest, 'confirmRequest') === true
  const month = target.date.slice(0, 7)
  const scheduleKey = scheduleId(month) as string

  const outcome = await store.runTransaction(async (tx) => {
    const request = await tx.get('callOutRequests', target.id)
    const staffDoc = await tx.get('staff', target.staffId)
    const draftDoc = await tx.get('schedules', scheduleKey)
    const postedDoc = await tx.get('published', scheduleKey)
    if (confirmRequest && request?.status !== 'pending') throw new ActionError(CALL_OUT_CHANGED)
    if (request) assertCallOutShape(request, target)
    const staff = personOf(staffDoc)
    const draft = requireSchedule(draftDoc, 'draft')
    const posted = requireSchedule(postedDoc, 'posted')

    const postedAssignments = assignmentsOf(posted)
    const onShift = idsOn(postedAssignments, target.date, target.shift).includes(target.staffId)
    if (!onShift) {
      if (!confirmRequest) throw new ActionError('That person is not on the posted shift.')
      const message = 'Cleared.'
      tx.update('callOutRequests', target.id, [
        { path: ['status'], value: 'confirmed' },
        { path: ['decidedAt'], value: SERVER_TIMESTAMP },
      ])
      tx.add('auditLog', audit('record_call_out', message, target))
      return { message, removed: false, staffName: staff.name }
    }

    const draftAssignments = assignmentsOf(draft)
    const own = customTimes(postedAssignments, target.date, target.shift, target.staffId) ?? null
    const remove = (all: Assignments) => shiftFields(
      target.date,
      target.shift,
      idsOn(all, target.date, target.shift).filter((id) => id !== target.staffId),
      all[target.date]?.times?.[target.shift]
    )
    const message = `${staff.name} is off that shift. The open spot is on the posted schedule.`
    tx.update('schedules', scheduleKey, [
      ...remove(draftAssignments),
      { path: ['callOuts', target.id], value: { date: target.date, shift: target.shift, staffId: target.staffId, times: own, recordedAt: clock.now().toISOString() } },
      { path: ['updatedAt'], value: SERVER_TIMESTAMP },
    ])
    tx.update('published', scheduleKey, [...remove(postedAssignments), { path: ['publishedAt'], value: SERVER_TIMESTAMP }])
    // Tells the employee they're off, whether or not they sent it from their page.
    tx.set('callOutRequests', target.id, {
      createdAt: SERVER_TIMESTAMP,
      ...(request ?? {}),
      month,
      date: target.date,
      shift: target.shift,
      staffId: target.staffId,
      status: 'confirmed',
      decidedAt: SERVER_TIMESTAMP,
    })
    tx.add('auditLog', audit('record_call_out', message, target))
    return { message, removed: true, staffName: staff.name }
  })

  let openSpot: { from: number, to: number, partial: boolean, hoursLabel: string } | null = null
  if (outcome.removed) {
    const posted = await store.get('published', scheduleKey)
    const spot = spotFor(month, assignmentsOf(posted), target)
    if (spot) openSpot = { partial: spot.partial, ...hoursOf(spot.from, spot.to) }
  }
  return {
    message: outcome.message,
    requestId: target.id,
    staffId: target.staffId,
    staffName: outcome.staffName,
    date: target.date,
    shift: target.shift,
    shiftName: shiftName(target.shift),
    removedFromPosted: outcome.removed,
    openSpot,
    audited: true,
  }
}

export async function keepOnShift(store: Store, input: Record<string, unknown>) {
  const target = targetFrom(input)
  const month = target.date.slice(0, 7)
  const scheduleKey = scheduleId(month) as string
  return store.runTransaction(async (tx) => {
    const request = await tx.get('callOutRequests', target.id)
    const staffDoc = await tx.get('staff', target.staffId)
    const postedDoc = await tx.get('published', scheduleKey)
    if (!request) throw new ActionError('No call-out request with that id.')
    const staff = personOf(staffDoc)
    const posted = requireSchedule(postedDoc, 'posted')
    assertCallOutShape(request, target)
    if (request.status !== 'pending') throw new ActionError('That call-out is not waiting for a decision.')
    if (!idsOn(assignmentsOf(posted), target.date, target.shift).includes(target.staffId)) {
      throw new ActionError('They are already off this shift.')
    }
    const message = `${staff.name} stays on that shift. Their page asks them to call.`
    tx.update('callOutRequests', target.id, [
      { path: ['status'], value: 'kept' },
      { path: ['decidedAt'], value: SERVER_TIMESTAMP },
    ])
    tx.add('auditLog', audit('keep_on_shift', message, target))
    return {
      message,
      requestId: target.id,
      staffId: target.staffId,
      staffName: staff.name,
      date: target.date,
      shift: target.shift,
      shiftName: shiftName(target.shift),
      audited: true,
    }
  })
}

export async function undoCallOut(store: Store, input: Record<string, unknown>) {
  const target = targetFrom(input)
  const month = target.date.slice(0, 7)
  const scheduleKey = scheduleId(month) as string
  return store.runTransaction(async (tx) => {
    // Read before delete, matching the schedule page transaction.
    await tx.get('callOutRequests', target.id)
    const staffDoc = await tx.get('staff', target.staffId)
    const draftDoc = await tx.get('schedules', scheduleKey)
    const postedDoc = await tx.get('published', scheduleKey)
    const staff = personOf(staffDoc)
    const draft = requireSchedule(draftDoc, 'draft')
    const posted = requireSchedule(postedDoc, 'posted')
    const callOuts = draft.callOuts
    if (!callOuts || typeof callOuts !== 'object' || Array.isArray(callOuts) || !(target.id in callOuts)) {
      throw new ActionError('There is no recorded call-out for that shift.')
    }
    const callOut = (callOuts as Record<string, Doc>)[target.id]
    if (!callOut || callOut.date !== target.date || callOut.shift !== target.shift || callOut.staffId !== target.staffId) {
      throw new ActionError('That call-out does not match the shift.')
    }
    const own = customHours(callOut.times)
    const restore = (all: Assignments) => shiftFields(
      target.date,
      target.shift,
      [...idsOn(all, target.date, target.shift).filter((id) => id !== target.staffId), target.staffId],
      { ...withoutId(all[target.date]?.times?.[target.shift], target.staffId), ...(own ? { [target.staffId]: own } : {}) }
    )
    const message = `${staff.name} is back on that shift. If someone was covering, remove them and post the change.`
    tx.update('schedules', scheduleKey, [
      ...restore(assignmentsOf(draft)),
      { path: ['callOuts', target.id], value: DELETE_FIELD },
      { path: ['updatedAt'], value: SERVER_TIMESTAMP },
    ])
    tx.update('published', scheduleKey, [
      ...restore(assignmentsOf(posted)),
      { path: ['people', target.staffId], value: { name: staff.name, job: staff.job ?? null } },
      { path: ['publishedAt'], value: SERVER_TIMESTAMP },
    ])
    tx.delete('callOutRequests', target.id)
    tx.add('auditLog', audit('undo_call_out', message, target))
    return {
      message,
      requestId: target.id,
      staffId: target.staffId,
      staffName: staff.name,
      date: target.date,
      shift: target.shift,
      shiftName: shiftName(target.shift),
      audited: true,
    }
  })
}
