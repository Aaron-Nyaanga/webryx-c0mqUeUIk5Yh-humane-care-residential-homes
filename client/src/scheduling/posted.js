// Helpers for showing a posted schedule: short names, row order and open spots.
import { CHOICES, JOBS, SHIFTS, SHIFT_IDS, assignedTo, formatHour, formatTimes, hoursFor, openGaps, shiftsOf } from './rules'

/** How each shift looks in the by-person view and the image. Letters, so it never relies on color alone. */
export const SHIFT_STYLE = {
  s1: { letter: 'D', name: CHOICES.s1.name, time: SHIFTS.s1.time, background: '#FDE9B8', color: '#5C3D00' },
  s2: { letter: 'E', name: CHOICES.s2.name, time: SHIFTS.s2.time, background: '#CDE8E5', color: '#1F4F4A' },
  s3: { letter: 'N', name: CHOICES.s3.name, time: SHIFTS.s3.time, background: '#3B4A73', color: '#FFFFFF' },
}

/** What staff call a shift with these hours: 5pm to 12am is an Evening, 5pm to 9pm a Short Evening. */
export const shiftName = (shift, times) =>
  (Object.values(CHOICES).find((c) => c.shift === shift && c.from === times?.from && c.to === times?.to) ?? CHOICES[shift]).name

const shorten = (name) => {
  const words = name.trim().split(/\s+/)
  return words.length > 1 ? `${words[0]} ${words.at(-1)[0].toUpperCase()}.` : name
}

/** People on a posted schedule, most hours that month first, then by name. Full names only where short ones would clash. */
export function rosterOf({ people, assignments }) {
  const list = Object.entries(people ?? {}).map(([id, p]) => ({ id, ...p, short: shorten(p.name) }))
  return list
    .map((p) => ({ ...p, short: list.some((o) => o.id !== p.id && o.short === p.short) ? p.name : p.short }))
    .filter((p) => shiftsOf(assignments, p.id).length)
    .sort((a, b) => hoursOf(assignments, b.id) - hoursOf(assignments, a.id) || a.name.localeCompare(b.name))
}

/** What is still open on one day, by shift: { s1: [gap], s2: [], s3: [gap, gap] }. See openGaps. */
export function openNeeds({ people, assignments }, date) {
  const gaps = openGaps(assignments, date, (id) => people?.[id]?.job)
  return Object.fromEntries(SHIFT_IDS.map((shift) => [shift, gaps.filter((gap) => gap.shift === shift)]))
}

/** "Nurse needed", "2 DSPs needed", "DSP needed 9pm–12am": one label per job and time. */
export function needLabels(gaps) {
  const counts = new Map()
  for (const job of Object.keys(JOBS)) {
    for (const gap of gaps.filter((g) => g.job === job)) {
      const key = `${job}/${gap.partial ? ` ${formatTimes(gap)}` : ''}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  return [...counts].map(([key, n]) => {
    const [job, when] = key.split('/')
    return `${n > 1 ? `${n} ${JOBS[job]}s` : JOBS[job]} needed${when}`
  })
}

/** Open spots for one job across a whole day. */
export const needCount = (published, date, job) =>
  Object.values(openNeeds(published, date)).flat().filter((gap) => gap.job === job).length

export const hoursOf = (assignments, id) =>
  shiftsOf(assignments, id).reduce((sum, s) => sum + hoursFor(assignments, s.date, s.shift, id), 0)

/** What a calendar box says: the shift's letter, or "9–5" for someone working different hours. */
export const boxLabel = (shift, times) =>
  times ? [times.from, times.to].map((hour) => formatHour(hour).slice(0, -2)).join('–') : SHIFT_STYLE[shift].letter

/** Every kind of shift for the key, with the ones that share a color side by side. */
export const SHIFT_KEY = SHIFT_IDS.flatMap((shift) => Object.values(CHOICES).filter((c) => c.shift === shift))
  .map(({ id, shift, name, time, from, to }) => ({ id, shift, name, time, times: id === shift ? undefined : { from, to } }))

export const shiftOn = (assignments, date, id) =>
  SHIFT_IDS.filter((s) => assignedTo(assignments, date, s).includes(id))
