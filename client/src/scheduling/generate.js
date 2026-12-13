import {
  SHIFTS, SHIFT_IDS, TEAMS, TEAM_SIZE, OVERTIME_AFTER, FULL_TIME_HOURS,
  addDays, assignedTo, breaksRest, datesIn, isAvailable, isGuaranteed, maxHoursOf, weekHours, weekStart, weekday,
} from './rules'

const JOB_LIMIT = { nurse: 2, dsp: 2 } // Preferred 2 + 1 either way; a third nurse is a last resort, a third DSP never.

/**
 * Builds a draft month. It never schedules overtime, breaks rest rules or ignores
 * availability; anything it can't fill is left open for a manager.
 *
 * `existing` holds neighbouring months' assignments, so weeks that cross a month are counted.
 */
export function generateSchedule({ month, staff, weekly = {}, offDates = {}, existing = {} }) {
  const dates = datesIn(month)
  const people = staff.filter((p) => p.active !== false)
  const byId = Object.fromEntries(people.map((p) => [p.id, p]))
  const all = { ...existing }
  for (const date of dates) all[date] = { s1: [], s2: [], s3: [] }

  const monthHours = Object.fromEntries(people.map((p) => [p.id, 0]))
  const assign = (person, date, shift) => {
    all[date][shift].push(person.id)
    monthHours[person.id] += SHIFTS[shift].hours
  }
  const teamIds = (date, team) => team.shifts.flatMap((s) => assignedTo(all, date, s))
  const jobCount = (date, team, job) => teamIds(date, team).filter((id) => byId[id]?.job === job).length

  const canWork = (person, date, shift) =>
    isAvailable(person, date, shift, weekly, offDates) &&
    !SHIFT_IDS.some((s) => assignedTo(all, date, s).includes(person.id)) &&
    weekHours(all, person.id, date) + SHIFTS[shift].hours <= Math.min(maxHoursOf(person), OVERTIME_AFTER) &&
    !breaksRest(all, person.id, date, shift)

  // 1. Guaranteed shifts, unless the person marked the date off or picked something else. These may exceed a
  //    limit; findProblems flags that for the manager.
  for (const date of dates) {
    for (const shift of SHIFT_IDS) {
      for (const person of people) {
        if (isGuaranteed(person, date, shift) && isAvailable(person, date, shift, weekly, offDates) &&
          !breaksRest(all, person.id, date, shift)) assign(person, date, shift)
      }
    }
  }

  // True when someone already works the opposite of this shift (day or night) that week
  const switches = (person, date, shift) => {
    const opposite = shift === 's3' ? 's1' : 's3'
    return [0, 1, 2, 3, 4, 5, 6].some((i) => assignedTo(all, addDays(weekStart(date), i), opposite).includes(person.id))
  }

  // Full-timers below 40 hours go first, then people who can stay on days or on nights
  // that week, then whoever has the smallest share of their hours.
  const rank = (person, date, shift) => {
    const hours = weekHours(all, person.id, date)
    const needsHours = person.employment === 'full' && hours < FULL_TIME_HOURS
    return [needsHours ? 0 : 1, switches(person, date, shift) ? 1 : 0, hours / maxHoursOf(person), monthHours[person.id] / maxHoursOf(person), person.name]
  }
  const compare = (a, b) => {
    for (let i = 0; i < a.length; i++) {
      if (a[i] < b[i]) return -1
      if (a[i] > b[i]) return 1
    }
    return 0
  }

  // Repeatedly fills the spot with the fewest people able to take it. `priority`
  // (a list of numbers, lowest first) is compared before that when given.
  const fill = (weekDates, spotsFor, priority = () => []) => {
    for (;;) {
      let best = null
      for (const date of weekDates) {
        for (const { shift, allow } of spotsFor(date)) {
          const options = people.filter((p) => allow(p) && canWork(p, date, shift))
          if (!options.length) continue
          const order = [...priority(date, shift), options.length]
          if (!best || compare(order, best.order) < 0) best = { date, shift, options, order }
        }
      }
      if (!best) return
      const [{ person }] = best.options
        .map((p) => ({ person: p, score: rank(p, best.date, best.shift) }))
        .sort((a, b) => compare(a.score, b.score))
      assign(person, best.date, best.shift)
    }
  }

  const { day, night } = TEAMS
  const isNurse = (p) => p.job === 'nurse'
  const hasNurse = (date, shift) => assignedTo(all, date, shift).some((id) => byId[id] && isNurse(byId[id]))
  // No shift matters more than another, so scarce nurses go first to the day with none yet,
  // then to the weekday, and then the shift, that has had a nurse least often so far.
  const fairness = (date, shift) => {
    const past = Object.keys(all).filter((d) => d < date)
    const covered = (dates, shifts) => dates.reduce((n, d) => n + shifts.filter((s) => hasNurse(d, s)).length, 0)
    return [
      covered([date], ['s1', 's3']),
      covered(past.filter((d) => weekday(d) === weekday(date)), ['s1', 's3']),
      covered(past, [shift]),
    ]
  }
  const longSpots = { s1: 2, s3: TEAM_SIZE }
  const hasRoom = (date, team) => teamIds(date, team).length < TEAM_SIZE

  for (const week of [...new Set(dates.map(weekStart))]) {
    const weekDates = dates.filter((d) => weekStart(d) === week)

    // 2. One nurse on every long shift.
    fill(weekDates, (date) => [[day, 's1'], [night, 's3']]
      .filter(([team, shift]) => hasRoom(date, team) && !hasNurse(date, shift))
      .map(([, shift]) => ({ shift, allow: isNurse })),
    fairness)

    // Holds the last place on a long shift for a nurse when it still has none.
    const spots = (shift, team, size, limits) => (date) => {
      const placed = assignedTo(all, date, shift).length
      if (placed >= size || !hasRoom(date, team)) return []
      const nurseMissing = !hasNurse(date, shift) && placed === size - 1
      return [{
        shift,
        allow: (p) => (isNurse(p) || !nurseMissing) && jobCount(date, team, p.job) < limits[p.job],
      }]
    }
    const longShifts = (limits) => (date) => [
      ...spots('s1', day, longSpots.s1, limits)(date),
      ...spots('s3', night, longSpots.s3, limits)(date),
    ]
    // 3. A second nurse where there are enough, then DSPs.
    fill(weekDates, longShifts({ nurse: 2, dsp: 0 }))
    fill(weekDates, longShifts(JOB_LIMIT))

    // 4. Shift 2 last: its 4 hours top up people who already worked three long shifts.
    const shiftTwo = (limits) => (date) => {
      const room = hasRoom(date, day) && !assignedTo(all, date, 's2').length
      return room ? [{ shift: 's2', allow: (p) => jobCount(date, day, p.job) < limits[p.job] }] : []
    }
    fill(weekDates, shiftTwo(JOB_LIMIT))

    // 5. Last resort: a third nurse.
    const lastResort = { ...JOB_LIMIT, nurse: TEAM_SIZE }
    fill(weekDates, longShifts(lastResort))
    fill(weekDates, shiftTwo(lastResort))
  }

  return Object.fromEntries(dates.map((d) => [d, all[d]]))
}

/** Neighbouring days a month's first and last weeks need (hours and rest). */
export const neighbourMonths = (month) => [addDays(`${month}-01`, -1).slice(0, 7), addDays(`${month}-28`, 7).slice(0, 7)]
