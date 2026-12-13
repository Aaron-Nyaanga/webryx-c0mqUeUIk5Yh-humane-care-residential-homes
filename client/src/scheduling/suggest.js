import {
  FULL_TIME_HOURS, OVERTIME_AFTER, SHIFTS, SHIFT_IDS, TEAM_SIZE,
  assignedTo, breaksRest, isAvailable, maxHoursOf, teamOf, weekHours,
} from './rules'

/** Why someone is a poor fit for a shift. Managers can still choose them. */
export function reasonsAgainst({ assignments, staff, weekly, offDates }, person, date, shift) {
  const reasons = []
  if (SHIFT_IDS.some((s) => s !== shift && assignedTo(assignments, date, s).includes(person.id))) {
    reasons.push('already working that day')
  } else if (breaksRest(assignments, person.id, date, shift)) {
    reasons.push('not enough rest')
  }
  if (!isAvailable(person, date, shift, weekly, offDates)) reasons.push('not available')

  const hours = weekHours(assignments, person.id, date) + SHIFTS[shift].hours
  if (hours > OVERTIME_AFTER) reasons.push(`overtime: ${hours} hours`)
  else if (hours > maxHoursOf(person)) reasons.push(`over their limit: ${hours} hours`)

  const team = teamOf(shift).shifts.flatMap((s) => assignedTo(assignments, date, s))
  const dsps = team.filter((id) => staff.find((p) => p.id === id)?.job === 'dsp').length
  if (person.job === 'dsp' && dsps >= TEAM_SIZE - 1) reasons.push('would make 3 DSPs, no nurse')
  return reasons
}

/** Everyone who could be added to a shift: good fits ranked best first, then the rest with reasons. */
export function candidatesFor(context, date, shift) {
  const { assignments, staff } = context
  const current = assignedTo(assignments, date, shift)
  const jobOf = (id) => staff.find((p) => p.id === id)?.job
  // A Shift 2 nurse leaves 9am to 5pm uncovered, so only the long shifts call for one
  const needsNurse = shift !== 's2' && !current.some((id) => jobOf(id) === 'nurse')

  const list = staff
    .filter((p) => p.active !== false && !current.includes(p.id))
    .map((person) => ({
      person,
      hours: weekHours(assignments, person.id, date),
      reasons: reasonsAgainst(context, person, date, shift),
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
    best: list.filter((c) => !c.reasons.length).sort(byScore),
    others: list
      .filter((c) => c.reasons.length)
      .sort((a, b) => a.reasons.length - b.reasons.length || a.person.name.localeCompare(b.person.name)),
  }
}
