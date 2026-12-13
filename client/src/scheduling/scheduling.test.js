import { describe, it, expect } from 'vitest'
import { generateSchedule } from './generate'
import { needLabels, openNeeds, rosterOf } from './posted'
import { candidatesFor } from './suggest'
import { SHIFTS, SHIFT_IDS, addDays, assignedTo, datesIn, findProblems, isAvailable, openSpots, shiftsOf, weekHours, weekStart } from './rules'

const MONTH = '2027-02'
const always = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, SHIFT_IDS]))
const team = (nurses, dsps, extra = {}) => [
  ...Array.from({ length: nurses }, (_, i) => ({ id: `n${i}`, name: `Nurse ${i}`, job: 'nurse', employment: 'full', maxHours: 40, ...extra })),
  ...Array.from({ length: dsps }, (_, i) => ({ id: `d${i}`, name: `DSP ${i}`, job: 'dsp', employment: 'full', maxHours: 40, ...extra })),
]
const free = (staff) => Object.fromEntries(staff.map((p) => [p.id, always]))
const run = (staff, opts = {}) => {
  const input = { month: MONTH, staff, weekly: free(staff), offDates: {}, existing: {}, ...opts }
  const assignments = generateSchedule(input)
  return { assignments, input, problems: findProblems({ ...input, assignments: { ...input.existing, ...assignments } }) }
}
const types = (problems) => new Set(problems.map((p) => p.type))

describe('generateSchedule', () => {
  it('fully staffs the month when there are enough people', () => {
    const { problems } = run(team(9, 7))
    expect(types(problems)).toEqual(new Set())
  })

  it('never breaks hard rules, whatever the staffing', () => {
    for (const [n, d] of [[2, 10], [0, 12], [5, 7], [12, 0], [1, 1], [0, 0]]) {
      const staff = team(n, d)
      const { assignments, problems } = run(staff)
      for (const bad of ['overtime', 'limit', 'rest', 'unavailable', 'extra']) expect(types(problems)).not.toContain(bad)
      const job = Object.fromEntries(staff.map((p) => [p.id, p.job]))
      for (const date of datesIn(MONTH)) {
        const { s1, s2, s3 } = assignments[date]
        for (const ids of [[...s1, ...s2], s3]) {
          expect(ids.filter((id) => job[id] === 'dsp').length).toBeLessThan(3)
          expect(new Set(ids).size).toBe(ids.length)
        }
      }
    }
  })

  it('with 2 nurses, flags the shifts without one and keeps that spot open', () => {
    const { assignments, problems } = run(team(2, 10))
    const missing = problems.filter((p) => p.type === 'nurse' && p.date.startsWith(MONTH))
    expect(missing).toHaveLength(56 - 26) // 3 long shifts a week each for 4 weeks, plus Sunday the 28th (a new week)
    for (const p of missing) {
      expect(assignments[p.date][p.team === 'day' ? 's1' : 's3'].length).toBeLessThan(p.team === 'day' ? 2 : 3)
    }
  })

  it('spreads scarce nurses over the week instead of using them up early', () => {
    const staff = team(2, 10)
    const { assignments } = run(staff)
    const nurses = (d) => Object.values(assignments[d]).flat().filter((id) => id.startsWith('n')).length
    for (const start of ['2027-02-07', '2027-02-14', '2027-02-21']) {
      const days = Array.from({ length: 7 }, (_, i) => nurses(addDays(start, i)))
      expect(days.filter((n) => n === 0).length).toBeLessThanOrEqual(1)
    }
  })

  it('rotates the gaps so no weekday or shift is always short of a nurse', () => {
    const staff = team(2, 10)
    staff[1].maxHours = 28 // 5 nurse shifts a week for 14 long shifts
    const { assignments } = run(staff, { month: '2027-01' })
    const byWeekday = [0, 0, 0, 0, 0, 0, 0]
    const byShift = { s1: 0, s3: 0 }
    for (const [date, shifts] of Object.entries(assignments)) {
      for (const s of ['s1', 's3']) {
        if (!shifts[s].some((id) => id.startsWith('n'))) continue
        byWeekday[new Date(`${date}T00:00:00Z`).getUTCDay()]++
        byShift[s]++
      }
    }
    expect(Math.min(...byWeekday)).toBeGreaterThanOrEqual(2)
    expect(Math.abs(byShift.s1 - byShift.s3)).toBeLessThanOrEqual(4)
  })

  it('places guaranteed shifts first but respects a date marked off', () => {
    const staff = team(5, 8)
    staff[12].guaranteed = { 1: ['s3'] } // Mondays
    const { assignments } = run(staff, { offDates: { d7: ['2027-02-08'] } })
    expect(['2027-02-01', '2027-02-15', '2027-02-22'].every((d) => assignments[d].s3.includes('d7'))).toBe(true)
    expect(shiftsOf(assignments, 'd7').some((s) => s.date === '2027-02-08')).toBe(false)
  })

  it('uses only availability and personal hour limits', () => {
    const staff = [...team(5, 6), { id: 'p', name: 'Part', job: 'dsp', employment: 'part', maxHours: 16 }]
    const weekly = { ...free(staff), p: { 6: ['s1', 's2'], 0: ['s2'] } }
    const { assignments, input } = run(staff, { weekly })
    const mine = shiftsOf(assignments, 'p')
    expect(mine.length).toBeGreaterThan(0)
    for (const { date, shift } of mine) {
      expect(isAvailable(staff[11], date, shift, input.weekly, {})).toBe(true)
      expect(weekHours(assignments, 'p', date)).toBeLessThanOrEqual(16)
    }
  })

  it('gets full-timers to 40 hours using Shift 2', () => {
    const staff = team(5, 5)
    const { assignments } = run(staff)
    const hours = staff.map((p) => weekHours(assignments, p.id, '2027-02-07'))
    expect(hours.filter((h) => h === 40).length).toBeGreaterThanOrEqual(5)
    expect(Math.min(...hours)).toBeGreaterThanOrEqual(36)
  })

  it('counts hours and rest from the neighbouring month', () => {
    const staff = team(1, 0) // March 2027 starts on a Monday
    const existing = { '2027-02-28': { s1: [], s2: [], s3: ['n0'] } }
    const assignments = generateSchedule({ month: '2027-03', staff, weekly: free(staff), existing })
    expect(assignments['2027-03-01'].s1).not.toContain('n0')
    expect(weekHours({ ...existing, ...assignments }, 'n0', '2027-02-28')).toBeLessThanOrEqual(40)
  })

  it('skips inactive staff and gives the same draft every time', () => {
    const staff = team(5, 7)
    staff[0].active = false
    const { assignments } = run(staff)
    expect(shiftsOf(assignments, 'n0')).toEqual([])
    expect(run(staff).assignments).toEqual(assignments)
  })
})

