// Helpers for showing a posted schedule: short names, row order and open spots.
import { JOBS, SHIFTS, SHIFT_IDS, TEAM_SIZE, assignedTo, shiftsOf } from './rules'

/** How each shift looks in the by-person view and the image. Letters, so it never relies on color alone. */
export const SHIFT_STYLE = {
  s1: { letter: 'D', name: 'Day', time: SHIFTS.s1.time, background: '#FDE9B8', color: '#5C3D00' },
  s2: { letter: 'E', name: 'Evening', time: SHIFTS.s2.time, background: '#CDE8E5', color: '#1F4F4A' },
  s3: { letter: 'N', name: 'Night', time: SHIFTS.s3.time, background: '#3B4A73', color: '#FFFFFF' },
}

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

/**
 * Who each open spot needs, by shift: { s1: ['nurse', 'dsp'], s2: [], s3: ['dsp'] }. Each gap is counted once.
 * The nurse belongs on the long shift; if that one is full without a nurse, the open Shift 2 spot needs one.
 */
export function openNeeds({ people, assignments }, date) {
  const on = (shift) => assignedTo(assignments, date, shift)
  const hasNurse = (ids) => ids.some((id) => people?.[id]?.job === 'nurse')
  const spots = (count, nurse) => Array.from({ length: count }, (_, i) => (nurse && i === 0 ? 'nurse' : 'dsp'))
  const day = Math.max(0, TEAM_SIZE - on('s1').length - on('s2').length)
  const s1 = Math.min(day, Math.max(0, 2 - on('s1').length))
  return {
    s1: spots(s1, !hasNurse(on('s1'))),
    s2: spots(day - s1, !s1 && !hasNurse([...on('s1'), ...on('s2')])),
    s3: spots(Math.max(0, TEAM_SIZE - on('s3').length), !hasNurse(on('s3'))),
  }
}

/** "Nurse needed", "2 DSPs needed": one label per job. */
export const needLabels = (needs) =>
  Object.keys(JOBS).flatMap((job) => {
    const n = needs.filter((need) => need === job).length
    return n ? [n > 1 ? `${n} ${JOBS[job]}s needed` : `${JOBS[job]} needed`] : []
  })

/** Open spots for one job across a whole day. */
export const needCount = (published, date, job) =>
  Object.values(openNeeds(published, date)).flat().filter((need) => need === job).length

export const hoursOf = (assignments, id) =>
  shiftsOf(assignments, id).reduce((sum, s) => sum + SHIFTS[s.shift].hours, 0)

export const shiftOn = (assignments, date, id) =>
  SHIFT_IDS.filter((s) => assignedTo(assignments, date, s).includes(id))
