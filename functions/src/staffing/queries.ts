import {
  JOBS, SHIFT_IDS, SHIFTS, addMonths, assignedTo, customTimes, datesIn, findProblems, formatDate, formatTimes,
  openSpots, picksDates, scheduleId, shiftsFor, shiftsThrough, timesFor, usualTimes,
} from '../scheduling/rules.js'
import { candidatesFor, reasonsAgainst } from '../scheduling/suggest.js'
import type { Clock } from './clock'
import { monthInNewYork } from './clock'
import { ActionError } from './errors'
import { optionalBoolean, parseDate, parseMonth, parseShift } from './ids'
import type { Store, StoredDoc } from './store'

type Doc = Record<string, unknown>
type Spot = { date: string, shift: string, from: number, to: number, partial: boolean, job?: string }
type Staff = {
  id: string
  name: string
  email: string
  phone: string
  job: string
  employment: string
  maxHours: number | null
  guaranteed: unknown
  active: boolean
  hasAccess: boolean
}

/** `times` are the hours to add them for, which can be less than the whole gap. */
type Fit = { person: Staff, hours: number, reasons: string[], times: { from: number, to: number } }

const LIST_CAP = 500

export function jsonSafe(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'object') {
    const stamp = value as { toDate?: () => Date }
    if (typeof stamp.toDate === 'function') {
      const date = stamp.toDate()
      if (date instanceof Date && !Number.isNaN(date.getTime())) return date.toISOString()
    }
    if (Array.isArray(value)) return value.map((item) => jsonSafe(item))
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const next = jsonSafe(child)
      if (next !== undefined) out[key] = next
    }
    return out
  }
  return undefined
}

function asStaff(id: string, data: Doc): Staff {
  return {
    id,
    name: typeof data.name === 'string' ? data.name : '',
    email: typeof data.email === 'string' ? data.email : '',
    phone: typeof data.phone === 'string' ? data.phone : '',
    job: typeof data.job === 'string' ? data.job : '',
    employment: typeof data.employment === 'string' ? data.employment : '',
    maxHours: typeof data.maxHours === 'number' ? data.maxHours : null,
    guaranteed: jsonSafe(data.guaranteed) ?? {},
    active: data.active !== false,
    hasAccess: data.hasAccess === true,
  }
}

function byName(a: { id: string, name: string }, b: { id: string, name: string }) {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
}

function shiftInfo(shift: string) {
  const known = (SHIFTS as Record<string, { name: string, time: string }>)[shift]
  return { shift, shiftName: known?.name ?? shift, shiftTime: known?.time ?? '' }
}

function describePeople(assignments: Doc, date: string, shift: string, staffById: Map<string, Staff>, people: Doc) {
  return (assignedTo(assignments, date, shift) as string[]).map((id) => {
    const times = timesFor(assignments, date, shift, id) as { from: number, to: number }
    const person = staffById.get(id)
    const posted = people[id] as { name?: string, job?: string } | undefined
    return {
      staffId: id,
      name: person?.name || posted?.name || null,
      job: person?.job || posted?.job || null,
      from: times.from,
      to: times.to,
      hoursLabel: formatTimes(times) as string,
      customHours: Boolean(customTimes(assignments, date, shift, id)),
    }
  })
}

function assignmentKey(all: Doc, date: string, shift: string): string {
  return (assignedTo(all, date, shift) as string[]).map((id) => {
    const own = customTimes(all, date, shift, id) as { from: number, to: number } | undefined
    return own ? `${id} ${own.from}-${own.to}` : id
  }).sort().join()
}

function sameAssignments(month: string, a: Doc, b: Doc): boolean {
  return (datesIn(month) as string[]).every((date) =>
    (SHIFT_IDS as string[]).every((shift) => assignmentKey(a, date, shift) === assignmentKey(b, date, shift))
  )
}

async function loadStaff(store: Store): Promise<Staff[]> {
  const docs = await store.list('staff')
  return docs.map((doc) => asStaff(doc.id, doc.data)).sort(byName)
}

