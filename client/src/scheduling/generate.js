import {
  CHOICES, CHOICE_IDS, SHIFTS, SHIFT_IDS, TEAM_SIZE, OVERTIME_AFTER, FULL_TIME_HOURS, MIN_REST_HOURS,
  addDays, assignedTo, breaksRest, datesIn, hasPicked, isGuaranteed, maxHoursOf, timesFor, weekHours, weekStart, weekday,
} from './rules'

const JOB_LIMIT = { nurse: 2, dsp: 2 } // Preferred 2 + 1 either way; a third nurse is a last resort, a third DSP never.

// A day cut where the choices start and end, with how many people each part needs
const PARTS = [
  { from: 9, to: 17, need: TEAM_SIZE - 1 },
  { from: 17, to: 21, need: TEAM_SIZE },
  { from: 21, to: 24, need: TEAM_SIZE },
  { from: 24, to: 33, need: TEAM_SIZE },
]
const [MIDDAY, EVENING] = PARTS.keys()
const partsIn = ({ from, to }) => [...PARTS.keys()].filter((i) => PARTS[i].from >= from && PARTS[i].to <= to)
const PARTS_OF = Object.fromEntries(CHOICE_IDS.map((id) => [id, partsIn(CHOICES[id])]))

/**
 * Builds a draft month. It never ignores availability or a limit set for one person. It breaks rest
 * rules, and then goes into overtime, only for spots nobody else can take, and findProblems flags
 * both. Anything it still can't fill is left open for a manager.
 * Everything in CHOICES is treated alike: whoever picked one can fill any hours still short.
 *
 * `existing` holds neighbouring months' assignments, so weeks that cross a month are counted.
 * `weekly` holds each person's `shiftsThrough`.
 */
