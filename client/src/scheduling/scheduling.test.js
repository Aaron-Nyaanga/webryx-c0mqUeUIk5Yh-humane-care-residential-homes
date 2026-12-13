import { describe, it, expect } from 'vitest'
import { generateSchedule } from './generate'
import { SHIFT_KEY, boxLabel, needLabels, openNeeds, rosterOf } from './posted'
import { candidatesFor } from './suggest'
import { SHIFTS, SHIFT_IDS, addDays, assignedTo, breaksRest, datesIn, findProblems, formatHour, formatTimes, pickTimes, startDate, isAvailable, openSpots, shiftsFor, shiftsOf, shiftsThrough, timesFor, weekHours, weekStart } from './rules'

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
      for (const bad of ['overtime', 'limit', 'unavailable', 'extra']) expect(types(problems)).not.toContain(bad)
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

  it('works someone back to back only when nobody else can, and flags it', () => {
    const DAY = '2027-02-08'
    const person = (id) => ({ id, name: id, job: 'dsp', employment: 'part', maxHours: 40 })
    const draft = (others) => run([person('a'), ...Object.keys(others).map(person)], { weekly: { a: { [DAY]: ['s1', 's3'] }, ...others } })
    const alone = draft({})
    expect([alone.assignments[DAY].s1, alone.assignments[DAY].s3]).toEqual([['a'], ['a']])
    expect(alone.problems.some((p) => p.type === 'rest' && p.date === DAY && p.staffId === 'a')).toBe(true)
    // Two others fill the two night spots that don't need a nurse
    const helped = draft({ b: { [DAY]: ['s3'] }, c: { [DAY]: ['s3'] } })
    expect(helped.assignments[DAY].s3).toEqual(expect.arrayContaining(['b', 'c']))
    expect(helped.assignments[DAY].s3).not.toContain('a')
    expect(types(helped.problems)).not.toContain('rest')
  })

  it('uses overtime only when nobody else can work, flags it, and keeps a personal limit', () => {
    const nights = ['2027-02-08', '2027-02-10', '2027-02-12', '2027-02-13']
    const picks = Object.fromEntries(nights.map((d) => [d, ['s3']]))
    const person = (id, maxHours = null) => ({ id, name: id, job: 'nurse', employment: 'part', maxHours })
    const worked = ({ assignments }, id) => weekHours(assignments, id, nights[0])
    const alone = run([person('a')], { weekly: { a: picks } })
    expect(worked(alone, 'a')).toBe(48)
    expect(alone.problems.filter((p) => p.type === 'overtime')).toMatchObject([{ staffId: 'a', message: expect.stringContaining('48 hours, 8 overtime') }])
    // Enough others on the last night, so nobody needs overtime
    const last = { [nights[3]]: ['s3'] }
    const helped = run(['a', 'b', 'c', 'd'].map((id) => person(id)), { weekly: { a: picks, b: last, c: last, d: last } })
    expect(worked(helped, 'a')).toBe(36)
    expect(types(helped.problems)).not.toContain('overtime')
    expect(worked(run([person('a', 40)], { weekly: { a: picks } }), 'a')).toBe(36)
  })

  it('puts a second person on Shift 2 only when the day is still short', () => {
    const DAY = '2027-02-11' // A Thursday
    const person = (id, job, extra) => ({ id, name: id, job, employment: 'part', maxHours: 40, ...extra })
    const evening = { [DAY]: ['s2'] }
    const small = run([person('n', 'nurse', { guaranteed: { 4: ['s2'] } }), person('d', 'dsp')], { weekly: { n: evening, d: evening } })
    expect(small.assignments[DAY].s2.sort()).toEqual(['d', 'n'])
    // With enough people for Shift 1, one person on Shift 2 is still all a day gets
    const full = run([...team(9, 7), person('x', 'dsp')], { weekly: { ...free(team(9, 7)), x: evening } })
    expect(Object.values(full.assignments).every((day) => day.s2.length === 1)).toBe(true)
    expect(types(full.problems)).toEqual(new Set())
  })

  it('has no limit in a row when there is nobody else, but never overlaps shifts', () => {
    const [MON, TUE] = ['2027-02-08', '2027-02-09']
    const person = (id) => ({ id, name: id, job: 'nurse', employment: 'part', maxHours: 40 })
    const a = { [MON]: ['s1', 's2', 's3'], [TUE]: ['s1'] }
    const draft = (others) => run([person('a'), ...Object.keys(others).map(person)], { weekly: { a, ...others } }).assignments
    const alone = draft({})
    expect([alone[MON], alone[TUE].s1]).toEqual([{ s1: ['a'], s2: [], s3: ['a'] }, ['a']])
    // Enough other people for the night, so nobody goes without rest
    const night = { [MON]: ['s3'] }
    const helped = draft({ b: night, c: night, d: night })
    expect(helped[MON].s3).toEqual(expect.arrayContaining(['b', 'c', 'd']))
    expect(helped[MON].s3).not.toContain('a')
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

  it('schedules people whose weeks vary only on the dates they picked', () => {
    const staff = [...team(5, 6), { id: 'p', name: 'Part', job: 'dsp', employment: 'part', maxHours: 24 }]
    const dates = { '2027-02-02': ['s1'], '2027-02-11': ['s3'], '2027-02-13': ['s1', 's2'] }
    const usual = { weekly: always, varies: true }
    const mine = (monthly) => shiftsOf(run(staff, { weekly: { ...free(staff), p: shiftsFor({}, usual, monthly) } }).assignments, 'p')
    const picked = mine({ month: MONTH, offDates: [], dates })
    expect(picked.length).toBeGreaterThan(0)
    for (const { date, shift } of picked) expect(dates[date]).toContain(shift)
    expect(mine(undefined)).toEqual([]) // The old usual week must not be used
  })

  it('gives a guaranteed shift first when they picked it, and never when they picked something else', () => {
    const staff = [...team(5, 8), { id: 'z', name: 'Zed', job: 'dsp', employment: 'part', maxHours: 24, guaranteed: { 1: ['s3'] } }]
    const draft = (monthly) => run(staff, { weekly: { ...free(staff), z: shiftsFor(staff.at(-1), { varies: true }, monthly) } }).assignments
    const picked = draft({ month: MONTH, dates: { '2027-02-01': ['s1', 's3'], '2027-02-08': ['s1'] } })
    expect(picked['2027-02-01'].s3).toContain('z')
    expect(picked['2027-02-08'].s3).not.toContain('z')
    expect(picked['2027-02-15'].s3).not.toContain('z') // Left blank
    expect(draft(undefined)['2027-02-15'].s3).toContain('z') // Nothing sent yet
  })

  it('works out which shifts count', () => {
    const weekly = { 1: ['s1'] }
    const person = { guaranteed: { 1: ['s3'], 3: ['s2'] } }
    const on = (usual, monthly) => Object.fromEntries(Object.entries(shiftsFor(person, usual, monthly)).filter(([, list]) => list.length))
    expect(on({ weekly, varies: false })).toEqual(weekly) // Their own week replaces guaranteed shifts
    expect(on({ weekly })).toEqual({ 1: ['s1', 's3'], 3: ['s2'] }) // Saved before they could change them
    expect(on(undefined)).toEqual(person.guaranteed)
    expect(on({ weekly, varies: true })).toEqual(person.guaranteed) // No dates sent yet
    expect(on({ weekly, varies: false }, { month: MONTH, dates: {} })).toEqual({})
    expect(on({ weekly, varies: false }, { offDates: [] })).toEqual(weekly)
  })

  it('places a guaranteed shift first in a usual week only when it matches', () => {
    const staff = [...team(5, 8), { id: 'z', name: 'Zed', job: 'dsp', employment: 'part', maxHours: 24, guaranteed: { 1: ['s3'] } }]
    const nights = (weekly) => {
      const { assignments } = run(staff, { weekly: { ...free(staff), z: shiftsFor(staff.at(-1), { weekly, varies: false }) } })
      return ['2027-02-01', '2027-02-08', '2027-02-15', '2027-02-22'].filter((d) => assignments[d].s3.includes('z')).length
    }
    expect(nights({ 1: ['s3'] })).toBe(4)
    expect(nights({ 1: ['s1'] })).toBe(0)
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

describe('shorter shifts', () => {
  const person = (id, job = 'nurse') => ({ id, name: id, job, employment: 'part', maxHours: 40 })
  const THU = '2027-02-11'
  const WED = '2027-02-10'

  it('puts each one on the right day with its own hours', () => {
    const weekly = { a: { [THU]: ['s4'] }, b: { [THU]: ['s5'] }, c: { [THU]: ['s6'] } }
    const { assignments, problems } = run(['a', 'b', 'c'].map((id) => person(id)), { weekly })
    const on = (id) => shiftsOf(assignments, id).map(({ date, shift }) => ({ date, shift, ...timesFor(assignments, date, shift, id) }))
    expect(on('a')).toEqual([{ date: THU, shift: 's1', from: 9, to: 17 }])
    expect(on('b')).toEqual([{ date: THU, shift: 's2', from: 17, to: 24 }])
    // Thursday 12am is on Wednesday's night shift
    expect(on('c')).toEqual([{ date: WED, shift: 's3', from: 24, to: 33 }])
    expect(startDate(WED, { from: 24 })).toBe(THU)
    expect(types(problems)).not.toContain('unavailable')
  })

  it('covers a whole day with only short shifts', () => {
    const weekly = {}
    const staff = []
    for (const [choice, day, n] of [['s4', THU, 2], ['s5', THU, 3], ['s6', '2027-02-12', 3]]) {
      for (let i = 0; i < n; i++) {
        staff.push(person(`${choice}${i}`, i ? 'dsp' : 'nurse'))
        weekly[`${choice}${i}`] = { [day]: [choice] }
      }
    }
    const { problems } = run(staff, { weekly })
    expect(problems.filter((p) => p.date === THU)).toEqual([])
  })

  it('still uses someone free all day when short shifts filled the middle of it', () => {
    const staff = [person('n'), person('long', 'dsp'), person('short', 'dsp')]
    const weekly = { n: { [THU]: ['s4'] }, long: { [THU]: ['s1'] }, short: { [THU]: ['s4'] } }
    const { assignments } = run(staff, { weekly })
    expect(shiftsOf(assignments, 'n')).toHaveLength(1)
    // Both fit, because the evening still needs the person who stays until 9pm
    expect(shiftsOf(assignments, 'long')).toHaveLength(1)
  })

  it('follows dates off, guaranteed shifts and the end of a month', () => {
    const c = person('c')
    const usual = { weekly: { 4: ['s6'] }, varies: false }
    const week = (offDates = {}) => run([c], { weekly: { c: shiftsThrough(c, usual, null, MONTH, null) }, offDates }).assignments
    expect(week()[WED].s3).toEqual(['c'])
    expect(week({ c: [THU] })[WED].s3).toEqual([]) // The day they would come in
    const late = shiftsThrough(c, { varies: true }, { month: MONTH, dates: {} }, MONTH, { month: '2027-03', dates: { '2027-03-01': ['s6'] } })
    expect(run([c], { weekly: { c: late } }).assignments['2027-02-28'].s3).toEqual(['c'])
    const g = { ...person('g', 'dsp'), guaranteed: { 4: ['s6'] } }
    const busy = [...team(9, 7), g]
    expect(run(busy, { weekly: { ...free(team(9, 7)), g: { 4: ['s6'] } } }).assignments[WED].s3).toContain('g')
  })

  it('suggests someone for only the hours they picked', () => {
    const staff = [person('a'), person('b')]
    const context = { staff, weekly: { a: { [THU]: ['s4'] }, b: {} }, offDates: {}, assignments: { [THU]: { s1: [], s2: [], s3: [] } } }
    const { best, others } = candidatesFor(context, THU, 's1')
    expect(best).toMatchObject([{ person: { id: 'a' }, times: { from: 9, to: 17 } }])
    expect(others.map((c) => c.person.id)).toEqual(['b'])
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
})

describe('posted schedule', () => {
  it('shortens names unless two people would look the same, and lists the most hours first', () => {
    const people = { a: { name: 'Maria Santos', job: 'dsp' }, b: { name: 'Maria Silva', job: 'dsp' }, c: { name: 'Zoe Ann Park', job: 'nurse' }, d: { name: 'Cher', job: 'dsp' }, e: { name: 'Not Working', job: 'dsp' } }
    const assignments = { '2027-02-01': { s1: ['a', 'b'], s2: ['c'], s3: ['d'] }, '2027-02-03': { s2: ['b'] } }
    expect(rosterOf({ people, assignments }).map((p) => p.short)).toEqual(['Maria Silva', 'Cher', 'Maria Santos', 'Zoe P.'])
  })
  it('shows a letter for regular shifts and the hours on one line for the rest', () => {
    expect(SHIFT_KEY.map((k) => boxLabel(k.shift, k.times))).toEqual(['D', '9–5', 'E', '5–12', 'N', '12–9'])
    expect(SHIFT_KEY.map((k) => k.name)).toEqual(['Day', 'Short Day', 'Short Evening', 'Evening', 'Overnight', 'Early Morning'])
    expect(boxLabel('s1', { from: 9.5, to: 14 })).toBe('9:30–2')
  })
  it('counts each open spot once and says who it needs', () => {
    const people = { n: { job: 'nurse' }, d: { job: 'dsp' } }
    const DAY = '2027-02-01'
    // One id per person, so "dd" is two different people
    const on = (...shifts) => {
      const ids = shifts.map((s, i) => [...s].map((job, k) => `${job}${i}${k}`))
      const everyone = Object.fromEntries(ids.flat().map((id) => [id, people[id[0]]]))
      const needs = openNeeds({ people: everyone, assignments: { [DAY]: { s1: ids[0], s2: ids[1], s3: ids[2] } } }, DAY)
      return Object.fromEntries(Object.entries(needs).map(([s, gaps]) => [s, gaps.map((g) => g.job)]))
    }
    expect(on('nd', 'd', 'ndd')).toEqual({ s1: [], s2: [], s3: [] })
    expect(on('ndd', '', 'nddd')).toEqual({ s1: [], s2: [], s3: [] })
    expect(on('', '', '')).toEqual({ s1: ['nurse', 'dsp'], s2: ['dsp'], s3: ['nurse', 'dsp', 'dsp'] })
    // Says nurse only while the long shift is missing one
    expect(on('d', 'd', 'dd')).toEqual({ s1: ['nurse'], s2: [], s3: ['nurse'] })
    expect(on('n', 'd', 'nd')).toEqual({ s1: ['dsp'], s2: [], s3: ['dsp'] })
    expect(on('d', 'n', 'ndd').s1).toEqual(['nurse'])
    expect(on('dd', '', 'ndd').s2).toEqual(['nurse'])
    expect(needLabels([{ job: 'dsp' }, { job: 'nurse' }, { job: 'dsp' }])).toEqual(['Nurse needed', '2 DSPs needed'])
  })
})

describe('custom times', () => {
  const FRI = '2027-02-05'
  const SAT = '2027-02-06'
  const staff = [
    { id: 'n', name: 'Nia', job: 'nurse' }, { id: 'n2', name: 'Ned', job: 'nurse' },
    ...['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, job: 'dsp' })),
  ]
  const people = Object.fromEntries(staff.map((p) => [p.id, p]))
  const weekly = Object.fromEntries(staff.map((p) => [p.id, always]))
  const late = { s3: { b: { from: 24, to: 33 } } } // 12am to 9am
  const night = (ids, times) => ({ [FRI]: { s1: ['n2', 'c'], s2: ['d'], s3: ids, times } })
  const messages = (assignments) => findProblems({ month: MONTH, staff, weekly, offDates: {}, assignments })
    .filter((p) => p.date === FRI && p.message.startsWith('Overnight')).map((p) => p.message)

  it('reads clock hours for a shift', () => {
    expect(pickTimes('s3', 0, 9)).toEqual({ from: 24, to: 33 })
    expect(pickTimes('s3', 21, 2.5)).toEqual({ from: 21, to: 26.5 })
    expect(pickTimes('s1', 7, 15)).toEqual({ from: 7, to: 15 })
    expect(pickTimes('s3', 13, 17).error).toMatch(/outside Shift 3/)
    expect(pickTimes('s1', 9, 9).error).toBeTruthy()
    expect([formatTimes({ from: 24, to: 33 }), formatHour(12), formatHour(26.5)]).toEqual(['12am–9am', '12pm', '2:30am'])
    expect([startDate(FRI, { from: 24 }), startDate(FRI, { from: 21 })]).toEqual([SAT, FRI])
  })
  it('counts the real hours and rest', () => {
    const a = night(['n', 'a', 'b'], late)
    expect([weekHours(a, 'b', FRI), weekHours(a, 'a', FRI)]).toEqual([9, 12])
    // Off at 9am either way, so a 5pm shift that day is too soon; leaving at 2am is fine
    expect(breaksRest(a, 'b', SAT, 's2')).toBe(true)
    expect(breaksRest(night(['b'], { s3: { b: { from: 21, to: 26 } } }), 'b', SAT, 's2')).toBe(false)
  })
  it('warns about only the hours nobody covers', () => {
    expect(messages(night(['n', 'a', 'b']))).toEqual([])
    expect(messages(night(['n', 'a', 'b'], late))).toEqual(['Overnight: needs 1 more person 9pm–12am'])
    expect(messages(night(['a', 'c', 'n'], { s3: { n: { from: 24, to: 33 } } }))).toEqual(['Overnight: needs a nurse 9pm–12am'])
    // Someone else taking the first hours closes the gap, without counting as one too many
    expect(messages(night(['n', 'a', 'b', 'c'], { s3: { ...late.s3, c: { from: 21, to: 24 } } })).filter((m) => /needs|more/.test(m))).toEqual([])
  })
  it('offers the open hours to staff and suggests people for them', () => {
    const a = night(['n', 'a', 'b'], late)
    expect(openSpots(MONTH, a).find((s) => s.date === FRI)).toEqual({ date: FRI, shift: 's3', from: 21, to: 24, partial: true })
    expect(needLabels(openNeeds({ people, assignments: a }, FRI).s3)).toEqual(['DSP needed 9pm–12am'])
    const { gap, best, others } = candidatesFor({ assignments: { [FRI]: { s1: [], s2: [], s3: ['n', 'a', 'b'], times: late } }, staff, weekly, offDates: {}, callOuts: [{ staffId: 'c', date: FRI }] }, FRI, 's3')
    expect(gap).toMatchObject({ from: 21, to: 24, job: 'dsp' })
    expect(best.map((x) => x.person.id)).toContain('d')
    expect(others.find((x) => x.person.id === 'c').reasons).toEqual(['called out that day'])
  })
  it('counts someone who stays late toward the next shift', () => {
    const a = { [FRI]: { s1: ['n2', 'c'], s2: ['d'], s3: ['n', 'a', 'b'], times: { s3: late.s3, s2: { d: { from: 17, to: 24 } } } } }
    expect(messages(a)).toEqual([])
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
    expect(openSpots(MONTH, full)).toEqual([
      { date: '2027-02-05', shift: 's2', from: 17, to: 21, partial: false },
      { date: '2027-02-05', shift: 's3', from: 21, to: 33, partial: false },
    ])
    expect(assignedTo(full, '2030-01-01', 's1')).toEqual([])
    expect(SHIFTS.s2.hours).toBe(4)
  })
})
