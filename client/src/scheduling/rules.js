// Scheduling rules shared by the draft generator, the manager screens and the staff portal.
// Dates are 'YYYY-MM-DD' strings and months 'YYYY-MM', so time zones can't shift a day.

export const HOME_ID = 'home1' // One home for now; every schedule record already carries its home.

export const SHIFTS = {
  s1: { id: 's1', name: 'Shift 1', time: '9am–9pm', start: 9, hours: 12 },
  s2: { id: 's2', name: 'Shift 2', time: '5pm–9pm', start: 17, hours: 4 },
  s3: { id: 's3', name: 'Shift 3', time: '9pm–9am', start: 21, hours: 12 },
}
export const SHIFT_IDS = Object.keys(SHIFTS)
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const JOBS = { nurse: 'Nurse', dsp: 'DSP' }

export const TEAM_SIZE = 3 // Shifts 1 + 2 together, and Shift 3
export const FULL_TIME_HOURS = 40
export const OVERTIME_AFTER = 40
export const MIN_REST_HOURS = 10

// Shifts 1 and 2 share one team of three; Shift 3 has its own.
export const TEAMS = {
  day: { id: 'day', name: 'Day', shifts: ['s1', 's2'] },
  night: { id: 'night', name: 'Night', shifts: ['s3'] },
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

/** assignments: { [date]: { s1: [staffId], s2: [...], s3: [...] } } */
export const assignedTo = (assignments, date, shift) => assignments[date]?.[shift] ?? []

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
      if (assignedTo(assignments, addDays(start, i), shift).includes(staffId)) hours += SHIFTS[shift].hours
    }
  }
  return hours
}

/** Hours between two shifts; negative when they overlap. */
function restBetween(a, b) {
  const startOf = ({ date, shift }) => toUtc(date).getTime() / 3600000 + SHIFTS[shift].start
  const [first, second] = startOf(a) <= startOf(b) ? [a, b] : [b, a]
  return startOf(second) - (startOf(first) + SHIFTS[first.shift].hours)
}

/** True when taking this shift would leave too little rest before or after another one. */
export function breaksRest(assignments, staffId, date, shift) {
  for (const near of [addDays(date, -1), date, addDays(date, 1)]) {
    for (const other of SHIFT_IDS) {
      if (near === date && other === shift) continue
      if (!assignedTo(assignments, near, other).includes(staffId)) continue
      if (restBetween({ date, shift }, { date: near, shift: other }) < MIN_REST_HOURS) return true
    }
  }
  return false
}

/** A blank limit means no personal limit; drafts still stop at 40 hours. */
export const maxHoursOf = (person) => Number(person.maxHours) || FULL_TIME_HOURS

export const isGuaranteed = (person, date, shift) =>
  (person.guaranteed?.[weekday(date)] ?? []).includes(shift)

/** Guaranteed shifts count as available; a date marked off always wins. */
export function isAvailable(person, date, shift, weekly, offDates) {
  if ((offDates[person.id] ?? []).includes(date)) return false
  return isGuaranteed(person, date, shift) || (weekly[person.id]?.[weekday(date)] ?? []).includes(shift)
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
        if (!isAvailable(person, date, shift, weekly, offDates)) {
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

/** Spots staff can ask for in a published month. */
export function openSpots(month, assignments) {
  const spots = []
  for (const date of datesIn(month)) {
    const s1 = assignedTo(assignments, date, 's1').length
    const day = s1 + assignedTo(assignments, date, 's2').length
    if (s1 < 2 && day < TEAM_SIZE) spots.push({ date, shift: 's1' })
    if (day < TEAM_SIZE && !assignedTo(assignments, date, 's2').length) spots.push({ date, shift: 's2' })
    if (assignedTo(assignments, date, 's3').length < TEAM_SIZE) spots.push({ date, shift: 's3' })
  }
  return spots
}
