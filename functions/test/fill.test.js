const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { createMemoryStore } = require('../lib/staffing/store')
const { createStaffingService } = require('../lib/staffing/service')
const { scheduleId } = require('../lib/scheduling/rules')

const date = '2027-01-01'
const month = '2027-01'
const key = scheduleId(month)
const cynthia = 'R7rON15D6fD0J8ljKXky'
const nurse = 'nurse1'
const always = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((day) => [String(day), ['s1', 's2', 's3']]))
const day = { s1: [cynthia], s2: [], s3: [] }

function store(extra = {}) {
  return createMemoryStore({
    staff: {
      [cynthia]: { name: 'Cynthia Osoro', job: 'dsp', active: true, maxHours: 40, email: 'cynthia@example.com' },
      [nurse]: { name: 'Nia Nurse', job: 'nurse', active: true, maxHours: 40, email: 'nia@example.com' },
      off: { name: 'Olivia Off', job: 'dsp', active: true, maxHours: 40, email: 'olivia@example.com' },
      idle: { name: 'Ian Idle', job: 'dsp', active: false, email: 'ian@example.com' },
      limited: { name: 'Liam Limit', job: 'dsp', active: true, maxHours: 8, email: 'liam@example.com' },
      ...(extra.staff ?? {}),
    },
    availability: {
      [nurse]: { weekly: always },
      off: { weekly: always },
      limited: { weekly: always },
      ...(extra.availability ?? {}),
    },
    monthAvailability: extra.monthAvailability ?? {},
    schedules: {
      [key]: { homeId: 'home1', month, assignments: { [date]: structuredClone(day) }, ...(extra.schedule ?? {}) },
    },
    published: {
      [key]: {
        homeId: 'home1', month, assignments: { [date]: structuredClone(day) },
        people: { [cynthia]: { name: 'Cynthia Osoro', job: 'dsp' } },
      },
    },
  })
}

function service(data) {
  return createStaffingService(store(data), { now: () => new Date('2027-01-01T15:00:00.000Z') })
}

