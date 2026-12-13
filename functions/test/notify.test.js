const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { createMemoryStore } = require('../lib/staffing/store')
const { createStaffingService } = require('../lib/staffing/service')
const { resetNotifyRateLimit } = require('../lib/staffing/notify')
const { scheduleId } = require('../lib/scheduling/rules')

const date = '2027-01-01'
const key = scheduleId('2027-01')
const nurse = 'nurse1'

function world() {
  const sent = []
  const mail = {
    name: 'smtp',
    configured: true,
    async send(message) { sent.push(message) },
  }
  const store = createMemoryStore({
    staff: {
      [nurse]: { name: 'Nia Nurse', job: 'nurse', active: true, email: 'nia@example.com' },
      quiet: { name: 'Quinn Quiet', job: 'dsp', active: true, email: '' },
    },
    schedules: { [key]: { homeId: 'home1', month: '2027-01', assignments: { [date]: { s1: [], s2: [], s3: [] } } } },
    published: { [key]: { homeId: 'home1', month: '2027-01', assignments: { [date]: { s1: [], s2: [], s3: [] } }, people: {} } },
  })
  return { sent, service: createStaffingService(store, { now: () => new Date('2027-01-01T15:00:00.000Z') }, mail), store }
}

describe('staff email', () => {
  beforeEach(() => resetNotifyRateLimit())

  it('previews an open shift and does not send', async () => {
    const { sent, service } = world()
    const result = await service.notifyOpenShift({ date, shift: 's1', staffIds: [nurse] })
    assert.equal(result.ok, true, result.ok ? '' : result.message)
    assert.equal(result.data.preview, true)
    assert.equal(result.data.sent, false)
    assert.equal(result.data.recipients[0].email, 'nia@example.com')
    assert.match(result.data.text, /open shift/i)
    assert.equal(sent.length, 0)
  })

  it('sends only when confirm is true and logs the text', async () => {
    const { sent, service, store } = world()
    const result = await service.notifyStaff({ staffIds: [nurse, 'quiet'], message: 'You are confirmed for Friday.', confirm: true })
    assert.equal(result.ok, true, result.ok ? '' : result.message)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].to, 'nia@example.com')
    assert.equal(sent[0].text, 'You are confirmed for Friday.')
    assert.equal(result.data.skipped[0].reason, 'no email address')
    const audit = Object.values(store.dump().auditLog)[0]
    assert.equal(audit.actor, 'mcp')
    assert.equal(audit.action, 'notify_staff')
    assert.equal(audit.text, 'You are confirmed for Friday.')
    assert.equal(audit.recipients[0].email, 'nia@example.com')
  })

  it('does not send when email is not configured', async () => {
    const store = createMemoryStore({ staff: { [nurse]: { name: 'Nia Nurse', job: 'nurse', active: true, email: 'nia@example.com' } } })
    const service = createStaffingService(store, undefined, { name: 'smtp', configured: false, async send() { throw new Error('should not send') } })
    const result = await service.notifyStaff({ staffIds: [nurse], message: 'Hello', confirm: true })
    assert.equal(result.ok, false)
    assert.match(result.message, /SMTP_USER/)
  })

  it('stops after the email limit', async () => {
    const { service } = world()
    for (let i = 0; i < 20; i++) {
      const result = await service.notifyStaff({ staffIds: [nurse], message: `Note ${i}`, confirm: true })
      assert.equal(result.ok, true, result.ok ? '' : result.message)
    }
    const blocked = await service.notifyStaff({ staffIds: [nurse], message: 'One more', confirm: true })
    assert.equal(blocked.ok, false)
    assert.match(blocked.message, /Email limit/)
  })
})

describe('suggest_coverage can feed assign_to_shift', () => {
  it('returns staffId, shift, and the hours that would be added', async () => {
    const saved = storeForSuggest()
    const result = await createStaffingService(saved).suggestCoverage({ date, shift: 's2' })
    assert.equal(result.ok, true, result.ok ? '' : result.message)
    const person = result.data.best.find((item) => item.staffId === nurse)
    assert.ok(person)
    assert.equal(person.shift, 's2')
    assert.equal(person.eligible, true)
    assert.equal(person.hoursAdded, person.to - person.from)
    const assigned = await createStaffingService(saved).assignToShift({
      date, shift: person.shift, staffId: person.staffId, from: person.from, to: person.to,
    })
    assert.equal(assigned.ok, true, assigned.ok ? '' : assigned.message)
    assert.equal(assigned.data.hoursAdded, person.hoursAdded)
  })
})

function storeForSuggest() {
  const always = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((day) => [String(day), ['s1', 's2', 's3']]))
  return createMemoryStore({
    staff: {
      [nurse]: { name: 'Nia Nurse', job: 'nurse', active: true, maxHours: 40 },
      cover: { name: 'Cara Cover', job: 'dsp', active: true, maxHours: 40 },
    },
    availability: { [nurse]: { weekly: always }, cover: { weekly: always } },
    schedules: { [key]: { homeId: 'home1', month: '2027-01', assignments: { [date]: { s1: ['cover'], s2: [], s3: ['cover', 'cover', 'cover'] } } } },
    published: { [key]: { homeId: 'home1', month: '2027-01', assignments: { [date]: { s1: ['cover'], s2: [], s3: ['cover', 'cover', 'cover'] } }, people: {} } },
  })
}