async function loadContext(store: Store, month: string) {
  const previous = addMonths(month, -1) as string
  const next = addMonths(month, 1) as string
  const [staff, availability, monthly, nextMonthly, before, draft, after, posted, settings] = await Promise.all([
    loadStaff(store),
    store.list('availability'),
    store.list('monthAvailability', { whereField: 'month', whereValue: month }),
    store.list('monthAvailability', { whereField: 'month', whereValue: next }),
    store.get('schedules', scheduleId(previous) as string),
    store.get('schedules', scheduleId(month) as string),
    store.get('schedules', scheduleId(next) as string),
    store.get('published', scheduleId(month) as string),
    store.get('settings', 'scheduling'),
  ])
  const usualOf = new Map(availability.map((doc) => [doc.id, doc.data]))
  const monthlyOf = new Map<string, Doc>()
  const offDates: Record<string, unknown> = {}
  for (const doc of monthly) {
    const staffId = typeof doc.data.staffId === 'string' ? doc.data.staffId : doc.id.slice(month.length + 1)
    monthlyOf.set(staffId, doc.data)
    offDates[staffId] = Array.isArray(doc.data.offDates) ? doc.data.offDates : []
  }
  // By weekday, or by date for people who pick dates each month
  const weekly: Record<string, unknown> = {}
  const workable: Record<string, unknown> = {} // `weekly` plus the 12am shift on this month's last night
  const pickers = new Set<string>()
  const nextOf = new Map(nextMonthly.map((doc) => [doc.id.slice(month.length + 1), doc.data]))
  for (const person of staff) {
    const { id } = person
    weekly[id] = shiftsFor(person, usualOf.get(id), monthlyOf.get(id))
    workable[id] = shiftsThrough(person, usualOf.get(id), monthlyOf.get(id), month, nextOf.get(id))
    if (picksDates(usualOf.get(id), monthlyOf.get(id))) pickers.add(id)
  }
  const draftAssignments = (draft?.assignments ?? {}) as Doc
  const postedAssignments = (posted?.assignments ?? {}) as Doc
  const merged = {
    ...((before?.assignments ?? {}) as Doc),
    ...((after?.assignments ?? {}) as Doc),
    ...draftAssignments,
  }
  const callOuts = callOutList(draft)
  return {
    staff,
    staffById: new Map(staff.map((person) => [person.id, person])),
    weekly,
    workable,
    pickers,
    monthlyOf,
    offDates,
    monthly,
    draft,
    posted,
    draftAssignments,
    postedAssignments,
    merged,
    callOuts,
    callOutPhone: typeof settings?.callOutPhone === 'string' ? settings.callOutPhone : null,
    confirmedStaff: new Set(monthly.map((doc) => (typeof doc.data.staffId === 'string' ? doc.data.staffId : doc.id.slice(month.length + 1)))),
  }
}

function callOutList(draft: Doc | null): Array<Doc & { id: string }> {
  const raw = draft?.callOuts
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  return Object.entries(raw as Record<string, unknown>).map(([id, value]) => ({
    id,
    ...(value && typeof value === 'object' ? value as Doc : {}),
  }))
}

function contextForRules(loaded: Awaited<ReturnType<typeof loadContext>>, assignments: Doc): any {
  return {
    assignments,
    staff: loaded.staff,
    weekly: loaded.workable,
    offDates: loaded.offDates,
    callOuts: loaded.callOuts,
  }
}

export async function listStaff(store: Store, input: Record<string, unknown>) {
  const activeOnly = optionalBoolean(input.activeOnly, 'activeOnly') === true
  const staff = (await loadStaff(store)).filter((person) => !activeOnly || person.active)
  return {
    staff: staff.map((person) => ({
      ...person,
      jobLabel: (JOBS as Record<string, string>)[person.job] ?? person.job,
    })),
  }
}

