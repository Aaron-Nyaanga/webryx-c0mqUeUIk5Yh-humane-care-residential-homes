const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { createMemoryStore } = require('../lib/staffing/store')
const { createStaffingService } = require('../lib/staffing/service')
const { monthInNewYork } = require('../lib/staffing/clock')
const { scheduleId } = require('../lib/scheduling/rules')

const MONTH = '2027-02'
const FRI = '2027-02-05'
const KEY = scheduleId(MONTH)
const clock = { now: () => new Date('2027-02-05T16:00:00.000Z') }
const always = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((day) => [String(day), ['s1', 's2', 's3']]))

const staff = {
  g: { name: 'Gina', job: 'dsp', email: 'gina@example.com', phone: '804-555-0100', employment: 'part', active: true, uid: 'should-not-leak', hasAccess: true },
  n: { name: 'Nia', job: 'nurse', employment: 'full', active: true },
  b: { name: 'Bea', job: 'dsp', active: true, phone: '804-555-0102' },
  d: { name: 'Dee', job: 'dsp', active: true },
  e: { name: 'Eve', job: 'dsp', active: true },
  f: { name: 'Fay', job: 'dsp', active: true },
  p: { name: 'Pat', job: 'dsp', active: true },
  x: { name: 'Xia', job: 'dsp', active: false },
  n2: { name: 'Ned', job: 'nurse', active: true },
  c: { name: 'Cam', job: 'dsp', active: true },
  a: { name: 'Ada', job: 'dsp', active: true },
}

const openFriday = { [FRI]: { s1: ['n', 'b'], s2: [], s3: ['d', 'e', 'f'] } }
const partialNight = {
  [FRI]: { s1: ['n2', 'c'], s2: ['d'], s3: ['n', 'a', 'b'], times: { s3: { b: { from: 24, to: 33 } } } },
}

function seed(assignments, extra = {}) {
  return createMemoryStore({
    staff,
    availability: { g: { weekly: always }, p: { weekly: always }, b: { weekly: always } },
    schedules: { [KEY]: { homeId: 'home1', month: MONTH, assignments, callOuts: extra.callOuts ?? {} } },
    published: { [KEY]: { homeId: 'home1', month: MONTH, assignments, people: { n: { name: 'Nia', job: 'nurse' } } } },
    shiftRequests: extra.shiftRequests ?? {},
    callOutRequests: extra.callOutRequests ?? {},
  })
}

function service(store) {
  return createStaffingService(store, clock)
}

function audits(store) {
  return Object.values(store.dump().auditLog ?? {})
}

