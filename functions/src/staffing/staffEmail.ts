// Emails to staff from the website's own address (support@), so they don't depend on Firebase's
// shared mail servers. Each one is plain text with the hours spelled out.
import {
  CHOICES, SHIFT_IDS, assignedTo, datesIn, formatDate, formatMonth, formatTimes, scheduleId, startDate, timesFor, usualTimes,
} from '../scheduling/rules.js'
import type { MailProvider } from './notify'
import { SERVER_TIMESTAMP, type Store } from './store'

type Doc = Record<string, unknown>
type Times = { from: number, to: number }

export const SITE = 'https://humanecareresidentialhomes.com'
const SIGN_OFF = ['', 'Thank you,', 'Humane Care Residential Homes']
const firstName = (name: unknown) => String(name ?? '').trim().split(/\s+/)[0] || 'there'

/** "Evening" for 5pm to 12am, "Short Evening" for 5pm to 9pm, and the usual name otherwise. */
export function shiftLabel(shift: string, times: Times) {
  const choice = Object.values(CHOICES as Record<string, { shift: string, from: number, to: number, name: string }>)
    .find((c) => c.shift === shift && c.from === times.from && c.to === times.to)
  return `${choice?.name ?? (CHOICES as Record<string, { name: string }>)[shift].name}, ${formatTimes(times)}`
}

/** One line per shift: "Fri, Jan 1: Evening, 5pm–12am", dated the day they arrive. */
export function shiftLines(assignments: Doc, month: string, staffId: string) {
  const lines: string[] = []
  for (const date of datesIn(month) as string[]) {
    for (const shift of SHIFT_IDS as string[]) {
      if (!(assignedTo(assignments, date, shift) as string[]).includes(staffId)) continue
      const times = timesFor(assignments, date, shift, staffId) as Times
      lines.push(`${formatDate(startDate(date, times))}: ${shiftLabel(shift, times)}`)
    }
  }
  return lines
}

export function inviteEmail(name: unknown, link: string, reason: 'invite' | 'emailChanged') {
  return {
    subject: reason === 'invite' ? 'Set up your Humane Care staff login' : 'Your Humane Care login email changed',
    text: [
      `Hi ${firstName(name)},`,
      '',
      reason === 'invite'
        ? 'Humane Care Residential Homes set up a login for you on the staff page, where you see your schedule and set your availability.'
        : 'Your manager changed the email you sign in with to this address. Your old password no longer works.',
      '',
      'Choose your password here:',
      link,
      '',
      'This link works for 1 hour. If it has expired, ask your manager to send a new one.',
      `After that, sign in at ${SITE}/login`,
      ...SIGN_OFF,
    ].join('\n'),
  }
}

export function scheduleEmail(name: unknown, month: string, lines: string[], changed: boolean, hasAccess: boolean) {
  const label = formatMonth(month) as string
  return {
    subject: changed ? `Your ${label} schedule changed` : `The ${label} schedule is posted`,
    text: [
      `Hi ${firstName(name)},`,
      '',
      changed ? `Your shifts for ${label} changed. Here is your updated list.` : `The ${label} schedule is posted.`,
      '',
      ...(lines.length ? [`Your shifts (${lines.length}):`, ...lines] : [`You have no shifts in ${label}.`]),
      '',
      hasAccess
        ? `See the full schedule and open shifts at ${SITE}/staff`
        : 'You don\'t have a login for the staff page yet. Ask your manager to send you an invite.',
      ...SIGN_OFF,
    ].join('\n'),
  }
}

export function decisionEmail(name: unknown, kind: 'shiftRequest' | 'callOut', status: string, when: string, phone: string) {
  const call = phone ? `call ${phone}` : 'call a manager'
  const body: Record<string, [string, string]> = {
    'shiftRequest/approved': ['Your shift request was approved', `You're on the schedule for ${when}.`],
    'shiftRequest/declined': ['Your shift request was not approved', `Your request for ${when} was not approved. Questions? Please ${call}.`],
    'callOut/confirmed': ['Your call-out is confirmed', `You're off ${when}. A manager has your call-out.`],
    'callOut/kept': ['A manager still needs you on your shift', `A manager still needs you for ${when}. You're still on the schedule. Please ${call} to talk about it.`],
  }
  const [subject, line] = body[`${kind}/${status}`]
  return { subject, text: [`Hi ${firstName(name)},`, '', line, '', `See your shifts at ${SITE}/staff`, ...SIGN_OFF].join('\n') }
}

type Result = { sent: number, failed: number, skipped: number }

