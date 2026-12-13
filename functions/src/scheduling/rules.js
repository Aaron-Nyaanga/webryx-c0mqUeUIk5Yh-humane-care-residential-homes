// Scheduling rules shared by the draft generator, the manager screens and the staff portal.
// Dates are 'YYYY-MM-DD' strings and months 'YYYY-MM', so time zones can't shift a day.

export const HOME_ID = 'home1' // One home for now; every schedule record already carries its home.

export const SHIFTS = {
  s1: { id: 's1', name: 'Shift 1', time: '9am–9pm', start: 9, hours: 12 },
  s2: { id: 's2', name: 'Shift 2', time: '5pm–9pm', start: 17, hours: 4 },
  s3: { id: 's3', name: 'Shift 3', time: '9pm–9am', start: 21, hours: 12 },
}
export const SHIFT_IDS = Object.keys(SHIFTS)

/**
 * The shifts people can say they're able to work. The schedule itself only has s1 to s3, so s4 to s6
 * are placed on one of those with their own hours. `from` and `to` count from midnight of the
 * schedule's date. s6 is picked on the morning it happens but belongs to the night that began the
 * day before, so its picked date is `offset` days after its schedule date.
 */
export const CHOICES = {
  s1: { id: 's1', name: 'Day', time: '9am–9pm', shift: 's1', from: 9, to: 21, offset: 0 },
  s2: { id: 's2', name: 'Short Evening', time: '5pm–9pm', shift: 's2', from: 17, to: 21, offset: 0 },
  s3: { id: 's3', name: 'Overnight', time: '9pm–9am', shift: 's3', from: 21, to: 33, offset: 0 },
  s4: { id: 's4', name: 'Short Day', time: '9am–5pm', shift: 's1', from: 9, to: 17, offset: 0 },
  s5: { id: 's5', name: 'Evening', time: '5pm–12am', shift: 's2', from: 17, to: 24, offset: 0 },
  s6: { id: 's6', name: 'Early Morning', time: '12am–9am', shift: 's3', from: 24, to: 33, offset: 1 },
}
export const CHOICE_IDS = Object.keys(CHOICES)
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const JOBS = { nurse: 'Nurse', dsp: 'DSP' }

export const TEAM_SIZE = 3 // Shifts 1 + 2 together, and Shift 3
export const FULL_TIME_HOURS = 40
export const OVERTIME_AFTER = 40
export const MIN_REST_HOURS = 10

// Shifts 1 and 2 share one team of three; Shift 3 has its own.
export const TEAMS = {
  day: { id: 'day', name: 'Day', shifts: ['s1', 's2'], from: 9, to: 21 },
  night: { id: 'night', name: 'Overnight', shifts: ['s3'], from: 21, to: 33 },
}
export const teamOf = (shift) => (shift === 's3' ? TEAMS.night : TEAMS.day)