describe('findProblems', () => {
  const staff = team(3, 3)
  const check = (day, opts = {}) => findProblems({
    month: MONTH, staff, weekly: free(staff), offDates: {}, assignments: { '2027-02-03': { s1: [], s2: [], s3: [], ...day }, ...opts.more }, ...opts,
  }).filter((p) => p.date === '2027-02-03' || p.type === 'overtime').map((p) => p.type)

  it('accepts both preferred mixes and flags 3 nurses', () => {
    expect(check({ s1: ['n0', 'd0'], s2: ['n1'], s3: ['n2', 'd1', 'd2'] })).toEqual([])
    expect(check({ s1: ['n0', 'n1'], s2: ['n2'], s3: [] })).toContain('allNurses')
  })
  it('flags a day whose only nurse starts at 5pm', () => {
    expect(check({ s1: ['d0', 'd1'], s2: ['n0'] })).toContain('nurse')
  })
  it('flags day straight into night, and double booking', () => {
    expect(check({ s1: ['n0', 'd0'], s3: ['n0'] })).toContain('rest')
    expect(check({ s1: ['n0', 'd0'], s2: ['n0'] })).toContain('rest')
  })
  it('flags overtime', () => {
    const more = Object.fromEntries(['2027-02-01', '2027-02-02', '2027-02-04'].map((d) => [d, { s1: ['n0'], s2: [], s3: [] }]))
    expect(check({ s1: ['n0'] }, { more })).toContain('overtime')
  })
})