export async function getSchedule(store: Store, input: Record<string, unknown>, clock: Clock) {
  const month = parseMonth(input.month, monthInNewYork(clock.now()))
  const dateFilter = input.date === undefined ? null : parseDate(input.date)
  if (dateFilter && !dateFilter.startsWith(`${month}-`)) throw new ActionError('date is not in that month.')
  const loaded = await loadContext(store, month)
  const hasDraft = Boolean(loaded.draft)
  const hasPosted = Boolean(loaded.posted)
  const draftDiffersFromPosted = hasDraft && hasPosted && !sameAssignments(month, loaded.draftAssignments, loaded.postedAssignments)
  const view = hasPosted ? loaded.postedAssignments : loaded.draftAssignments
  const people = (loaded.posted?.people ?? {}) as Doc
  const problemSource = hasDraft ? loaded.merged : view
  const problems = (hasDraft || hasPosted)
    ? (findProblems({ month, assignments: problemSource, staff: loaded.staff, weekly: loaded.workable, offDates: loaded.offDates }) as Array<Doc>)
    : []
  const spots = (openSpots(month, view) as Spot[])
  const days = (datesIn(month) as string[]).filter((date) => !dateFilter || date === dateFilter).map((date) => ({
    date,
    dateLabel: formatDate(date) as string,
    shifts: Object.fromEntries((SHIFT_IDS as string[]).map((shift) => [shift, {
      ...shiftInfo(shift),
      posted: hasPosted ? describePeople(loaded.postedAssignments, date, shift, loaded.staffById, people) : null,
      draft: hasDraft ? describePeople(loaded.draftAssignments, date, shift, loaded.staffById, people) : null,
    }])),
    openSpots: spots.filter((spot) => spot.date === date).map(describeSpot),
    problems: problems.filter((problem) => problem.date === date).map(describeProblem),
  }))
  const [pendingRequests, pendingCallOuts] = await Promise.all([
    store.list('shiftRequests', { whereField: 'month', whereValue: month }),
    store.list('callOutRequests', { whereField: 'month', whereValue: month }),
  ])
  return {
    month,
    timeZone: 'America/New_York',
    homeId: 'home1',
    hasDraft,
    hasPosted,
    draftDiffersFromPosted,
    scheduleSource: hasPosted ? 'posted' : hasDraft ? 'draft' : 'none',
    note: !hasDraft && !hasPosted
      ? 'No schedule for this month yet.'
      : !hasPosted
        ? 'This month is only a draft. Staff cannot see it until it is posted.'
        : draftDiffersFromPosted
          ? 'The draft has changes that are not posted. Approving a shift request fails when the draft hours and the posted hours disagree.'
          : null,
    callOutPhone: loaded.callOutPhone,
    pendingShiftRequests: pendingRequests.filter((doc) => doc.data.status === 'pending').length,
    pendingCallOuts: pendingCallOuts.filter((doc) => doc.data.status === 'pending').length,
    recordedCallOuts: loaded.callOuts
      .filter((callOut) => !dateFilter || callOut.date === dateFilter)
      .map((callOut) => describeRecorded(callOut, loaded.staffById)),
    days,
  }
}

function describeSpot(spot: Spot) {
  return {
    ...shiftInfo(spot.shift),
    date: spot.date,
    dateLabel: formatDate(spot.date) as string,
    partial: spot.partial,
    from: spot.from,
    to: spot.to,
    hoursLabel: formatTimes(spot) as string,
    job: spot.job ?? null,
  }
}

function describeProblem(problem: Doc) {
  return {
    type: problem.type ?? null,
    date: problem.date ?? null,
    message: problem.message ?? null,
    staffId: problem.staffId ?? null,
    team: problem.team ?? null,
  }
}

function describeRecorded(callOut: Doc & { id: string }, staffById: Map<string, Staff>) {
  const shift = typeof callOut.shift === 'string' ? callOut.shift : ''
  const times = callOut.times && typeof callOut.times === 'object' ? callOut.times as { from: number, to: number } : null
  return {
    id: callOut.id,
    date: callOut.date ?? null,
    dateLabel: typeof callOut.date === 'string' ? formatDate(callOut.date) as string : null,
    ...shiftInfo(shift),
    staffId: callOut.staffId ?? null,
    staffName: typeof callOut.staffId === 'string' ? staffById.get(callOut.staffId)?.name ?? null : null,
    recordedAt: jsonSafe(callOut.recordedAt) ?? null,
    hoursLabel: times && typeof times.from === 'number' ? formatTimes(times) as string : null,
  }
}

function warningsFor(loaded: Awaited<ReturnType<typeof loadContext>>, person: Staff, date: string, shift: string, hours: { from: number, to: number }) {
  const reasons = reasonsAgainst(
    contextForRules(loaded, loaded.merged),
    person,
    date,
    shift,
    hours
  ) as string[]
  return reasons.filter((reason) => reason !== 'not available')
}

