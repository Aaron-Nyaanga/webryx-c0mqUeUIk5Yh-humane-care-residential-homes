import {
  OVERTIME_AFTER, SHIFT_IDS, SHIFTS, addMonths, assignedTo, breaksRest, findProblems,
  isAvailable, maxHoursOf, openGaps, scheduleId, shiftsFor, startDate, usualTimes, weekHours,
} from '../scheduling/rules.js'
import { reasonsAgainst } from '../scheduling/suggest.js'
import { ActionError } from './errors'
import { optionalBoolean, parseDate, parseShift, parseStaffId } from './ids'
import { SERVER_TIMESTAMP, type NestedField, type Store, type StoreTx } from './store'

// Adding and removing people follows the schedule page: the same change is written to the
// draft and the posted copy. The page shows reasons and still lets a manager add the person.
// Those reasons are warnings here. Time off, a recorded call-out, another shift that day,
// too little rest, and a week over the person's own limit are refused unless override is true.

type Doc = Record<string, unknown>
type Hours = { from: number, to: number }
type RosterPerson = {
  id: string
  name: string
  job: string
  employment: string
  maxHours: number | null
  guaranteed: unknown
  active: boolean
  email: string
}

export interface PlacementReview {
  hard: string[]
  warnings: string[]
  hours: Hours
  custom: boolean
}

function shiftTitle(shift: string): string {
  return (SHIFTS as Record<string, { name: string }>)[shift].name
}

function rosterFrom(id: string, data: Doc): RosterPerson {
  return {
    id,
    name: typeof data.name === 'string' ? data.name : '',
    job: typeof data.job === 'string' ? data.job : '',
    employment: typeof data.employment === 'string' ? data.employment : '',
    maxHours: typeof data.maxHours === 'number' ? data.maxHours : null,
    guaranteed: data.guaranteed ?? {},
    active: data.active !== false,
    email: typeof data.email === 'string' ? data.email : '',
  }
}

function idsOn(all: Doc, date: string, shift: string): string[] {
  const value = (all as any)?.[date]?.[shift]
  if (value == null) return []
  if (!Array.isArray(value)) throw new ActionError('The schedule data for that shift is not a list of people.')
  return value.filter((id) => typeof id === 'string')
}

function shiftFields(date: string, shift: string, ids: string[], times: Record<string, unknown> | undefined): NestedField[] {
  const kept = Object.fromEntries(Object.entries(times ?? {}).filter(([id]) => ids.includes(id)))
  return [
    { path: ['assignments', date, shift], value: ids },
    { path: ['assignments', date, 'times', shift], value: kept },
  ]
}

function assignmentsOf(doc: Doc | null): Doc {
  const value = doc?.assignments
  if (value == null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) throw new ActionError('That schedule could not be read.')
  return value as Doc
}

function requireBoth(draft: Doc | null, posted: Doc | null) {
  if (!draft) throw new ActionError('There is no draft schedule for that month.')
  if (!posted) throw new ActionError('That month is not posted yet, so staff would not see the change. Post the schedule on the admin page first.')
  return { draft, posted }
}

/** Schedule hour numbers, the same from/to suggest_coverage returns. Omit both for the usual shift. */
export function resolveHours(shift: string, from: unknown, to: unknown): { hours: Hours, custom: boolean } {
  if (from === undefined && to === undefined) return { hours: usualTimes(shift) as Hours, custom: false }
  if (typeof from !== 'number' || typeof to !== 'number' || Number.isNaN(from) || Number.isNaN(to)) {
    throw new ActionError('from and to must both be numbers. Use the schedule hours suggest_coverage returns, such as 9 and 21, or 21 and 33 for a night shift.')
  }
  if (from >= to) throw new ActionError('from must be earlier than to.')
  const usual = usualTimes(shift) as Hours
  if (from >= usual.to || to <= usual.from) {
    throw new ActionError(`Those hours are outside ${shiftTitle(shift)}. Add them to the shift closest to those hours.`)
  }
  return { hours: { from, to }, custom: from !== usual.from || to !== usual.to }
}

function offDatesOf(doc: Doc | null): string[] {
  return Array.isArray(doc?.offDates) ? doc.offDates.filter((date) => typeof date === 'string') : []
}

function weeklyOf(person: unknown, usual: Doc | null, monthly: Doc | null): Record<string, string[]> {
  const weekly = shiftsFor(person as never, usual, monthly) as unknown
  if (!weekly || typeof weekly !== 'object' || Array.isArray(weekly)) return {}
  return weekly as Record<string, string[]>
}

