const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { createMemoryStore } = require('../lib/staffing/store')
const { createMailProvider } = require('../lib/staffing/notify')
const { sendScheduleEmails, sendDecisionEmail, inviteEmail, shiftLines } = require('../lib/staffing/staffEmail')
const { scheduleId } = require('../lib/scheduling/rules')

const month = '2027-01'
const key = scheduleId(month)
// Nia: a Day shift, an Evening (5pm-12am), and Early Morning on the 3rd stored on the 2nd's Overnight
const assignments = {
  '2027-01-01': { s1: ['nia'], s2: [], s3: [] },
  '2027-01-02': { s1: [], s2: ['nia', 'sam'], s3: ['nia'], times: { s2: { nia: { from: 17, to: 24 } }, s3: { nia: { from: 24, to: 33 } } } },
}

function world(extra = {}) {
  const sent = []
  const mail = { name: 'test', configured: true, async send(m) { if (m.to === 'broken@example.com') throw new Error('refused'); sent.push(m) } }
  const store = createMemoryStore({
    staff: {
      nia: { name: 'Nia Nurse', active: true, email: 'nia@example.com', hasAccess: true },
      sam: { name: 'Sam Smith', active: true, email: 'sam@example.com' },
      gone: { name: 'Gone Person', active: false, email: 'gone@example.com' },
      none: { name: 'No Email', active: true, email: '' },
    },
    published: { [key]: { month, assignments, publishedAt: '2026-12-20T10:00:00Z' } },
    schedules: { [key]: { month, assignments } },
    settings: { scheduling: { callOutPhone: '555-0100' } },
    ...extra,
  })
  return { sent, mail, store }
}

describe('staff emails', () => {
  it('lists each shift by the day it starts, with its hours', () => {
    assert.deepEqual(shiftLines(assignments, month, 'nia'), [
      'Fri, Jan 1: Day, 9am–9pm',
      'Sat, Jan 2: Evening, 5pm–12am',
      'Sun, Jan 3: Early Morning, 12am–9am',
    ])
  })

  it('emails active staff with an address their own shifts, once per posting', async () => {
    const { sent, mail, store } = world()
    const result = await sendScheduleEmails(store, mail, month)
    assert.deepEqual(result, { sent: 2, failed: 0, skipped: 1 })
    assert.deepEqual(sent.map((m) => m.to).sort(), ['nia@example.com', 'sam@example.com'])
    const nia = sent.find((m) => m.to === 'nia@example.com')
    assert.equal(nia.subject, 'The January 2027 schedule is posted')
    assert.match(nia.text, /Your shifts \(3\):/)
    assert.match(nia.text, /humanecareresidentialhomes\.com\/staff/)
    assert.match(sent.find((m) => m.to === 'sam@example.com').text, /Ask your manager to send you an invite/)
    assert.equal((await sendScheduleEmails(store, mail, month)).already, true)
    assert.equal(sent.length, 2)
  })

  it('emails only the people whose shifts changed', async () => {
    const { sent, mail, store } = world()
    const result = await sendScheduleEmails(store, mail, month, ['sam'])
    assert.equal(result.sent, 1)
    assert.equal(sent[0].subject, 'Your January 2027 schedule changed')
  })

  it('keeps going when one address fails', async () => {
    const { sent, mail, store } = world()
    await store.runTransaction(async (tx) => tx.set('staff', 'sam', { name: 'Sam', active: true, email: 'broken@example.com' }))
    const result = await sendScheduleEmails(store, mail, month)
    assert.equal(result.sent, 1)
    assert.equal(result.failed, 1)
    assert.equal(sent[0].to, 'nia@example.com')
  })

  it('refuses a month that is not posted', async () => {
    const { mail, store } = world()
    await assert.rejects(sendScheduleEmails(store, mail, '2027-02'), /not posted/)
  })

  it('tells someone their shift request was approved, once', async () => {
    const id = '2027-01-02_s2_nia'
    const { sent, mail, store } = world({ shiftRequests: { [id]: { month, date: '2027-01-02', shift: 's2', staffId: 'nia', status: 'approved' } } })
    assert.deepEqual(await sendDecisionEmail(store, mail, 'shiftRequest', id), { sent: 1 })
    assert.equal(sent[0].subject, 'Your shift request was approved')
    assert.match(sent[0].text, /Sat, Jan 2, Evening, 5pm–12am/)
    assert.equal((await sendDecisionEmail(store, mail, 'shiftRequest', id)).already, true)
    assert.equal(sent.length, 1)
  })

  it('gives the call-out number when a call-out is kept, and refuses pending requests', async () => {
    const id = '2027-01-01_s1_nia'
    const { sent, mail, store } = world({ callOutRequests: {
      [id]: { month, date: '2027-01-01', shift: 's1', staffId: 'nia', status: 'kept' },
      '2027-01-02_s2_sam': { month, date: '2027-01-02', shift: 's2', staffId: 'sam', status: 'pending' },
    } })
    await sendDecisionEmail(store, mail, 'callOut', id)
    assert.match(sent[0].text, /call 555-0100/)
    assert.match(sent[0].text, /Fri, Jan 1, Day, 9am–9pm/)
    await assert.rejects(sendDecisionEmail(store, mail, 'callOut', '2027-01-02_s2_sam'), /not been answered/)
  })

  it('uses the hours saved at call-out for someone already off the schedule', async () => {
    const id = '2027-01-02_s3_sam'
    const { sent, mail, store } = world({
      callOutRequests: { [id]: { month, date: '2027-01-02', shift: 's3', staffId: 'sam', status: 'confirmed' } },
      schedules: { [key]: { month, assignments, callOuts: { [id]: { times: { from: 24, to: 33 } } } } },
    })
    await sendDecisionEmail(store, mail, 'callOut', id)
    assert.match(sent[0].text, /off Sun, Jan 3, Early Morning, 12am–9am/)
  })

  it('writes an invite with the link and no password', () => {
    const { subject, text } = inviteEmail('Nia Nurse', 'https://humanecareresidentialhomes.com/reset-password?oobCode=abc', 'invite')
    assert.equal(subject, 'Set up your Humane Care staff login')
    assert.match(text, /^Hi Nia,/)
    assert.match(text, /reset-password\?oobCode=abc/)
  })

  it('never sends real email from the local emulator', () => {
    const mail = createMailProvider({ FUNCTIONS_EMULATOR: 'true', SMTP_USER: 'x', SMTP_PASS: 'y' })
    assert.equal(mail.name, 'emulator outbox')
  })
})