describe('shift requests', () => {
  it('approves a pending request onto the draft and the posted schedule', async () => {
    const store = seed(openFriday, {
      shiftRequests: {
        [`${FRI}_s2_g`]: { month: MONTH, date: FRI, shift: 's2', staffId: 'g', status: 'pending', createdAt: 'OLD' },
      },
    })
    const result = await service(store).approveShiftRequest({ requestId: `${FRI}_s2_g` })
    assert.equal(result.ok, true)
    assert.equal(result.data.message, 'Request approved and the posted schedule is updated.')
    assert.equal(result.data.partial, false)
    assert.deepEqual(result.data.hoursLabel, '5pm–9pm')
    const saved = store.dump()
    assert.deepEqual(saved.schedules[KEY].assignments[FRI].s2, ['g'])
    assert.deepEqual(saved.published[KEY].assignments[FRI].s2, ['g'])
    assert.deepEqual(saved.schedules[KEY].assignments[FRI].s1, ['n', 'b'])
    assert.equal(saved.published[KEY].callOuts, undefined)
    assert.deepEqual(saved.published[KEY].people.g, { name: 'Gina', job: 'dsp' })
    assert.equal(saved.published[KEY].publishedAt, 'SERVER_TIMESTAMP')
    assert.equal(saved.shiftRequests[`${FRI}_s2_g`].status, 'approved')
    assert.equal(saved.shiftRequests[`${FRI}_s2_g`].decidedAt, 'SERVER_TIMESTAMP')
    assert.equal(saved.shiftRequests[`${FRI}_s2_g`].createdAt, 'OLD')
    assert.equal(audits(store).length, 1)
    assert.equal(audits(store)[0].actor, 'mcp')
    assert.equal(audits(store)[0].action, 'approve_shift_request')
    assert.equal(audits(store)[0].at, 'SERVER_TIMESTAMP')
  })

  it('does not approve a partial spot until confirmPartial is true', async () => {
    const store = seed(partialNight, {
      shiftRequests: {
        [`${FRI}_s3_p`]: { month: MONTH, date: FRI, shift: 's3', staffId: 'p', status: 'pending' },
      },
    })
    const blocked = await service(store).approveShiftRequest({ date: FRI, shift: 's3', staffId: 'p' })
    assert.equal(blocked.ok, false)
    assert.match(blocked.message, /confirmPartial true/)
    assert.deepEqual(store.dump().schedules[KEY].assignments[FRI].s3, ['n', 'a', 'b'])
    assert.equal(audits(store).length, 0)

    const approved = await service(store).approveShiftRequest({ requestId: `${FRI}_s3_p`, confirmPartial: true })
    assert.equal(approved.ok, true)
    assert.equal(approved.data.partial, true)
    assert.deepEqual(store.dump().published[KEY].assignments[FRI].s3, ['n', 'a', 'b', 'p'])
    assert.deepEqual(store.dump().published[KEY].assignments[FRI].times.s3.p, { from: 21, to: 24 })
    assert.deepEqual(store.dump().schedules[KEY].assignments[FRI].times.s3.b, { from: 24, to: 33 })
    assert.equal(store.dump().shiftRequests[`${FRI}_s3_p`].status, 'approved')
  })

  it('leaves the schedule alone when the draft and posted hours disagree', async () => {
    const draft = { [FRI]: { s1: ['n', 'b'], s2: ['d'], s3: ['d', 'e', 'f'] } }
    const posted = openFriday
    const store = createMemoryStore({
      staff,
      schedules: { [KEY]: { homeId: 'home1', month: MONTH, assignments: draft, callOuts: {} } },
      published: { [KEY]: { homeId: 'home1', month: MONTH, assignments: posted, people: {} } },
      shiftRequests: {
        [`${FRI}_s2_g`]: { month: MONTH, date: FRI, shift: 's2', staffId: 'g', status: 'pending' },
      },
    })
    const result = await service(store).approveShiftRequest({ requestId: `${FRI}_s2_g` })
    assert.equal(result.ok, false)
    assert.match(result.message, /filled or its hours changed/)
    assert.deepEqual(store.dump().published[KEY].assignments[FRI].s2, [])
    assert.equal(store.dump().shiftRequests[`${FRI}_s2_g`].status, 'pending')
    assert.equal(audits(store).length, 0)
  })

  it('does not add someone who is already on that shift', async () => {
    const store = seed(partialNight, {
      shiftRequests: {
        [`${FRI}_s3_b`]: { month: MONTH, date: FRI, shift: 's3', staffId: 'b', status: 'pending' },
      },
    })
    const result = await service(store).approveShiftRequest({ requestId: `${FRI}_s3_b`, confirmPartial: true })
    assert.equal(result.ok, false)
    assert.match(result.message, /already on that shift/)
    assert.deepEqual(store.dump().published[KEY].assignments[FRI].s3, ['n', 'a', 'b'])
    assert.equal(audits(store).length, 0)
  })

  it('declines a pending request without changing the schedule', async () => {
    const store = seed(openFriday, {
      shiftRequests: {
        [`${FRI}_s2_g`]: { month: MONTH, date: FRI, shift: 's2', staffId: 'g', status: 'pending' },
      },
    })
    const result = await service(store).declineShiftRequest({ requestId: `${FRI}_s2_g` })
    assert.equal(result.ok, true)
    assert.equal(result.data.message, 'Request declined.')
    assert.equal(store.dump().shiftRequests[`${FRI}_s2_g`].status, 'declined')
    assert.deepEqual(store.dump().published[KEY].assignments[FRI].s2, [])
    assert.equal(audits(store)[0].action, 'decline_shift_request')
    const again = await service(store).declineShiftRequest({ requestId: `${FRI}_s2_g` })
    assert.equal(again.ok, false)
    assert.match(again.message, /not waiting/)
  })

  it('rejects a request id that is not a real shift', async () => {
    const result = await service(seed(openFriday)).approveShiftRequest({ requestId: 'nope' })
    assert.equal(result.ok, false)
    assert.match(result.message, /requestId/)
  })
})