function callOutsOf(draft: Doc | null): Array<{ staffId: string, date: string }> {
  const raw = draft?.callOuts
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  return Object.values(raw as Record<string, Doc>).map((value) => ({
    staffId: typeof value?.staffId === 'string' ? value.staffId : '',
    date: typeof value?.date === 'string' ? value.date : '',
  })).filter((value) => value.staffId && value.date)
}

function withPerson(all: Doc, date: string, shift: string, staffId: string, custom: Hours | null): Doc {
  const next = structuredClone(all) as any
  const day = { ...(next[date] ?? {}) }
  const ids = [...(Array.isArray(day[shift]) ? day[shift] : []).filter((id: string) => id !== staffId), staffId]
  day[shift] = ids
  const times = { ...(day.times ?? {}) }
  const shiftTimes = { ...(times[shift] ?? {}) }
  if (custom) shiftTimes[staffId] = custom
  else delete shiftTimes[staffId]
  times[shift] = shiftTimes
  day.times = times
  next[date] = day
  return next
}

function withoutPerson(all: Doc, date: string, shift: string, staffId: string): Doc {
  const next = structuredClone(all) as any
  const day = { ...(next[date] ?? {}) }
  day[shift] = [...(Array.isArray(day[shift]) ? day[shift] : [])].filter((id: string) => id !== staffId)
  if (day.times?.[shift]) {
    const shiftTimes = { ...day.times[shift] }
    delete shiftTimes[staffId]
    day.times = { ...day.times, [shift]: shiftTimes }
  }
  next[date] = day
  return next
}

export function reviewPlacement(input: {
  person: RosterPerson
  date: string
  shift: string
  hours: Hours
  assignments: Doc
  weekly: Record<string, Record<string, string[]>>
  offDates: Record<string, string[]>
  callOuts: Array<{ staffId: string, date: string }>
  staff: RosterPerson[]
  adding: boolean
}): PlacementReview {
  const { person, date, shift, hours, assignments, weekly, offDates, callOuts, staff, adding } = input
  const hard: string[] = []
  const warnings: string[] = []
  if (!person.name) hard.push('No staff member with that id.')
  else if (!person.active) hard.push(`${person.name} is not active, so the schedule page will not add them.`)
  if (adding && idsOn(assignments, date, shift).includes(person.id)) hard.push(`${person.name} is already on that shift.`)
  const others = (SHIFT_IDS as string[]).filter((other) => other !== shift && assignedTo(assignments, date, other).includes(person.id))
  if (others.length) hard.push(`${person.name} is already working ${others.map((other) => shiftTitle(other)).join(' and ')} that day.`)
  if (breaksRest(assignments, person.id, date, shift, hours)) hard.push(`${person.name} would have less than 10 hours of rest around that shift.`)
  // 12am hours are worked the day after the schedule date
  const dayOff = (offDates[person.id] ?? []).includes(startDate(date, hours) as string)
  if (dayOff) hard.push(`${person.name} has that date off.`)
  if (callOuts.some((callOut) => callOut.staffId === person.id && callOut.date === date)) {
    hard.push(`${person.name} has a recorded call-out that day.`)
  }
  const week = (weekHours(assignments, person.id, date) as number) + (adding ? hours.to - hours.from : 0)
  if (adding && week > maxHoursOf(person)) hard.push(`${person.name} would be at ${week} hours that week, over their ${maxHoursOf(person)}-hour limit.`)
  if (adding && week > OVERTIME_AFTER) warnings.push(`overtime: ${week} hours`)
  if (adding && !dayOff && !isAvailable(person, date, shift, weekly, offDates, hours)) {
    warnings.push('not on their usual availability')
  }
  if (adding) {
    const mix = (reasonsAgainst({ assignments, staff, weekly, offDates, callOuts } as never, person, date, shift, hours) as string[])
      .filter((reason) => reason === 'would make 3 DSPs, no nurse')
    warnings.push(...mix)
  }
  return { hard: [...new Set(hard)], warnings: [...new Set(warnings)], hours, custom: false }
}

function nurseWarnings(assignments: Doc, date: string, staff: RosterPerson[], weekly: Record<string, Record<string, string[]>>, offDates: Record<string, string[]>): string[] {
  const problems = findProblems({ month: date.slice(0, 7), assignments, staff, weekly, offDates }) as Array<{ type?: string, date?: string, message?: string }>
  return problems.filter((problem) => problem.date === date && problem.type === 'nurse' && problem.message).map((problem) => problem.message as string)
}