const toUtc = (date) => new Date(`${date}T00:00:00Z`)
export const addDays = (date, n) => {
  const d = toUtc(date)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const weekday = (date) => toUtc(date).getUTCDay()
export const weekStart = (date) => addDays(date, -weekday(date))
export const addMonths = (month, n) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}
export const datesIn = (month) => {
  const dates = []
  for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) dates.push(d)
  return dates
}
export const currentMonth = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
export const formatMonth = (month) =>
  toUtc(`${month}-01`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const formatDate = (date) =>
  toUtc(date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

export const scheduleId = (month) => `${HOME_ID}_${month}`

/**
 * assignments: { [date]: { s1: [staffId], s2: [...], s3: [...], times: { s3: { [staffId]: { from, to } } } } }
 * `times` holds only people working different hours than the shift. Hours count from midnight at the
 * start of `date`, so 12am to 9am on that date's night shift is { from: 24, to: 33 }.
 */
export const assignedTo = (assignments, date, shift) => assignments[date]?.[shift] ?? []

export const usualTimes = (shift) => ({ from: SHIFTS[shift].start, to: SHIFTS[shift].start + SHIFTS[shift].hours })
export const customTimes = (assignments, date, shift, staffId) => assignments[date]?.times?.[shift]?.[staffId]
export const timesFor = (assignments, date, shift, staffId) =>
  customTimes(assignments, date, shift, staffId) ?? usualTimes(shift)
export const hoursFor = (assignments, date, shift, staffId) => {
  const { from, to } = timesFor(assignments, date, shift, staffId)
  return to - from
}
export const formatHour = (hour) => {
  const h = Math.floor(hour) % 24
  return `${h % 12 || 12}${hour % 1 ? `:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`
}
export const formatTimes = ({ from, to }) => `${formatHour(from)}–${formatHour(to)}`
/** The day someone actually arrives: the next one when a night shift starts after midnight. */
export const startDate = (date, { from }) => (from >= 24 ? addDays(date, 1) : date)

/** Turns clock hours picked for a shift into { from, to }, or an { error } to show. */
export function pickTimes(shift, start, end) {
  if (start === end) return { error: 'Choose different start and end times.' }
  const from = shift === 's3' && start < 12 ? start + 24 : start
  let to = end
  while (to <= from) to += 24
  const usual = usualTimes(shift)
  if (from >= usual.to || to <= usual.from) {
    return { error: `Those hours are outside ${SHIFTS[shift].name}. Add them to the shift closest to those hours.` }
  }
  return { from, to }
}

export function shiftsOf(assignments, staffId) {
  const list = []
  for (const date of Object.keys(assignments).sort()) {
    for (const shift of SHIFT_IDS) {
      if (assignedTo(assignments, date, shift).includes(staffId)) list.push({ date, shift })
    }
  }
  return list
}

export function weekHours(assignments, staffId, date) {
  const start = weekStart(date)
  let hours = 0
  for (let i = 0; i < 7; i++) {
    for (const shift of SHIFT_IDS) {
      if (assignedTo(assignments, addDays(start, i), shift).includes(staffId)) hours += hoursFor(assignments, addDays(start, i), shift, staffId)
    }
  }
  return hours
}

/** Hours between two shifts; negative when they overlap. */
function restBetween(a, b) {
  const startOf = ({ date, from }) => toUtc(date).getTime() / 3600000 + from
  const [first, second] = startOf(a) <= startOf(b) ? [a, b] : [b, a]
  return startOf(second) - (startOf(first) + first.to - first.from)
}

/** True when taking this shift would leave less than `minimum` hours of rest before or after another one; 0 checks only for overlaps. */
export function breaksRest(assignments, staffId, date, shift, times = timesFor(assignments, date, shift, staffId), minimum = MIN_REST_HOURS) {
  for (const near of [addDays(date, -1), date, addDays(date, 1)]) {
    for (const other of SHIFT_IDS) {
      if (near === date && other === shift) continue
      if (!assignedTo(assignments, near, other).includes(staffId)) continue
      if (restBetween({ date, ...times }, { date: near, ...timesFor(assignments, near, other, staffId) }) < minimum) return true
    }
  }
  return false
}

/** Everyone whose hours touch a day, with times counted from its midnight. */
export const workingAround = (assignments, date) =>
  [-1, 0, 1].flatMap((offset) => {
    const day = addDays(date, offset)
    return SHIFT_IDS.flatMap((shift) =>
      assignedTo(assignments, day, shift).map((id) => {
        const { from, to } = timesFor(assignments, day, shift, id)
        return { id, from: from + offset * 24, to: to + offset * 24, custom: Boolean(customTimes(assignments, day, shift, id)) }
      }))
  })

/** A team's hours cut wherever someone starts or leaves, with who is there and how many are needed. */
function coverage(assignments, date, team, jobOf) {
  const people = workingAround(assignments, date).filter((p) => p.from < team.to && p.to > team.from)
  const cuts = [team.from, team.to, ...(team.id === 'day' ? [SHIFTS.s2.start] : []), ...people.flatMap((p) => [p.from, p.to])]
  const edges = [...new Set(cuts)].filter((t) => t >= team.from && t <= team.to).sort((a, b) => a - b)
  const parts = edges.slice(1).map((to, i) => {
    const from = edges[i]
    const ids = [...new Set(people.filter((p) => p.from <= from && p.to >= to).map((p) => p.id))]
    // Two people are enough from 9am to 5pm
    const need = team.id === 'day' && from < SHIFTS.s2.start ? TEAM_SIZE - 1 : TEAM_SIZE
    return { from, to, count: ids.length, short: need - ids.length, noNurse: !ids.some((id) => jobOf(id) === 'nurse') }
  })
  return { parts, custom: people.some((p) => p.custom) }
}

/**
 * The gaps to fill on one day: [{ shift, from, to, job, partial }]. Each is one person's worth of
 * hours; `partial` means it isn't the whole shift. A gap asks for a nurse while none is there.
 */
export function openGaps(assignments, date, jobOf = () => undefined) {
  return Object.values(TEAMS).flatMap((team) => {
    const parts = coverage(assignments, date, team, jobOf).parts.map((p) => ({ ...p }))
    const gaps = []
    for (;;) {
      const first = parts.findIndex((p) => p.short > 0)
      if (first < 0) return gaps
      let last = first
      while (parts[last + 1]?.short > 0) last++
      const run = parts.slice(first, last + 1)
      const job = run.some((p) => p.noNurse) ? 'nurse' : 'dsp'
      for (const part of run) {
        part.short--
        if (job === 'nurse') part.noNurse = false
      }
      const { from } = run[0]
      const { to } = run.at(-1)
      const shift = team.id === 'night' ? 's3' : from >= SHIFTS.s2.start ? 's2' : 's1'
      const usual = usualTimes(shift)
      gaps.push({ shift, from, to, job, partial: from !== usual.from || to !== usual.to })
    }
  })
}

/** Joins neighbouring hours: "9pm–12am", or nothing when it is the team's whole shift. */
function describeHours(list, team) {
  const spans = []
  for (const { from, to } of list) {
    if (spans.at(-1)?.to === from) spans.at(-1).to = to
    else spans.push({ from, to })
  }
  if (spans.length === 1 && spans[0].from === team.from && spans[0].to === team.to) return ''
  return ` ${spans.map(formatTimes).join(' and ')}`
}

/** A blank limit means no personal limit, so 40 hours; drafts go past that only when nobody else can work. */
export const maxHoursOf = (person) => Number(person.maxHours) || FULL_TIME_HOURS

const pickedOn = (picks, date) => picks?.[date] ?? picks?.[weekday(date)] ?? []

/** True when one of CHOICES is guaranteed to someone on a schedule date. */
export const isGuaranteed = (person, date, choice) =>
  pickedOn(person.guaranteed, addDays(date, CHOICES[choice].offset)).includes(choice)

/** True when someone picks their dates for that month. A month confirmed on a usual week keeps it. */
export const picksDates = (usual, monthly) => Boolean(monthly ? monthly.dates : usual?.varies)

/**
 * The shifts someone can work in a month: by weekday ({ '0': ['s1'] }) for a usual week, or by date
 * ({ '2027-02-05': ['s1'] }) when their weeks vary. What they picked replaces their guaranteed
 * shifts, which then only decide who is placed first. Until they pick, guaranteed shifts count.
 */
export function shiftsFor(person, usual, monthly) {
  const guaranteed = person.guaranteed ?? {}
  if (picksDates(usual, monthly)) return monthly?.dates ?? guaranteed
  const weekly = usual?.weekly ?? {}
  if (usual?.varies === false) return weekly
  // Weeks saved before `varies` existed left guaranteed shifts out, so add them
  return Object.fromEntries(DAYS.map((_, day) => [day, [...new Set([...(weekly[day] ?? []), ...(guaranteed[day] ?? [])])].sort()]))
}

/** `shiftsFor`, plus the next month's first day, whose 12am shift is on this month's last night. */
export const shiftsThrough = (person, usual, monthly, month, nextMonthly) => {
  const first = `${addMonths(month, 1)}-01`
  return { ...shiftsFor(person, usual, monthly), [first]: pickedOn(shiftsFor(person, usual, nextMonthly), first) }
}

/** True when someone said they can work one of CHOICES on a schedule date. A date marked off always wins. */
export function hasPicked(person, date, choice, weekly, offDates) {
  const day = addDays(date, CHOICES[choice].offset)
  return !(offDates[person.id] ?? []).includes(day) && pickedOn(weekly[person.id], day).includes(choice)
}

/**
 * True when someone can work these hours of a shift: they picked that shift, or one of the choices
 * with its own hours that covers them. `weekly` holds each person's `shiftsFor`.
 */
export function isAvailable(person, date, shift, weekly, offDates, times = usualTimes(shift)) {
  if ((offDates[person.id] ?? []).includes(startDate(date, times))) return false
  return CHOICE_IDS.some((id) =>
    (id === shift || (!SHIFTS[id] && CHOICES[id].from <= times.from && CHOICES[id].to >= times.to))
    && hasPicked(person, date, id, weekly, offDates))
}

/** The hours someone picked for a shift when they aren't free for all of it, if any. */
export function pickedTimes(person, date, shift, weekly, offDates) {
  if (hasPicked(person, date, shift, weekly, offDates)) return undefined
  const id = CHOICE_IDS.find((c) => !SHIFTS[c] && CHOICES[c].shift === shift && hasPicked(person, date, c, weekly, offDates))
  return id && { from: CHOICES[id].from, to: CHOICES[id].to }
}

/**
 * Everything a manager should look at before approving.
 * `assignments` may include neighbouring months so weeks and rest are counted across them.
 */
export function findProblems({ month, assignments, staff, weekly, offDates }) {
  const problems = []
  const byId = Object.fromEntries(staff.map((p) => [p.id, p]))
  const add = (type, date, message, extra = {}) => problems.push({ type, date, message, ...extra })

  for (const date of datesIn(month)) {
    for (const team of Object.values(TEAMS)) {
      const ids = team.shifts.flatMap((s) => assignedTo(assignments, date, s))
      const nurses = ids.filter((id) => byId[id]?.job === 'nurse').length
      // A Shift 2 nurse isn't there from 9am to 5pm, so the nurse must be on the long shift.
      const longShift = assignedTo(assignments, date, team.shifts[0])
      const open = TEAM_SIZE - ids.length
      const extra = { team: team.id }
      const { parts, custom } = coverage(assignments, date, team, (id) => byId[id]?.job)
      // Several people on Shift 2 can be right when Shift 1 is short
      const extraEvening = team.id === 'day' && longShift.length < TEAM_SIZE - 1 && ids.length - longShift.length > 1
      if (custom || extraEvening) {
        // Counting people isn't enough once someone works different hours, so look at each hour
        const noNurse = parts.filter((p) => p.noNurse)
        const others = openGaps(assignments, date, (id) => byId[id]?.job)
          .filter((gap) => teamOf(gap.shift) === team && gap.job !== 'nurse')
        const needs = [
          ...(noNurse.length ? [`a nurse${describeHours(noNurse, team)}`] : []),
          ...others.map((gap) => `1 more person${describeHours([gap], team)}`),
        ]
        if (needs.length) add(noNurse.length ? 'nurse' : 'open', date, `${team.name}: needs ${needs.join(' and ')}`, extra)
        if (parts.every((p) => p.count > TEAM_SIZE)) add('extra', date, `${team.name}: more people than needed`, extra)
        if (ids.length >= TEAM_SIZE && nurses === ids.length) add('allNurses', date, `${team.name}: all nurses (last resort)`, extra)
        continue
      }
      // One message per team, so a single gap isn't reported three ways
      if (!longShift.some((id) => byId[id]?.job === 'nurse')) {
        let message = 'no nurse'
        if (open > 0) message = open > 1 ? `needs a nurse and ${open - 1} more` : 'needs a nurse'
        else if (nurses) message = 'no nurse from 9am to 5pm'
        add('nurse', date, `${team.name}: ${message}`, extra)
      } else if (open > 0) {
        add('open', date, `${team.name}: ${open} open ${open === 1 ? 'spot' : 'spots'}`, extra)
      } else if (team.id === 'day' && longShift.length < 2) {
        add('cover', date, 'Day: only 1 person from 9am to 5pm', extra)
      }
      if (open < 0) add('extra', date, `${team.name}: ${-open} more than needed`, extra)
      if (ids.length >= TEAM_SIZE && nurses === ids.length) add('allNurses', date, `${team.name}: all nurses (last resort)`, extra)
    }

    for (const shift of SHIFT_IDS) {
      for (const id of assignedTo(assignments, date, shift)) {
        const person = byId[id]
        const label = SHIFTS[shift].name
        if (!person || person.active === false) {
          add('inactive', date, `${label}: ${person?.name ?? 'Someone'} is no longer active`, { staffId: id, team: teamOf(shift).id })
          continue
        }
        if (!isAvailable(person, date, shift, weekly, offDates, timesFor(assignments, date, shift, id))) {
          add('unavailable', date, `${person.name} isn't available for ${label}`, { staffId: id, team: teamOf(shift).id })
        }
        if (breaksRest(assignments, id, date, shift)) {
          add('rest', date, `${person.name}: less than ${MIN_REST_HOURS} hours of rest around ${label}`, { staffId: id, team: teamOf(shift).id })
        }
      }
    }
  }

  const weeks = [...new Set(datesIn(month).map(weekStart))]
  for (const week of weeks) {
    for (const person of staff) {
      const hours = weekHours(assignments, person.id, week)
      if (hours > OVERTIME_AFTER) {
        add('overtime', week, `${person.name}: ${hours} hours, ${hours - OVERTIME_AFTER} overtime (week of ${formatDate(week)})`, { staffId: person.id })
      } else if (hours > maxHoursOf(person)) {
        add('limit', week, `${person.name}: ${hours} hours, over their ${maxHoursOf(person)}-hour limit (week of ${formatDate(week)})`, { staffId: person.id })
      }
    }
  }
  return problems
}

/** Spots staff can ask for in a month, one per shift: [{ date, shift, from, to, partial }]. */
export const openSpots = (month, assignments) =>
  datesIn(month).flatMap((date) => {
    const gaps = openGaps(assignments, date)
    return SHIFT_IDS.flatMap((shift) => {
      const gap = gaps.find((g) => g.shift === shift)
      return gap ? [{ date, shift, from: gap.from, to: gap.to, partial: gap.partial }] : []
    })
  })