describe('call-outs', () => {
  it('records a manager call-out when no request document exists', async () => {
    const staffId = 'R7rON15D6fD0J8ljKXky'
    const date = '2027-01-01'
    const month = '2027-01'
    const key = scheduleId(month)
    const day = { s1: [staffId], s2: [], s3: [] }
    const store = createMemoryStore({
      staff: { [staffId]: { name: 'Cynthia Osoro', job: 'dsp', active: true } },
      schedules: { [key]: { homeId: 'home1', month, assignments: { [date]: day } } },
      published: {
        [key]: {
          homeId: 'home1', month, assignments: { [date]: day },
          people: { [staffId]: { name: 'Cynthia Osoro', job: 'dsp' } },
        },
      },
    })
    const result = await service(store).recordCallOut({ date, shift: 's1', staffId })
    assert.equal(result.ok, true, result.ok ? '' : result.message)
    const saved = store.dump()
    assert.deepEqual(saved.schedules[key].assignments[date].s1, [])
    assert.deepEqual(saved.published[key].assignments[date].s1, [])
    assert.equal(saved.published[key].callOuts, undefined)
    assert.equal(saved.schedules[key].callOuts[`${date}_s1_${staffId}`].times, null)
    assert.equal(saved.callOutRequests[`${date}_s1_${staffId}`].status, 'confirmed')
    assert.equal(saved.callOutRequests[`${date}_s1_${staffId}`].createdAt, 'SERVER_TIMESTAMP')
    assert.equal(audits(store)[0].actor, 'mcp')
  })

  it('removes the person from both copies and records the call-out on the draft only', async () => {
    const store = seed(partialNight, {
      callOutRequests: {
        [`${FRI}_s3_b`]: { month: MONTH, date: FRI, shift: 's3', staffId: 'b', status: 'pending', createdAt: 'OLD' },
      },
    })
    const result = await service(store).recordCallOut({ date: FRI, shift: 's3', staffId: 'b', confirmRequest: true })
    assert.equal(result.ok, true)
    assert.equal(result.data.message, 'Bea is off that shift. The open spot is on the posted schedule.')
    assert.equal(result.data.removedFromPosted, true)
    assert.equal(result.data.openSpot.hoursLabel, '9pm–9am')
    assert.equal(result.data.openSpot.partial, false)
    const saved = store.dump()
    assert.deepEqual(saved.published[KEY].assignments[FRI].s3, ['n', 'a'])
    assert.equal(saved.published[KEY].assignments[FRI].times.s3.b, undefined)
    assert.equal(saved.published[KEY].callOuts, undefined)
    assert.deepEqual(saved.schedules[KEY].callOuts[`${FRI}_s3_b`].times, { from: 24, to: 33 })
    assert.equal(saved.schedules[KEY].callOuts[`${FRI}_s3_b`].recordedAt, '2027-02-05T16:00:00.000Z')
    assert.equal(saved.callOutRequests[`${FRI}_s3_b`].status, 'confirmed')
    assert.equal(saved.callOutRequests[`${FRI}_s3_b`].createdAt, 'OLD')
    assert.equal(audits(store)[0].actor, 'mcp')
    assert.equal(audits(store)[0].action, 'record_call_out')
  })

  it('does not record a call-out after the employee cancelled the request', async () => {
    const store = seed(openFriday, {
      callOutRequests: {
        [`${FRI}_s1_b`]: { month: MONTH, date: FRI, shift: 's1', staffId: 'b', status: 'kept' },
      },
    })
    const before = store.dump().published[KEY].assignments[FRI].s1
    const result = await service(store).recordCallOut({ requestId: `${FRI}_s1_b`, confirmRequest: true })
    assert.equal(result.ok, false)
    assert.equal(result.message, 'They cancelled this call-out, or someone already answered it.')
    assert.deepEqual(store.dump().published[KEY].assignments[FRI].s1, before)
    assert.equal(audits(store).length, 0)
  })

  it('clears a pending request when the person is already off the shift', async () => {
    const store = seed(openFriday, {
      callOutRequests: {
        [`${FRI}_s2_g`]: { month: MONTH, date: FRI, shift: 's2', staffId: 'g', status: 'pending', createdAt: 'OLD' },
      },
    })
    const result = await service(store).recordCallOut({ requestId: `${FRI}_s2_g`, confirmRequest: true })
    assert.equal(result.ok, true)
    assert.equal(result.data.message, 'Cleared.')
    assert.equal(result.data.removedFromPosted, false)
    assert.equal(store.dump().callOutRequests[`${FRI}_s2_g`].status, 'confirmed')
    assert.equal(store.dump().schedules[KEY].callOuts[`${FRI}_s2_g`], undefined)
    assert.deepEqual(store.dump().published[KEY].assignments[FRI].s2, [])
  })

  it('keeps a pending caller on the shift', async () => {
    const store = seed(openFriday, {
      callOutRequests: {
        [`${FRI}_s1_b`]: { month: MONTH, date: FRI, shift: 's1', staffId: 'b', status: 'pending' },
      },
    })
    const result = await service(store).keepOnShift({ requestId: `${FRI}_s1_b` })
    assert.equal(result.ok, true)
    assert.match(result.data.message, /stays on that shift/)
    assert.equal(store.dump().callOutRequests[`${FRI}_s1_b`].status, 'kept')
    assert.deepEqual(store.dump().published[KEY].assignments[FRI].s1, ['n', 'b'])
    assert.equal(audits(store)[0].action, 'keep_on_shift')
  })

  it('undo puts the person and their hours back', async () => {
    const store = seed(partialNight)
    const recorded = await service(store).recordCallOut({ date: FRI, shift: 's3', staffId: 'b' })
    assert.equal(recorded.ok, true)
    const undone = await service(store).undoCallOut({ date: FRI, shift: 's3', staffId: 'b' })
    assert.equal(undone.ok, true)
    assert.match(undone.data.message, /back on that shift/)
    const saved = store.dump()
    assert.deepEqual(saved.published[KEY].assignments[FRI].s3, ['n', 'a', 'b'])
    assert.deepEqual(saved.schedules[KEY].assignments[FRI].times.s3.b, { from: 24, to: 33 })
    assert.deepEqual(saved.published[KEY].assignments[FRI].times.s3.b, { from: 24, to: 33 })
    assert.equal(saved.schedules[KEY].callOuts[`${FRI}_s3_b`], undefined)
    assert.equal(saved.callOutRequests?.[`${FRI}_s3_b`], undefined)
    assert.deepEqual(saved.published[KEY].people.b, { name: 'Bea', job: 'dsp' })
    assert.equal(audits(store).at(-1).action, 'undo_call_out')
  })
})