describe('filling shifts', () => {
  it('assigns onto the draft and the posted schedule, including a manager call-out shape with no request', async () => {
    const data = store()
    const result = await createStaffingService(data).assignToShift({ date, shift: 's1', staffId: nurse })
    assert.equal(result.ok, true, result.ok ? '' : result.message)
    assert.equal(result.data.hoursAdded, 12)
    assert.deepEqual(data.dump().schedules[key].assignments[date].s1, [cynthia, nurse])
    assert.deepEqual(data.dump().published[key].assignments[date].s1, [cynthia, nurse])
    assert.equal(data.dump().published[key].callOuts, undefined)
    assert.equal(data.dump().published[key].people[nurse].name, 'Nia Nurse')
    assert.equal(Object.values(data.dump().auditLog)[0].actor, 'mcp')
    assert.equal(Object.values(data.dump().auditLog)[0].action, 'assign_to_shift')
  })

  it('refuses someone already on the shift even with override', async () => {
    const result = await service().assignToShift({ date, shift: 's1', staffId: cynthia, override: true })
    assert.equal(result.ok, false)
    assert.match(result.message, /already on that shift/)
  })

  it('refuses an inactive person', async () => {
    const result = await service().assignToShift({ date, shift: 's2', staffId: 'idle', override: true })
    assert.equal(result.ok, false)
    assert.match(result.message, /not active/)
  })

  it('refuses a date off unless override is set', async () => {
    const saved = store({ monthAvailability: { [`${month}_off`]: { month, staffId: 'off', offDates: [date] } } })
    const blocked = await createStaffingService(saved).assignToShift({ date, shift: 's2', staffId: 'off' })
    assert.equal(blocked.ok, false)
    assert.match(blocked.message, /date off/)
    assert.equal(saved.dump().auditLog, undefined)
    const allowed = await createStaffingService(saved).assignToShift({ date, shift: 's2', staffId: 'off', override: true })
    assert.equal(allowed.ok, true, allowed.ok ? '' : allowed.message)
    assert.ok(allowed.data.overridden.some((item) => /date off/.test(item)))
  })

  it('follows the dates someone picked instead of their usual week', async () => {
    const picks = (dates) => store({
      availability: { off: { weekly: always, varies: true } },
      monthAvailability: dates ? { [`${month}_off`]: { month, staffId: 'off', offDates: [], dates } } : {},
    })
    const warned = async (data) => {
      const result = await createStaffingService(data).assignToShift({ date, shift: 's2', staffId: 'off' })
      assert.equal(result.ok, true, result.ok ? '' : result.message)
      return result.data.warnings.some((item) => /usual availability/.test(item))
    }
    assert.equal(await warned(picks({ [date]: ['s2'] })), false)
    assert.equal(await warned(picks({ [date]: ['s1'] })), true)
    assert.equal(await warned(picks(null)), true)
    // 12am-9am on the 2nd is the night of the 1st, from hour 24 to 33
    const early = await createStaffingService(picks({ [`${month}-02`]: ['s6'] })).assignToShift({ date, shift: 's3', staffId: 'off', from: 24, to: 33 })
    assert.equal(early.ok, true, early.ok ? '' : early.message)
    assert.ok(!early.data.warnings.some((item) => /usual availability/.test(item)))

    const read = async (data) => (await createStaffingService(data).getAvailability({ month })).data.people.find((p) => p.staffId === 'off')
    const { picksDates, weekly, dates, confirmedForMonth } = await read(picks({ [date]: ['s2'] }))
    assert.deepEqual({ picksDates, weekly, dates, confirmedForMonth }, { picksDates: true, weekly: {}, dates: { [date]: ['s2'] }, confirmedForMonth: true })
    assert.equal((await read(store())).picksDates, false)
  })

  it('refuses a recorded call-out unless override is set', async () => {
    const saved = store({ schedule: { callOuts: { [`${date}_s1_${cynthia}`]: { date, shift: 's1', staffId: cynthia, times: null } } } })
    const blocked = await createStaffingService(saved).assignToShift({ date, shift: 's2', staffId: cynthia })
    assert.equal(blocked.ok, false)
    assert.match(blocked.message, /call-out/)
    const allowed = await createStaffingService(saved).assignToShift({ date, shift: 's2', staffId: cynthia, override: true })
    assert.equal(allowed.ok, true, allowed.ok ? '' : allowed.message)
  })

  it('refuses a week over the personal limit and warns about overtime when the limit is higher', async () => {
    const blocked = await service().assignToShift({ date, shift: 's1', staffId: 'limited' })
    assert.equal(blocked.ok, false)
    assert.match(blocked.message, /hour limit/)
    // 36 hours already, plus a 12 hour shift, is overtime and still under 60.
    const seeded = createMemoryStore({
      staff: { long: { name: 'Lonnie Long', job: 'dsp', active: true, maxHours: 60 } },
      availability: { long: { weekly: always } },
      schedules: { [key]: { homeId: 'home1', month, assignments: {
        '2026-12-27': { s1: ['long'], s2: [], s3: [] },
        '2026-12-28': { s1: ['long'], s2: [], s3: [] },
        '2026-12-29': { s1: ['long'], s2: [], s3: [] },
        [date]: day,
      } } },
      published: { [key]: { homeId: 'home1', month, assignments: { [date]: day }, people: {} } },
    })
    const result = await createStaffingService(seeded).assignToShift({ date, shift: 's1', staffId: 'long' })
    assert.equal(result.ok, true, result.ok ? '' : result.message)
    assert.ok(result.data.warnings.some((item) => item.startsWith('overtime:')))
  })

  it('dry run writes nothing', async () => {
    const saved = store()
    const result = await createStaffingService(saved).assignToShift({ date, shift: 's1', staffId: nurse, dryRun: true })
    assert.equal(result.ok, true)
    assert.equal(result.data.dryRun, true)
    assert.deepEqual(saved.dump().schedules[key].assignments[date].s1, [cynthia])
    assert.equal(saved.dump().auditLog, undefined)
  })

  it('removes someone without recording a call-out', async () => {
    const saved = store()
    const result = await createStaffingService(saved).removeFromShift({ date, shift: 's1', staffId: cynthia, reason: 'Covered by someone else' })
    assert.equal(result.ok, true, result.ok ? '' : result.message)
    assert.deepEqual(saved.dump().schedules[key].assignments[date].s1, [])
    assert.deepEqual(saved.dump().published[key].assignments[date].s1, [])
    assert.equal(saved.dump().schedules[key].callOuts, undefined)
    assert.equal(Object.values(saved.dump().auditLog)[0].reason, 'Covered by someone else')
    assert.equal(Object.values(saved.dump().auditLog)[0].action, 'remove_from_shift')
  })

  it('swaps two people in one transaction', async () => {
    const saved = store()
    await createStaffingService(saved).assignToShift({ date, shift: 's3', staffId: nurse })
    const result = await createStaffingService(saved).swapShifts({
      dateA: date, shiftA: 's1', staffA: cynthia, dateB: date, shiftB: 's3', staffB: nurse,
    })
    assert.equal(result.ok, true, result.ok ? '' : result.message)
    assert.deepEqual(saved.dump().published[key].assignments[date].s1, [nurse])
    assert.deepEqual(saved.dump().published[key].assignments[date].s3, [cynthia])
    assert.equal(Object.values(saved.dump().auditLog).some((entry) => entry.action === 'swap_shifts'), true)
  })
})
