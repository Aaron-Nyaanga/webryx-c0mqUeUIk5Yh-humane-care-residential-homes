const { test } = require('node:test')
const assert = require('node:assert/strict')
const { sendAvailabilityReminders, REMINDER_SCHEDULE } = require('../lib/staffing/reminders')
const { createMemoryStore } = require('../lib/staffing/store')

const person = (name, extra) => ({ name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, active: true, hasAccess: true, ...extra })
const seed = (more = {}) => createMemoryStore({
  staff: {
    a: person('Ann One'),
    b: person('Bo Two', { hasAccess: false }),
    done: person('Dee Three'),
    left: person('Lou Four', { active: false }),
    none: person('Nan Five', { email: '' }),
  },
  monthAvailability: {
    '2027-01_done': { month: '2027-01', staffId: 'done' },
    '2026-12_a': { month: '2026-12', staffId: 'a' },
  },
  ...more,
})
const at = (iso) => ({ now: () => new Date(iso) })
const mailbox = (bad) => {
  const sent = []
  return { sent, name: 'test', configured: true, async send(m) { if (m.to === bad) throw new Error('bounced'); sent.push(m) } }
}

test('reminds active staff who have not sent next month yet, once a day', async () => {
  const store = seed()
  const mail = mailbox()
  const clock = at('2026-12-17T14:00:00Z')
  const result = await sendAvailabilityReminders(store, clock, mail)
  assert.deepEqual(result, { month: '2027-01', sent: 2, failed: 0 })
  assert.deepEqual(mail.sent.map((m) => m.to), ['ann@example.com', 'bo@example.com'])
  assert.equal(mail.sent[0].subject, 'Reminder: set your January availability')
  assert.match(mail.sent[0].text, /January 2027\. It is due by December 20\./)
  assert.match(mail.sent[0].text, /Sign in at https/)
  assert.match(mail.sent[1].text, /ask your manager to send you an invite/)
  assert.doesNotMatch(mail.sent[1].text, /Sign in at/)
  // Cloud Scheduler can deliver the same run twice
  await sendAvailabilityReminders(store, clock, mail)
  assert.equal(mail.sent.length, 2)
  await sendAvailabilityReminders(store, at('2026-12-19T14:00:00Z'), mail)
  assert.equal(mail.sent.length, 4)
  assert.equal(mail.sent[2].subject, 'Due tomorrow: set your January availability')
})

test('one bad address does not stop the rest', async () => {
  const mail = mailbox('ann@example.com')
  const result = await sendAvailabilityReminders(seed(), at('2026-12-01T14:00:00Z'), mail)
  assert.deepEqual(result, { month: '2027-01', sent: 1, failed: 1 })
})

test('sends nothing once that month is posted, and uses the Virginia date', async () => {
  const mail = mailbox()
  await sendAvailabilityReminders(seed({ published: { 'home1_2027-01': { month: '2027-01' } } }), at('2026-12-17T14:00:00Z'), mail)
  assert.equal(mail.sent.length, 0)
  // Still November 30 in Virginia
  assert.equal((await sendAvailabilityReminders(seed(), at('2026-12-01T02:00:00Z'), mail)).month, '2026-12')
  assert.equal(REMINDER_SCHEDULE, '0 9 1,17-19 * *')
})