export async function listShiftRequests(store: Store, input: Record<string, unknown>, clock: Clock) {
  const month = parseMonth(input.month, monthInNewYork(clock.now()))
  const status = parseStatus(input.status, ['pending', 'approved', 'declined'])
  const loaded = await loadContext(store, month)
  let docs = await store.list('shiftRequests', { whereField: 'month', whereValue: month })
  if (status) docs = docs.filter((doc) => doc.data.status === status)
  docs.sort((a, b) => a.id.localeCompare(b.id))
  const truncated = docs.length > LIST_CAP
  return {
    month,
    truncated,
    requests: docs.slice(0, LIST_CAP).map((doc) => describeShiftRequest(doc, loaded)),
  }
}

function describeShiftRequest(doc: StoredDoc, loaded: Awaited<ReturnType<typeof loadContext>>) {
  const data = doc.data
  const date = typeof data.date === 'string' ? data.date : ''
  const shift = typeof data.shift === 'string' ? data.shift : ''
  const staffId = typeof data.staffId === 'string' ? data.staffId : ''
  const person = loaded.staffById.get(staffId)
  const spot = loaded.posted
    ? (openSpots(String(data.month ?? date.slice(0, 7)), loaded.postedAssignments) as Spot[])
      .find((item) => item.date === date && item.shift === shift)
    : undefined
  const hours = spot ?? ((SHIFTS as Record<string, unknown>)[shift] ? usualTimes(shift) as { from: number, to: number } : { from: 0, to: 0 })
  return {
    id: doc.id,
    month: data.month ?? null,
    date,
    dateLabel: date ? formatDate(date) as string : null,
    ...shiftInfo(shift),
    staffId,
    staffName: person?.name ?? null,
    job: person?.job ?? null,
    status: data.status ?? null,
    partial: spot?.partial ?? false,
    hoursLabel: formatTimes(hours) as string,
    warnings: person && data.status === 'pending' ? warningsFor(loaded, person, date, shift, hours) : [],
    createdAt: jsonSafe(data.createdAt) ?? null,
    decidedAt: jsonSafe(data.decidedAt) ?? null,
  }
}

export async function listCallOuts(store: Store, input: Record<string, unknown>, clock: Clock) {
  const allPending = optionalBoolean(input.allPending, 'allPending') === true
  const month = allPending ? null : parseMonth(input.month, monthInNewYork(clock.now()))
  const status = allPending ? 'pending' : parseStatus(input.status, ['pending', 'confirmed', 'kept'])
  let docs = month
    ? await store.list('callOutRequests', { whereField: 'month', whereValue: month })
    : await store.list('callOutRequests', { whereField: 'status', whereValue: 'pending' })
  if (status) docs = docs.filter((doc) => doc.data.status === status)
  docs.sort((a, b) => a.id.localeCompare(b.id))
  const postedByMonth = new Map<string, Doc | null>()
  const staff = await loadStaff(store)
  const staffById = new Map(staff.map((person) => [person.id, person]))
  const requests = []
  for (const doc of docs.slice(0, LIST_CAP)) {
    const data = doc.data
    const docMonth = typeof data.month === 'string' ? data.month : ''
    if (!postedByMonth.has(docMonth) && docMonth) postedByMonth.set(docMonth, await store.get('published', scheduleId(docMonth) as string))
    const posted = postedByMonth.get(docMonth)
    const assignments = (posted?.assignments ?? {}) as Doc
    const date = typeof data.date === 'string' ? data.date : ''
    const shift = typeof data.shift === 'string' ? data.shift : ''
    const staffId = typeof data.staffId === 'string' ? data.staffId : ''
    requests.push({
      id: doc.id,
      month: data.month ?? null,
      date,
      dateLabel: date ? formatDate(date) as string : null,
      ...shiftInfo(shift),
      staffId,
      staffName: staffById.get(staffId)?.name ?? null,
      status: data.status ?? null,
      stillAssigned: Boolean(date && shift && staffId && (assignedTo(assignments, date, shift) as string[]).includes(staffId)),
      createdAt: jsonSafe(data.createdAt) ?? null,
      decidedAt: jsonSafe(data.decidedAt) ?? null,
    })
  }
  let recorded: ReturnType<typeof describeRecorded>[] = []
  if (month) {
    const draft = await store.get('schedules', scheduleId(month) as string)
    recorded = callOutList(draft).map((callOut) => describeRecorded(callOut, staffById))
  }
  return {
    month,
    allPending,
    truncated: docs.length > LIST_CAP,
    requests,
    recordedCallOuts: recorded,
  }
}

