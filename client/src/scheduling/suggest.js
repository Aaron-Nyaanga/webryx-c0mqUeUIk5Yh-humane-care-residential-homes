import {
  FULL_TIME_HOURS, OVERTIME_AFTER, SHIFT_IDS, TEAM_SIZE,
  assignedTo, breaksRest, isAvailable, maxHoursOf, openGaps, usualTimes, weekHours, workingAround,
} from './rules'

/** Why someone is a poor fit for a shift, or for only the hours in `times`. Managers can still choose them. */
export function reasonsAgainst({ assignments, staff, weekly, offDates, callOuts = [] }, person, date, shift, times = usualTimes(shift)) {
  const reasons = []
  if (callOuts.some((c) => c.staffId === person.id && c.date === date)) reasons.push('called out that day')
  if (SHIFT_IDS.some((s) => s !== shift && assignedTo(assignments, date, s).includes(person.id))) {
    reasons.push('already working that day')
  } else if (breaksRest(assignments, person.id, date, shift, times)) {
    reasons.push('not enough rest')
  }
  if (!isAvailable(person, date, shift, weekly, offDates)) reasons.push('not available')

  const hours = weekHours(assignments, person.id, date) + times.to - times.from
  if (hours > OVERTIME_AFTER) reasons.push(`overtime: ${hours} hours`)
  else if (hours > maxHoursOf(person)) reasons.push(`over their limit: ${hours} hours`)

  const dsps = workingAround(assignments, date).filter((w) =>
    w.from < times.to && w.to > times.from && staff.find((p) => p.id === w.id)?.job === 'dsp')
  // The most DSPs there at once is always reached when one of them starts
  const together = [times.from, ...dsps.map((w) => w.from)]
    .map((t) => (t < times.from ? 0 : dsps.filter((w) => w.from <= t && w.to > t).length))
  if (person.job === 'dsp' && Math.max(...together) >= TEAM_SIZE - 1) reasons.push('would make 3 DSPs, no nurse')
  return reasons
}

/**
 * Everyone who could be added to a shift: good fits ranked best first, then the rest with reasons.
 * `gap` is what they would fill, when only part of the shift is open.
 */
export function candidatesFor(context, date, shift) {
  const { assignments, staff } = context
  const current = assignedTo(assignments, date, shift)
  const jobOf = (id) => staff.find((p) => p.id === id)?.job
  const gap = openGaps(assignments, date, jobOf).find((g) => g.shift === shift)
  const needsNurse = gap?.job === 'nurse'

  const list = staff
    .filter((p) => p.active !== false && !current.includes(p.id))
    .map((person) => ({
      person,
      hours: weekHours(assignments, person.id, date),
      reasons: reasonsAgainst(context, person, date, shift, gap ?? usualTimes(shift)),
    }))
  const score = ({ person, hours }) => [
    needsNurse && person.job !== 'nurse' ? 1 : 0,
    person.employment === 'full' && hours < FULL_TIME_HOURS ? 0 : 1,
    hours / maxHoursOf(person),
  ]
  const byScore = (a, b) => {
    const x = score(a)
    const y = score(b)
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.person.name.localeCompare(b.person.name)
  }
  return {
    gap,
    best: list.filter((c) => !c.reasons.length).sort(byScore),
    others: list
      .filter((c) => c.reasons.length)
      .sort((a, b) => a.reasons.length - b.reasons.length || a.person.name.localeCompare(b.person.name)),
  }
}