export function generateSchedule({ month, staff, weekly = {}, offDates = {}, existing = {} }) {
  const dates = datesIn(month)
  const people = staff.filter((p) => p.active !== false)
  const byId = Object.fromEntries(people.map((p) => [p.id, p]))
  const all = { ...existing }
  for (const date of dates) all[date] = { s1: [], s2: [], s3: [] }

  const monthHours = Object.fromEntries(people.map((p) => [p.id, 0]))
  const working = Object.fromEntries(dates.map((d) => [d, PARTS.map(() => [])])) // Who is there in each part of a day
  const assign = (person, date, choice) => {
    const { shift, from, to } = CHOICES[choice]
    all[date][shift].push(person.id)
    if (!SHIFTS[choice]) ((all[date].times ??= {})[shift] ??= {})[person.id] = { from, to }
    for (const part of PARTS_OF[choice]) working[date][part].push(person.id)
    monthHours[person.id] += to - from
  }
  const countOf = (date, part, job) => working[date][part].filter((id) => byId[id].job === job).length
  const isShort = (date, part) => working[date][part].length < PARTS[part].need

  // How many shifts someone would work without proper rest between them, counting this one
  const shiftsInARow = (person, date, choice) => {
    const near = [-4, -3, -2, -1, 0, 1, 2, 3, 4].flatMap((offset) => {
      const day = addDays(date, offset)
      return SHIFT_IDS
        .filter((s) => assignedTo(all, day, s).includes(person.id))
        .map((s) => {
          const { from, to } = timesFor(all, day, s, person.id)
          return { from: from + offset * 24, to: to + offset * 24 }
        })
    })
    const added = { from: CHOICES[choice].from, to: CHOICES[choice].to }
    near.push(added)
    near.sort((a, b) => a.from - b.from)
    const rested = (i) => near[i].from - near[i - 1].to >= MIN_REST_HOURS
    let first = near.indexOf(added)
    let last = first
    while (first > 0 && !rested(first)) first--
    while (last < near.length - 1 && !rested(last + 1)) last++
    return last - first + 1
  }

  // Turned on for the last steps only
  let backToBack = false
  let overtime = false
  const limitOf = (person) => (overtime ? Number(person.maxHours) || Infinity : Math.min(maxHoursOf(person), OVERTIME_AFTER))
  const canWork = (person, date, choice) => {
    const { shift, from, to } = CHOICES[choice]
    return hasPicked(person, date, choice, weekly, offDates) &&
      !assignedTo(all, date, shift).includes(person.id) &&
      weekHours(all, person.id, date) + to - from <= limitOf(person) &&
      !breaksRest(all, person.id, date, shift, { from, to }, backToBack ? 0 : MIN_REST_HOURS)
  }

  // 1. Guaranteed shifts, unless the person marked the date off or picked something else. These may
  //    exceed a limit; findProblems flags that for the manager.
  for (const date of dates) {
    for (const choice of CHOICE_IDS) {
      const { shift, from, to } = CHOICES[choice]
      for (const person of people) {
        if (isGuaranteed(person, date, choice) && hasPicked(person, date, choice, weekly, offDates) &&
          !assignedTo(all, date, shift).includes(person.id) &&
          !breaksRest(all, person.id, date, shift, { from, to })) assign(person, date, choice)
      }
    }
  }

  // True when someone already works the opposite of this shift (day or night) that week
  const switches = (person, date, choice) => {
    const opposite = CHOICES[choice].shift === 's3' ? 's1' : 's3'
    return [0, 1, 2, 3, 4, 5, 6].some((i) => assignedTo(all, addDays(weekStart(date), i), opposite).includes(person.id))
  }

  // Full-timers below 40 hours go first, then people who can stay on days or on nights
  // that week, then whoever has the smallest share of their hours.
  const rank = (person, date, choice) => {
    const hours = weekHours(all, person.id, date)
    const needsHours = person.employment === 'full' && hours < FULL_TIME_HOURS
    const extra = Math.max(0, hours + CHOICES[choice].to - CHOICES[choice].from - OVERTIME_AFTER) // The least overtime goes first
    return [extra, backToBack ? shiftsInARow(person, date, choice) : 0, needsHours ? 0 : 1, switches(person, date, choice) ? 1 : 0, hours / maxHoursOf(person), monthHours[person.id] / maxHoursOf(person), person.name]
  }
  const compare = (a, b) => {
    for (let i = 0; i < a.length; i++) {
      if (a[i] < b[i]) return -1
      if (a[i] > b[i]) return 1
    }
    return 0
  }

  // Repeatedly fills the spot with the fewest people able to take it. `allow` says who may take a
  // choice on a date. `priority` (a list of numbers, lowest first) is compared before that when given.
  const fill = (weekDates, allow, priority = () => []) => {
    for (;;) {
      let best = null
      for (const date of weekDates) {
        for (const choice of CHOICE_IDS) {
          const options = people.filter((p) => allow(p, date, choice) && canWork(p, date, choice))
          if (!options.length) continue
          const inARow = backToBack ? Math.min(...options.map((p) => shiftsInARow(p, date, choice))) : 0
          const order = [inARow, ...priority(date, choice), options.length]
          if (!best || compare(order, best.order) < 0) best = { date, choice, options, order }
        }
      }
      if (!best) return
      const [{ person }] = best.options
        .map((p) => ({ person: p, score: rank(p, best.date, best.choice) }))
        .sort((a, b) => compare(a.score, b.score))
      assign(person, best.date, best.choice)
    }
  }

  const isNurse = (p) => p.job === 'nurse'
  const hasNurse = (date, shift) => assignedTo(all, date, shift).some((id) => byId[id] && isNurse(byId[id]))
  // No shift matters more than another, so scarce nurses go first to the day with none yet,
  // then to the weekday, and then the shift, that has had a nurse least often so far.
  const fairness = (date, choice) => {
    const past = Object.keys(all).filter((d) => d < date)
    const covered = (dates, shifts) => dates.reduce((n, d) => n + shifts.filter((s) => hasNurse(d, s)).length, 0)
    return [
      covered([date], ['s1', 's3']),
      covered(past.filter((d) => weekday(d) === weekday(date)), ['s1', 's3']),
      covered(past, [CHOICES[choice].shift]),
    ]
  }

  // Adding this choice leaves nobody extra. While `strict`, it also leaves room in the evening for
  // the people who could still come for the whole day.
  const fits = (date, choice, strict) => {
    const parts = PARTS_OF[choice]
    if (!strict) return parts.some((part) => isShort(date, part))
    if (!parts.every((part) => isShort(date, part))) return false
    if (!parts.includes(EVENING) || parts.includes(MIDDAY)) return true
    const [midday, evening] = [working[date][MIDDAY], working[date][EVENING]]
    const shortDays = midday.filter((id) => !evening.includes(id)).length
    return evening.filter((id) => !midday.includes(id)).length < 1 + shortDays
  }
  // Holds the last place for a nurse wherever there is still none
  const suits = (person, date, choice, limits) =>
    PARTS_OF[choice].filter((part) => isShort(date, part)).every((part) =>
      countOf(date, part, person.job) < limits[person.job] &&
      (isNurse(person) || countOf(date, part, 'nurse') > 0 || working[date][part].length < PARTS[part].need - 1))
  // Someone who could also take a long shift that day keeps the 4-hour one for topping up their week
  const canWait = (person, date, choice) =>
    choice === 's2' && ['s1', 's3'].some((long) => hasPicked(person, date, long, weekly, offDates))

  const fillWeek = (weekDates) => {
    const step = (limits, topUp) => fill(weekDates, (p, date, choice) =>
      (topUp || !canWait(p, date, choice)) && fits(date, choice, true) && suits(p, date, choice, limits))
    // 2. One nurse everywhere.
    fill(weekDates, (p, date, choice) =>
      isNurse(p) && !canWait(p, date, choice) && fits(date, choice, true) &&
      PARTS_OF[choice].some((part) => !countOf(date, part, 'nurse')), fairness)
    // 3. A second nurse where there are enough, then DSPs.
    step({ nurse: 2, dsp: 0 }, false)
    step(JOB_LIMIT, false)
    // 4. The 4-hour shift tops up people who already worked three long ones.
    step(JOB_LIMIT, true)
    // 5. Last resort: a third nurse.
    step({ ...JOB_LIMIT, nurse: TEAM_SIZE }, false)
    step({ ...JOB_LIMIT, nurse: TEAM_SIZE }, true)
  }
  // 6. Hours still short go to anyone who picked a shift covering them, even if it overlaps hours that
  //    already have enough people. The least overlap goes first.
  const overlapHours = (date, choice) => PARTS_OF[choice]
    .filter((part) => !isShort(date, part))
    .reduce((sum, part) => sum + PARTS[part].to - PARTS[part].from, 0)
  const fillShort = (weekDates) => {
    for (const limits of [JOB_LIMIT, { ...JOB_LIMIT, nurse: TEAM_SIZE }]) {
      fill(weekDates, (p, date, choice) => fits(date, choice, false) && suits(p, date, choice, limits),
        (date, choice) => [overlapHours(date, choice)])
    }
  }

  const weeks = [...new Set(dates.map(weekStart))].map((start) => dates.filter((d) => weekStart(d) === start))
  // 7. Once the whole month is filled, the same again for people who wouldn't get their full rest,
  //    then for people who would go into overtime, then for both.
  for (const [tired, over] of [[false, false], [true, false], [false, true], [true, true]]) {
    backToBack = tired
    overtime = over
    weeks.forEach(fillWeek)
    weeks.forEach(fillShort)
  }

  return Object.fromEntries(dates.map((d) => [d, all[d]]))
}

/** Neighbouring days a month's first and last weeks need (hours and rest). */
export const neighbourMonths = (month) => [addDays(`${month}-01`, -1).slice(0, 7), addDays(`${month}-28`, 7).slice(0, 7)]