describe('candidatesFor', () => {
  const staff = [
    { id: 'n', name: 'Nurse', job: 'nurse', employment: 'part' },
    { id: 'f', name: 'Full', job: 'dsp', employment: 'full' },
    { id: 'p', name: 'Part', job: 'dsp', employment: 'part', maxHours: 12 },
    { id: 'x', name: 'Off', job: 'nurse', employment: 'full' },
  ]
  const ctx = (day) => ({ staff, weekly: free(staff), offDates: { x: ['2027-02-03'] }, assignments: { '2027-02-02': { s1: ['p'], s2: [], s3: [] }, '2027-02-03': { s1: [], s2: [], s3: [], ...day } } })
  const ids = (list) => list.map((c) => c.person.id)

  it('suggests a nurse first when the shift has none, and explains who does not fit', () => {
    const { best, others } = candidatesFor(ctx({}), '2027-02-03', 's3')
    expect(ids(best)).toEqual(['n', 'f'])
    expect(others.find((c) => c.person.id === 'x').reasons).toEqual(['not available'])
    expect(others.find((c) => c.person.id === 'p').reasons).toEqual(['over their limit: 24 hours'])
  })
  it('keeps the last spot for a nurse', () => {
    const more = { id: 'g', name: 'Gil', job: 'dsp', employment: 'part' }
    const c = ctx({ s3: ['f', 'g'] })
    const { best, others } = candidatesFor({ ...c, staff: [...staff, more, { ...more, id: 'h', name: 'Hal' }], weekly: { ...c.weekly, h: always } }, '2027-02-03', 's3')
    expect(ids(best)).toEqual(['n'])
    expect(others.find((o) => o.person.id === 'h').reasons).toEqual(['would make 3 DSPs, no nurse'])
  })
  it('treats a blank limit as up to 40 hours', () => {
    const person = [{ id: 'a', name: 'A', job: 'dsp', employment: 'part', maxHours: null }]
    const assignments = generateSchedule({ month: MONTH, staff: person, weekly: free(person) })
    expect(weekHours(assignments, 'a', '2027-02-07')).toBe(40)
  })
})

describe('posted schedule', () => {
  it('shortens names unless two people would look the same, and lists the most hours first', () => {
    const people = { a: { name: 'Maria Santos', job: 'dsp' }, b: { name: 'Maria Silva', job: 'dsp' }, c: { name: 'Zoe Ann Park', job: 'nurse' }, d: { name: 'Cher', job: 'dsp' }, e: { name: 'Not Working', job: 'dsp' } }
    const assignments = { '2027-02-01': { s1: ['a', 'b'], s2: ['c'], s3: ['d'] }, '2027-02-03': { s2: ['b'] } }
    expect(rosterOf({ people, assignments }).map((p) => p.short)).toEqual(['Maria Silva', 'Cher', 'Maria Santos', 'Zoe P.'])
  })
  it('counts each open spot once and says who it needs', () => {
    const people = { n: { job: 'nurse' }, d: { job: 'dsp' } }
    const on = (s1, s2, s3) => openNeeds({ people, assignments: { x: { s1: [...s1], s2: [...s2], s3: [...s3] } } }, 'x')
    expect(on('nd', 'd', 'ndd')).toEqual({ s1: [], s2: [], s3: [] })
    expect(on('ndd', '', 'nddd')).toEqual({ s1: [], s2: [], s3: [] })
    expect(on('', '', '')).toEqual({ s1: ['nurse', 'dsp'], s2: ['dsp'], s3: ['nurse', 'dsp', 'dsp'] })
    // Says nurse only while the long shift is missing one
    expect(on('d', 'd', 'dd')).toEqual({ s1: ['nurse'], s2: [], s3: ['nurse'] })
    expect(on('n', 'd', 'nd')).toEqual({ s1: ['dsp'], s2: [], s3: ['dsp'] })
    expect(on('d', 'n', 'ndd').s1).toEqual(['nurse'])
    expect(on('dd', '', 'ndd').s2).toEqual(['nurse'])
    expect(needLabels(['nurse', 'dsp', 'dsp'])).toEqual(['Nurse needed', '2 DSPs needed'])
  })
})

describe('dates and open spots', () => {
  it('handles leap years, year ends and daylight saving', () => {
    expect(datesIn('2028-02')).toHaveLength(29)
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(datesIn('2027-03')).toHaveLength(31)
    expect(weekStart('2027-02-03')).toBe('2027-01-31')
  })
  it('lists open spots only where there is room', () => {
    const full = Object.fromEntries(datesIn(MONTH).map((d) => [d, { s1: ['a', 'b'], s2: ['c'], s3: ['d', 'e', 'f'] }]))
    expect(openSpots(MONTH, full)).toEqual([])
    full['2027-02-05'] = { s1: ['a', 'b'], s2: [], s3: ['d', 'e'] }
    expect(openSpots(MONTH, full)).toEqual([{ date: '2027-02-05', shift: 's2' }, { date: '2027-02-05', shift: 's3' }])
    expect(assignedTo(full, '2030-01-01', 's1')).toEqual([])
    expect(SHIFTS.s2.hours).toBe(4)
  })
})
