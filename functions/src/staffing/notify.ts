import * as nodemailer from 'nodemailer'
import { SHIFTS, formatDate, formatTimes, usualTimes } from '../scheduling/rules.js'
import { ActionError } from './errors'
import { optionalBoolean, parseDate, parseShift, parseStaffId } from './ids'
import { suggestCoverage } from './queries'
import { SERVER_TIMESTAMP, type Store } from './store'
import type { Clock } from './clock'

// The website already sends mail with Nodemailer and Gmail (SMTP_USER / SMTP_PASS).
// There is no SMS provider in this project. Notifications are email only, and they
// stay off until those two variables are set. Nothing here reads or writes a secret.

const MAX_RECIPIENTS = 10
const MAX_PER_WINDOW = 20
const WINDOW_MS = 10 * 60 * 1000
const sentAt: number[] = []

export function resetNotifyRateLimit() {
  sentAt.length = 0
}

export interface OutboundMail {
  to: string
  subject: string
  text: string
}

export interface MailProvider {
  name: string
  configured: boolean
  send(message: OutboundMail): Promise<void>
}

/** Where test email goes on the local emulator, which must never reach a real inbox. */
export const EMULATOR_OUTBOX = 'emulatorOutbox'

export function createMailProvider(env: NodeJS.ProcessEnv = process.env): MailProvider {
  if (env.FUNCTIONS_EMULATOR === 'true') {
    return {
      name: 'emulator outbox',
      configured: true,
      async send(message) {
        // Loaded only here, so unit tests don't need Firestore
        const { getFirestore, FieldValue } = await import('firebase-admin/firestore')
        await getFirestore().collection(EMULATOR_OUTBOX).add({ ...message, at: FieldValue.serverTimestamp() })
      },
    }
  }
  const user = (env.SMTP_USER || '').trim()
  const pass = (env.SMTP_PASS || '').replace(/\s/g, '')
  if (!user || !pass) {
    return {
      name: 'smtp',
      configured: false,
      async send() {
        throw new ActionError('Email is not configured. Set SMTP_USER and SMTP_PASS on the function. Nothing was sent.')
      },
    }
  }
  const transport = nodemailer.createTransport({ service: 'gmail', auth: { user, pass } })
  return {
    name: 'smtp',
    configured: true,
    async send(message) {
      await transport.sendMail({
        from: `"Humane Care Residential Homes" <${user}>`,
        to: message.to,
        subject: message.subject,
        text: message.text,
      })
    },
  }
}

function reserveSends(count: number) {
  const now = Date.now()
  while (sentAt.length && now - sentAt[0] > WINDOW_MS) sentAt.shift()
  if (sentAt.length + count > MAX_PER_WINDOW) {
    throw new ActionError(`Email limit reached (${MAX_PER_WINDOW} in 10 minutes). Nothing was sent.`)
  }
  for (let i = 0; i < count; i++) sentAt.push(now)
}

function wantsSend(input: Record<string, unknown>): boolean {
  return optionalBoolean(input.confirm, 'confirm') === true
}

function staffIdList(value: unknown): string[] | null {
  if (value === undefined) return null
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string')) throw new ActionError('staffIds must be a list of staff ids.')
  return [...new Set(value.map((id) => parseStaffId(id)))]
}

function messageText(value: unknown, fallback: string): string {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 2000) {
    throw new ActionError('message must be 1 to 2000 characters.')
  }
  return value.trim()
}

async function resolveRecipients(store: Store, ids: string[]) {
  if (ids.length > MAX_RECIPIENTS) throw new ActionError(`Choose at most ${MAX_RECIPIENTS} people per email.`)
  const recipients: Array<{ staffId: string, name: string, email: string }> = []
  const skipped: Array<{ staffId: string, name: string, reason: string }> = []
  for (const id of ids) {
    const doc = await store.get('staff', id)
    const name = typeof doc?.name === 'string' && doc.name.trim() ? doc.name : 'Unknown'
    if (!doc) {
      skipped.push({ staffId: id, name, reason: 'no staff record' })
      continue
    }
    const email = typeof doc.email === 'string' ? doc.email.trim() : ''
    if (!email) skipped.push({ staffId: id, name, reason: 'no email address' })
    else recipients.push({ staffId: id, name, email })
  }
  return { recipients, skipped }
}