function refusal(name: string, review: PlacementReview, override: boolean): void {
  const blocked = review.hard.filter((item) => override ? /already on that shift|not active|No staff member/.test(item) : true)
  if (!blocked.length) return
  const overridable = review.hard.filter((item) => !/already on that shift|not active|No staff member/.test(item))
  const lines = [`Cannot assign ${name}.`, ...blocked.map((item) => `- ${item}`)]
  if (!override && overridable.length) {
    lines.push('The schedule page would still let a manager add them. Pass override true to do that.')
  }
  throw new ActionError(lines.join(' '))
}

function fieldsFrom(all: Doc, slots: Array<{ date: string, shift: string }>): NestedField[] {
  return slots.flatMap((slot) => shiftFields(slot.date, slot.shift, idsOn(all, slot.date, slot.shift), (all as any)[slot.date]?.times?.[slot.shift]))
}

async function readPersonContext(tx: StoreTx, personId: string, month: string) {
  const staffDoc = await tx.get('staff', personId)
  if (!staffDoc || typeof staffDoc.name !== 'string' || !staffDoc.name.trim()) throw new ActionError('No staff member with that id.')
  const person = rosterFrom(personId, staffDoc)
  const monthly = await tx.get('monthAvailability', `${month}_${personId}`)
  const availability = weeklyOf(person, await tx.get('availability', personId), monthly)
  const offDates = offDatesOf(monthly)
  return { person, availability, offDates }
}

async function readMonth(tx: StoreTx, month: string) {
  const key = scheduleId(month) as string
  const draft = await tx.get('schedules', key)
  const posted = await tx.get('published', key)
  const previous = scheduleId(addMonths(month, -1) as string) as string
  const next = scheduleId(addMonths(month, 1) as string) as string
  return {
    month,
    key,
    ...requireBoth(draft, posted),
    before: assignmentsOf(await tx.get('schedules', previous)),
    after: assignmentsOf(await tx.get('schedules', next)),
  }
}

function mergedDraft(monthDoc: Awaited<ReturnType<typeof readMonth>>, draftAssignments: Doc): Doc {
  return { ...monthDoc.before, ...monthDoc.after, ...draftAssignments }
}

function writePair(
  tx: StoreTx,
  key: string,
  draftAssignments: Doc,
  postedAssignments: Doc,
  slots: Array<{ date: string, shift: string }>,
  people: Array<{ id: string, name: string, job: string }>,
) {
  tx.update('schedules', key, [...fieldsFrom(draftAssignments, slots), { path: ['updatedAt'], value: SERVER_TIMESTAMP }])
  tx.update('published', key, [
    ...fieldsFrom(postedAssignments, slots),
    ...people.map((person) => ({ path: ['people', person.id], value: { name: person.name, job: person.job || null } })),
    { path: ['publishedAt'], value: SERVER_TIMESTAMP },
  ])
}

export async function assignToShift(store: Store, input: Record<string, unknown>) {
  const date = parseDate(input.date)
  const shift = parseShift(input.shift)
  const staffId = parseStaffId(input.staffId)
  const override = optionalBoolean(input.override, 'override') === true
  const dryRun = optionalBoolean(input.dryRun, 'dryRun') === true
  const requested = resolveHours(shift, input.from, input.to)
  const month = date.slice(0, 7)
  const roster = (await store.list('staff')).map((doc) => rosterFrom(doc.id, doc.data))

  return store.runTransaction(async (tx) => {
    const monthDoc = await readMonth(tx, month)
    const { person, availability, offDates } = await readPersonContext(tx, staffId, month)
    const draftAssignments = assignmentsOf(monthDoc.draft)
    const postedAssignments = assignmentsOf(monthDoc.posted)
    const callOuts = callOutsOf(monthDoc.draft)
    const gap = (openGaps(postedAssignments, date, ((id: string) => roster.find((member) => member.id === id)?.job) as never) as Array<{ shift: string, from: number, to: number, partial: boolean }>)
      .find((item) => item.shift === shift)
    const hours = requested.custom || input.from !== undefined ? requested.hours : gap?.partial ? { from: gap.from, to: gap.to } : requested.hours
    const custom = input.from !== undefined ? requested.custom : Boolean(gap?.partial)
    const base = mergedDraft(monthDoc, draftAssignments)
    const staff = roster.map((member) => member.id === staffId ? person : member)
    const weekly = { [staffId]: availability }
    const off = { [staffId]: offDates }
    const review = reviewPlacement({
      person, date, shift, hours, assignments: base, weekly, offDates: off, callOuts, staff, adding: true,
    })
    review.custom = custom
    review.warnings.push(...nurseWarnings(withPerson(base, date, shift, staffId, custom ? hours : null), date, staff, weekly, off))
    refusal(person.name, review, override)
    const result = {
      message: dryRun ? 'Dry run only. Nothing was written.' : `${person.name} is on the posted schedule.`,
      dryRun,
      staffId,
      staffName: person.name,
      date,
      shift,
      shiftName: shiftTitle(shift),
      ...hours,
      hoursAdded: hours.to - hours.from,
      custom,
      warnings: review.warnings,
      overridden: override ? review.hard.filter((item) => !/already on that shift|not active|No staff member/.test(item)) : [],
    }
    if (dryRun) return result
    const nextDraft = withPerson(draftAssignments, date, shift, staffId, custom ? hours : null)
    const nextPosted = withPerson(postedAssignments, date, shift, staffId, custom ? hours : null)
    writePair(tx, monthDoc.key, nextDraft, nextPosted, [{ date, shift }], [person])
    tx.add('auditLog', {
      actor: 'mcp',
      action: 'assign_to_shift',
      at: SERVER_TIMESTAMP,
      staffId,
      date,
      shift,
      summary: result.message,
      warnings: review.warnings,
      overridden: result.overridden,
    })
    return { ...result, audited: true }
  })
}