describe('reads', () => {
  it('uses the Virginia month and hides login ids', async () => {
    assert.equal(monthInNewYork(new Date('2027-02-01T04:30:00.000Z')), '2027-01')
    assert.equal(monthInNewYork(new Date('2027-02-01T05:30:00.000Z')), '2027-02')
    const listed = await service(seed(openFriday)).listStaff({})
    assert.equal(listed.ok, true)
    const gina = listed.data.staff.find((person) => person.id === 'g')
    assert.equal(gina.email, 'gina@example.com')
    assert.equal(gina.jobLabel, 'DSP')
    assert.equal(Object.hasOwn(gina, 'uid'), false)
    const active = await service(seed(openFriday)).listStaff({ activeOnly: true })
    assert.equal(active.data.staff.some((person) => person.id === 'x'), false)
  })

  it('shows the open spot, the pending request, and who could cover it', async () => {
    const store = seed(openFriday, {
      shiftRequests: {
        [`${FRI}_s2_g`]: { month: MONTH, date: FRI, shift: 's2', staffId: 'g', status: 'pending' },
      },
    })
    const schedule = await service(store).getSchedule({ month: MONTH, date: FRI })
    assert.equal(schedule.ok, true)
    assert.equal(schedule.data.days.length, 1)
    assert.equal(schedule.data.pendingShiftRequests, 1)
    assert.deepEqual(schedule.data.days[0].shifts.s1.posted.map((person) => person.staffId), ['n', 'b'])
    const spot = schedule.data.days[0].openSpots.find((item) => item.shift === 's2')
    assert.equal(spot.partial, false)
    assert.equal(spot.hoursLabel, '5pm–9pm')

    const requests = await service(store).listShiftRequests({ month: MONTH, status: 'pending' })
    assert.equal(requests.data.requests[0].staffName, 'Gina')
    assert.equal(requests.data.requests[0].hoursLabel, '5pm–9pm')

    const ideas = await service(store).suggestCoverage({ date: FRI, shift: 's2' })
    assert.equal(ideas.ok, true)
    assert.ok(ideas.data.best.some((person) => person.staffId === 'g'))
    assert.equal(ideas.data.best.find((person) => person.staffId === 'g').phone, '804-555-0100')
    assert.equal(ideas.data.gap.partial, false)
  })
})