async function deliver(
  store: Store,
  mail: MailProvider,
  action: string,
  subject: string,
  text: string,
  recipients: Array<{ staffId: string, name: string, email: string }>,
  skipped: Array<{ staffId: string, name: string, reason: string }>,
  confirm: boolean,
) {
  const preview = {
    preview: !confirm,
    sent: false,
    provider: mail.name,
    configured: mail.configured,
    subject,
    text,
    recipients,
    skipped,
  }
  if (!confirm) return preview
  if (!mail.configured) throw new ActionError('Email is not configured. Set SMTP_USER and SMTP_PASS on the function. Nothing was sent.')
  if (!recipients.length) throw new ActionError('Nobody in that list has an email address. Nothing was sent.')
  reserveSends(recipients.length)
  const sent: typeof recipients = []
  try {
    for (const person of recipients) {
      await mail.send({ to: person.email, subject, text })
      sent.push(person)
    }
  } catch (err) {
    if (sent.length) {
      await recordSend(store, action, subject, text, sent)
    }
    const reason = err instanceof Error ? err.message : 'Email failed.'
    throw new ActionError(sent.length
      ? `Sent to ${sent.map((person) => person.name).join(', ')}, then stopped: ${reason}`
      : `Nothing was sent. ${reason}`)
  }
  await recordSend(store, action, subject, text, sent)
  return { ...preview, preview: false, sent: true, audited: true }
}

async function recordSend(
  store: Store,
  action: string,
  subject: string,
  text: string,
  recipients: Array<{ staffId: string, name: string, email: string }>,
) {
  await store.runTransaction(async (tx) => {
    tx.add('auditLog', {
      actor: 'mcp',
      action,
      at: SERVER_TIMESTAMP,
      summary: `Emailed ${recipients.map((person) => person.name).join(', ')}`,
      subject,
      text,
      recipients: recipients.map((person) => ({ staffId: person.staffId, email: person.email })),
    })
  })
}

export async function notifyOpenShift(store: Store, input: Record<string, unknown>, clock: Clock, mail: MailProvider) {
  const date = parseDate(input.date)
  const shift = parseShift(input.shift)
  const chosen = staffIdList(input.staffIds)
  const suggestion = await suggestCoverage(store, { date, shift }, clock) as {
    best?: Array<{ staffId: string, from: number, to: number, hoursAdded: number }>
    shiftName?: string
    shiftTime?: string
  }
  const ids = chosen ?? (suggestion.best ?? []).map((person) => person.staffId)
  if (!ids.length) throw new ActionError('Nobody is eligible without a warning. Pass staffIds to choose who should get the email.')
  const span = suggestion.best?.[0] ?? usualTimes(shift) as { from: number, to: number }
  const settings = await store.get('settings', 'scheduling')
  const phone = typeof settings?.callOutPhone === 'string' ? settings.callOutPhone : ''
  const fallback = [
    'Humane Care Residential Homes has an open shift.',
    '',
    `${formatDate(date)}, ${(SHIFTS as Record<string, { name: string, time: string }>)[shift].name} (${(SHIFTS as Record<string, { name: string, time: string }>)[shift].time}), ${formatTimes(span)}.`,
    phone ? `Call ${phone} if you can take it.` : 'Reply to this email if you can take it.',
  ].join('\n')
  const text = messageText(input.message, fallback)
  const { recipients, skipped } = await resolveRecipients(store, ids)
  return deliver(store, mail, 'notify_open_shift', 'Open shift at Humane Care', text, recipients, skipped, wantsSend(input))
}

export async function notifyStaff(store: Store, input: Record<string, unknown>, mail: MailProvider) {
  const ids = staffIdList(input.staffIds)
  if (!ids?.length) throw new ActionError('staffIds must list at least one person.')
  const text = messageText(input.message, '')
  if (!input.message) throw new ActionError('message is required.')
  const { recipients, skipped } = await resolveRecipients(store, ids)
  return deliver(store, mail, 'notify_staff', 'Message from Humane Care', text, recipients, skipped, wantsSend(input))
}