export async function removeFromShift(store: Store, input: Record<string, unknown>) {
  const date = parseDate(input.date)
  const shift = parseShift(input.shift)
  const staffId = parseStaffId(input.staffId)
  const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
  if (!reason || reason.length > 500) throw new ActionError('reason is required and must be 500 characters or fewer.')
  const month = date.slice(0, 7)
  return store.runTransaction(async (tx) => {
    const monthDoc = await readMonth(tx, month)
    const staffDoc = await tx.get('staff', staffId)
    const name = typeof staffDoc?.name === 'string' && staffDoc.name.trim() ? staffDoc.name : 'This person'
    const draftAssignments = assignmentsOf(monthDoc.draft)
    const postedAssignments = assignmentsOf(monthDoc.posted)
    const onDraft = idsOn(draftAssignments, date, shift).includes(staffId)
    const onPosted = idsOn(postedAssignments, date, shift).includes(staffId)
    if (!onDraft && !onPosted) throw new ActionError(`${name} is not on that shift.`)
    const nextDraft = withoutPerson(draftAssignments, date, shift, staffId)
    const nextPosted = withoutPerson(postedAssignments, date, shift, staffId)
    writePair(tx, monthDoc.key, nextDraft, nextPosted, [{ date, shift }], [])
    const message = `${name} was removed from the posted schedule. This was not recorded as a call-out.`
    tx.add('auditLog', {
      actor: 'mcp', action: 'remove_from_shift', at: SERVER_TIMESTAMP, staffId, date, shift, reason, summary: message,
    })
    return {
      message,
      staffId,
      staffName: name,
      date,
      shift,
      shiftName: shiftTitle(shift),
      reason,
      audited: true,
    }
  })
}

