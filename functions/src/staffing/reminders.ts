import { addMonths, formatMonth, scheduleId } from '../scheduling/rules.js'
import { type Clock, dateInNewYork } from './clock'
import type { MailProvider } from './notify'
import { SERVER_TIMESTAMP, type Store } from './store'

/** Availability is due on this day of the month before. The availability page says the same. */
export const DUE_DAY = 20
/** 9am on the 1st, 17th, 18th and 19th, Virginia time. */
export const REMINDER_SCHEDULE = '0 9 1,17-19 * *'
const STAFF_PAGE = 'https://humanecareresidentialhomes.com/staff'

export function reminderEmail(name: string, month: string, due: string, daysLeft: number, hasAccess: boolean) {
  const [monthName] = (formatMonth(month) as string).split(' ')
  const [dueMonth] = (formatMonth(due) as string).split(' ')
  const when = daysLeft === 1 ? `tomorrow, ${dueMonth} ${DUE_DAY}` : `by ${dueMonth} ${DUE_DAY}`
  return {
    subject: `${daysLeft === 1 ? 'Due tomorrow' : 'Reminder'}: set your ${monthName} availability`,
    text: [
      `Hi ${name.trim().split(/\s+/)[0]},`,
      '',
      `Please set your availability for ${formatMonth(month)}. It is due ${when}.`,
      '',
      ...(hasAccess
        ? [`1. Sign in at ${STAFF_PAGE}`, '2. Open "My availability"', `3. Choose the shifts you can work in ${monthName}, then save`]
        : ['You don\'t have a login for the staff page yet. Please ask your manager to send you an invite.']),
      '',
      'Thank you,',
      'Humane Care Residential Homes',
    ].join('\n'),
  }
}

/**
 * Emails active staff who haven't sent next month's availability. Safe to run twice: each day is
 * claimed first, so a repeated run sends nothing.
 */
export async function sendAvailabilityReminders(store: Store, clock: Clock, mail: MailProvider) {
  const today = dateInNewYork(clock.now())
  const due = today.slice(0, 7)
  const month = addMonths(due, 1) as string
  if (!mail.configured) throw new Error('Email is not configured, so no reminders were sent.')
  // Once a schedule is posted, its availability can't change
  if (await store.get('published', scheduleId(month) as string)) return { month, sent: 0, failed: 0, skipped: 'posted' }

  const claimed = await store.runTransaction(async (tx) => {
    if (await tx.get('availabilityReminders', today)) return false
    tx.set('availabilityReminders', today, { month, startedAt: SERVER_TIMESTAMP })
    return true
  })
  if (!claimed) return { month, sent: 0, failed: 0, skipped: 'already sent today' }

  const [staff, monthly] = await Promise.all([
    store.list('staff'),
    store.list('monthAvailability', { whereField: 'month', whereValue: month }),
  ])
  const done = new Set(monthly.map((doc) => doc.data.staffId))
  const sent: string[] = []
  const failed: string[] = []
  for (const { id, data } of staff) {
    const email = typeof data.email === 'string' ? data.email.trim() : ''
    if (data.active === false || !email || done.has(id)) continue
    try {
      const message = reminderEmail(String(data.name ?? ''), month, due, DUE_DAY - Number(today.slice(8)), data.hasAccess === true)
      await mail.send({ to: email, ...message })
      sent.push(id)
    } catch (err) {
      // One bad address must not stop everyone else's
      failed.push(id)
      console.error(`Availability reminder failed for staff ${id}:`, err instanceof Error ? err.message : err)
    }
  }
  await store.runTransaction(async (tx) => {
    tx.set('availabilityReminders', today, { month, finishedAt: SERVER_TIMESTAMP, sent, failed })
  })
  return { month, sent: sent.length, failed: failed.length }
}