export async function getAvailability(store: Store, input: Record<string, unknown>, clock: Clock) {
  const month = parseMonth(input.month, monthInNewYork(clock.now()))
  const loaded = await loadContext(store, month)
  const offById = new Map<string, unknown[]>()
  for (const doc of loaded.monthly) {
    const staffId = typeof doc.data.staffId === 'string' ? doc.data.staffId : ''
    offById.set(staffId, Array.isArray(doc.data.offDates) ? doc.data.offDates as unknown[] : [])
  }
  return {
    month,
    people: loaded.staff.map((person) => ({
      staffId: person.id,
      name: person.name,
      job: person.job,
      active: person.active,
      picksDates: loaded.pickers.has(person.id),
      weekly: loaded.pickers.has(person.id) ? {} : jsonSafe(loaded.weekly[person.id]) ?? {},
      dates: loaded.pickers.has(person.id)
        ? jsonSafe(loaded.monthlyOf.get(person.id)?.dates) ?? {}
        : {},
      offDates: offById.get(person.id) ?? [],
      confirmedForMonth: loaded.confirmedStaff.has(person.id),
    })),
  }
}

export async function suggestCoverage(store: Store, input: Record<string, unknown>, clock: Clock) {
  const date = parseDate(input.date)
  const shift = parseShift(input.shift)
  const month = date.slice(0, 7)
  if (input.month !== undefined && parseMonth(input.month, month) !== month) throw new ActionError('month does not match date.')
  const loaded = await loadContext(store, month)
  const basis = loaded.draft ? 'draft' : loaded.posted ? 'posted' : 'none'
  const assignments = loaded.draft ? loaded.merged : loaded.postedAssignments
  const result = candidatesFor(contextForRules(loaded, assignments), date, shift) as {
    gap: Spot | undefined
    best: Fit[]
    others: Fit[]
  }
  const mapFit = (fit: Fit, eligible: boolean) => ({
    staffId: fit.person.id,
    name: fit.person.name,
    job: fit.person.job,
    phone: fit.person.phone,
    shift,
    from: fit.times.from,
    to: fit.times.to,
    hoursAdded: fit.times.to - fit.times.from,
    hoursThisWeek: fit.hours,
    eligible,
    reasons: fit.reasons,
  })
  return {
    date,
    dateLabel: formatDate(date) as string,
    ...shiftInfo(shift),
    basis,
    note: basis === 'none'
      ? 'There is no schedule for this month yet.'
      : result.gap
        ? null
        : 'That shift has no open spot on the schedule used here.',
    gap: result.gap ? describeSpot({ ...result.gap, date, shift }) : null,
    best: (result.best ?? []).map((fit) => mapFit(fit, true)),
    others: (result.others ?? []).map((fit) => mapFit(fit, false)),
  }
}

export async function listAudit(store: Store, input: Record<string, unknown>) {
  const limit = input.limit === undefined ? 20 : input.limit
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new ActionError('limit must be an integer from 1 to 50.')
  }
  const docs = await store.list('auditLog', { orderBy: 'at', direction: 'desc', limit })
  return {
    entries: docs.map((doc) => ({
      id: doc.id,
      actor: doc.data.actor ?? null,
      action: doc.data.action ?? null,
      at: jsonSafe(doc.data.at) ?? null,
      staffId: doc.data.staffId ?? null,
      date: doc.data.date ?? null,
      shift: doc.data.shift ?? null,
      requestId: doc.data.requestId ?? null,
      summary: doc.data.summary ?? null,
      reason: doc.data.reason ?? null,
      recipients: jsonSafe(doc.data.recipients) ?? null,
      text: doc.data.text ?? null,
    })),
  }
}

function parseStatus(value: unknown, allowed: string[]): string | null {
  if (value === undefined) return null
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new ActionError(`status must be one of: ${allowed.join(', ')}.`)
  }
  return value
}