async function sendEach(mail: MailProvider, list: Array<{ id: string, email: string, message: { subject: string, text: string } }>) {
  const result: Result & { failedIds: string[] } = { sent: 0, failed: 0, skipped: 0, failedIds: [] }
  for (const { id, email, message } of list) {
    try {
      await mail.send({ to: email, ...message })
      result.sent += 1
    } catch (err) {
      // One bad address must not stop everyone else's
      result.failed += 1
      result.failedIds.push(id)
      console.error(`Email to staff ${id} failed:`, err instanceof Error ? err.message : err)
    }
  }
  return result
}

const emailOf = (doc: Doc | null) => (typeof doc?.email === 'string' ? doc.email.trim() : '')

/**
 * Emails active staff that `month` is posted, each with their own shifts. `staffIds` limits it to
 * people whose shifts changed. The same posting is never emailed twice.
 */
export async function sendScheduleEmails(store: Store, mail: MailProvider, month: string, staffIds?: string[]) {
  if (!mail.configured) throw new Error('Email is not configured.')
  const published = await store.get('published', scheduleId(month) as string)
  if (!published) throw new Error('That month is not posted.')
  const at = published.publishedAt as { toMillis?: () => number } | undefined
  const key = `${month}_${at?.toMillis?.() ?? String(published.publishedAt)}_${staffIds ? 'changed' : 'all'}`
  const claimed = await store.runTransaction(async (tx) => {
    if (await tx.get('scheduleEmails', key)) return false
    tx.set('scheduleEmails', key, { month, startedAt: SERVER_TIMESTAMP })
    return true
  })
  if (!claimed) return { sent: 0, failed: 0, skipped: 0, already: true }

  const assignments = (published.assignments ?? {}) as Doc
  const only = staffIds && new Set(staffIds)
  const staff = (await store.list('staff')).filter(({ id, data }) => data.active !== false && (!only || only.has(id)))
  const withEmail = staff.filter(({ data }) => emailOf(data))
  const result = await sendEach(mail, withEmail.map(({ id, data }) => ({
    id,
    email: emailOf(data),
    message: scheduleEmail(data.name, month, shiftLines(assignments, month, id), Boolean(only), data.hasAccess === true),
  })))
  await store.runTransaction(async (tx) => {
    tx.set('scheduleEmails', key, { month, finishedAt: SERVER_TIMESTAMP, sent: result.sent, failedIds: result.failedIds })
  })
  return { sent: result.sent, failed: result.failed, skipped: staff.length - withEmail.length }
}

/** Emails someone that a manager answered their shift request or call-out. Sent once per answer. */
export async function sendDecisionEmail(store: Store, mail: MailProvider, kind: 'shiftRequest' | 'callOut', id: string) {
  if (!mail.configured) throw new Error('Email is not configured.')
  const collection = kind === 'shiftRequest' ? 'shiftRequests' : 'callOutRequests'
  const request = await store.get(collection, id)
  const status = String(request?.status ?? '')
  const answers = kind === 'shiftRequest' ? ['approved', 'declined'] : ['confirmed', 'kept']
  if (!request || !answers.includes(status)) throw new Error('That request has not been answered.')
  if (request.emailedStatus === status) return { sent: 0, already: true }
  const staffId = String(request.staffId)
  const person = await store.get('staff', staffId)
  const email = emailOf(person)
  if (!email) return { sent: 0, noEmail: true }

  const [date, shift, month] = [String(request.date), String(request.shift), String(request.month)]
  const published = await store.get('published', scheduleId(month) as string)
  const draft = await store.get('schedules', scheduleId(month) as string)
  // Their own hours: on the schedule, or what was saved when they called out
  const saved = ((draft?.callOuts ?? {}) as Record<string, { times?: Times }>)[`${date}_${shift}_${staffId}`]?.times
  const onSchedule = (assignedTo(published?.assignments ?? {}, date, shift) as string[]).includes(staffId)
  const times = (saved ?? (onSchedule ? timesFor(published?.assignments, date, shift, staffId) : usualTimes(shift))) as Times
  const settings = await store.get('settings', 'scheduling')
  const message = decisionEmail(person?.name, kind, status, `${formatDate(startDate(date, times))}, ${shiftLabel(shift, times)}`,
    typeof settings?.callOutPhone === 'string' ? settings.callOutPhone : '')
  await mail.send({ to: email, ...message })
  await store.runTransaction(async (tx) => {
    tx.update(collection, id, [{ path: ['emailedStatus'], value: status }, { path: ['emailedAt'], value: SERVER_TIMESTAMP }])
  })
  return { sent: 1 }
}