export async function swapShifts(store: Store, input: Record<string, unknown>) {
  const left = { date: parseDate(input.dateA, 'dateA'), shift: parseShift(input.shiftA), staffId: parseStaffId(input.staffA) }
  const right = { date: parseDate(input.dateB, 'dateB'), shift: parseShift(input.shiftB), staffId: parseStaffId(input.staffB) }
  if (left.staffId === right.staffId) throw new ActionError('Choose two different people.')
  if (left.date === right.date && left.shift === right.shift) throw new ActionError('Choose two different shifts.')
  const override = optionalBoolean(input.override, 'override') === true
  const roster = (await store.list('staff')).map((doc) => rosterFrom(doc.id, doc.data))

  return store.runTransaction(async (tx) => {
    const months = [...new Set([left.date.slice(0, 7), right.date.slice(0, 7)])]
    const monthDocs = new Map<string, Awaited<ReturnType<typeof readMonth>>>()
    for (const month of months) monthDocs.set(month, await readMonth(tx, month))
    const contexts = [
      await readPersonContext(tx, left.staffId, left.date.slice(0, 7)),
      await readPersonContext(tx, right.staffId, right.date.slice(0, 7)),
    ]
    const byStaff = new Map(contexts.map((item) => [item.person.id, item]))
    const drafts = new Map<string, Doc>()
    const posteds = new Map<string, Doc>()
    for (const [month, doc] of monthDocs) {
      drafts.set(month, assignmentsOf(doc.draft))
      posteds.set(month, assignmentsOf(doc.posted))
    }
    const taken = (all: Map<string, Doc>, slot: typeof left, staffId: string) =>
      idsOn(all.get(slot.date.slice(0, 7)) ?? {}, slot.date, slot.shift).includes(staffId)
    if (!taken(drafts, left, left.staffId) && !taken(posteds, left, left.staffId)) {
      throw new ActionError(`${byStaff.get(left.staffId)?.person.name ?? 'The first person'} is not on the first shift.`)
    }
    if (!taken(drafts, right, right.staffId) && !taken(posteds, right, right.staffId)) {
      throw new ActionError(`${byStaff.get(right.staffId)?.person.name ?? 'The second person'} is not on the second shift.`)
    }
    const customOn = (all: Map<string, Doc>, slot: typeof left, staffId: string): Hours | null => {
      const month = slot.date.slice(0, 7)
      const value = (all.get(month) as any)?.[slot.date]?.times?.[slot.shift]?.[staffId]
      return value && typeof value.from === 'number' && typeof value.to === 'number' ? { from: value.from, to: value.to } : null
    }
    const apply = (all: Map<string, Doc>) => {
      const leftHours = customOn(all, left, left.staffId)
      const rightHours = customOn(all, right, right.staffId)
      const next = new Map<string, Doc>()
      for (const [month, assignments] of all) next.set(month, structuredClone(assignments) as Doc)
      const drop = (slot: typeof left, staffId: string) => {
        const month = slot.date.slice(0, 7)
        next.set(month, withoutPerson(next.get(month) ?? {}, slot.date, slot.shift, staffId))
      }
      const add = (slot: typeof left, staffId: string, hours: Hours | null) => {
        const month = slot.date.slice(0, 7)
        next.set(month, withPerson(next.get(month) ?? {}, slot.date, slot.shift, staffId, hours))
      }
      drop(left, left.staffId)
      drop(right, right.staffId)
      add(right, left.staffId, rightHours)
      add(left, right.staffId, leftHours)
      return next
    }
    const nextDrafts = apply(drafts)
    const nextPosteds = apply(posteds)
    const reviews = [left, right].map((_, index) => {
      const destination = index === 0 ? right : left
      const incoming = index === 0 ? left.staffId : right.staffId
      const person = byStaff.get(incoming)!.person
      const month = destination.date.slice(0, 7)
      const monthDoc = monthDocs.get(month)!
      const after = { ...monthDoc.before, ...monthDoc.after, ...nextDrafts.get(month) }
      const hours = ((nextDrafts.get(month) as any)?.[destination.date]?.times?.[destination.shift]?.[incoming] as Hours | undefined)
        ?? (usualTimes(destination.shift) as Hours)
      const context = byStaff.get(incoming)!
      const staff = roster.map((member) => member.id === incoming ? person : member)
      const weekly = { [incoming]: context.availability }
      const offDates = { [incoming]: context.offDates }
      const review = reviewPlacement({
        person,
        date: destination.date,
        shift: destination.shift,
        hours,
        assignments: withoutPerson(after, destination.date, destination.shift, incoming),
        weekly,
        offDates,
        callOuts: callOutsOf(monthDoc.draft),
        staff,
        adding: true,
      })
      review.warnings.push(...nurseWarnings(after, destination.date, staff, weekly, offDates))
      return review
    })
    reviews.forEach((review, index) => refusal(byStaff.get(index === 0 ? left.staffId : right.staffId)!.person.name, review, override))
    const slotsFor = (month: string) => [left, right].filter((slot) => slot.date.slice(0, 7) === month)
    for (const [month, doc] of monthDocs) {
      writePair(
        tx,
        doc.key,
        nextDrafts.get(month) ?? {},
        nextPosteds.get(month) ?? {},
        slotsFor(month),
        [byStaff.get(left.staffId)!.person, byStaff.get(right.staffId)!.person],
      )
    }
    const message = `${byStaff.get(left.staffId)!.person.name} and ${byStaff.get(right.staffId)!.person.name} swapped shifts. The posted schedule is updated.`
    tx.add('auditLog', {
      actor: 'mcp',
      action: 'swap_shifts',
      at: SERVER_TIMESTAMP,
      summary: message,
      date: left.date,
      shift: left.shift,
      staffId: left.staffId,
      warnings: reviews.flatMap((review) => review.warnings),
    })
    return {
      message,
      warnings: reviews.flatMap((review) => review.warnings),
      overridden: override ? reviews.flatMap((review) => review.hard.filter((item) => !/already on that shift|not active|No staff member/.test(item))) : [],
      audited: true,
    }
  })
}
