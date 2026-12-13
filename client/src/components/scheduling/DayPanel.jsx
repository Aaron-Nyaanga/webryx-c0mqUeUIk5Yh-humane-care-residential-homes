import { useState } from 'react'
import {
  JOBS, SHIFTS, SHIFT_IDS, TEAM_SIZE, assignedTo, formatDate, maxHoursOf, teamOf,
} from '../../scheduling/rules'
import { candidatesFor } from '../../scheduling/suggest'
import { cardClass, inputClass, matchesSearch } from './ui'

const SUGGESTIONS = 3

function Candidate({ candidate, shift, date, onAdd }) {
  const { person, hours, reasons } = candidate
  return (
    <li className="flex items-center justify-between gap-2 py-1.5">
      <span className="text-gray-800">
        {person.name} <span className="text-gray-500">({JOBS[person.job]})</span>
        <span className={`block text-xs ${reasons.length ? 'text-red-700' : 'text-gray-500'}`}>
          {reasons.length ? reasons.join(', ') : `${hours} of ${maxHoursOf(person)} hours that week`}
        </span>
      </span>
      <button
        type="button"
        aria-label={`Add ${person.name} to ${SHIFTS[shift].name} on ${formatDate(date)}`}
        onClick={onAdd}
        className="shrink-0 border border-[#387A74] text-[#387A74] hover:bg-[#387A74] hover:text-white rounded-md px-3 py-1 text-xs font-semibold"
      >
        Add
      </button>
    </li>
  )
}

/** Everyone who could be added, with a search box and its own scrolling. */
function FindStaff({ label, candidates, shift, date, onAdd }) {
  const [search, setSearch] = useState('')
  const found = candidates.filter((c) => matchesSearch(c.person, search))
  return (
    <details>
      <summary className="cursor-pointer text-xs text-gray-600 py-1">{label} ({candidates.length})</summary>
      <input
        type="search"
        placeholder="Search by name or job"
        aria-label={`Search staff for ${SHIFTS[shift].name}`}
        className={`${inputClass} my-1`}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <ul className="max-h-64 overflow-y-auto pr-1 divide-y divide-gray-100">
        {found.map((c) => <Candidate key={c.person.id} candidate={c} shift={shift} date={date} onAdd={() => onAdd(c.person)} />)}
      </ul>
      {!found.length && <p className="text-gray-500 py-2">Nobody else matches that.</p>}
    </details>
  )
}

/** One day's team, with suggestions for anything still open. */
export default function DayPanel({ date, context, problems, onChange }) {
  const byId = Object.fromEntries(context.staff.map((p) => [p.id, p]))
  return (
    <section className={cardClass} aria-label={`Edit ${formatDate(date)}`}>
      <h3 className="font-semibold text-gray-800">{formatDate(date)}</h3>
      {problems.length ? (
        <ul className="mt-1 text-sm text-red-700">{problems.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
      ) : (
        <p className="mt-1 text-sm text-green-800">Everything is covered.</p>
      )}

      {SHIFT_IDS.map((shift) => {
        const ids = assignedTo(context.assignments, date, shift)
        const team = teamOf(shift).shifts.flatMap((s) => assignedTo(context.assignments, date, s))
        const { best, others } = candidatesFor(context, date, shift)
        // Shift 2 is one person; Shift 1 is two, or three when nobody covers Shift 2
        const hasRoom = team.length < TEAM_SIZE && (shift !== 's2' || !ids.length)
        const everyone = [...best, ...others]
        const add = (person) => onChange(shift, [...ids, person.id])
        return (
          <div key={shift} className="border-t border-gray-200 mt-4 pt-3 text-sm" data-shift={shift}>
            <h4 className="font-semibold text-gray-800">
              {SHIFTS[shift].name} <span className="font-normal text-gray-500">{SHIFTS[shift].time}</span>
            </h4>
            {!ids.length && <p className="text-gray-500 py-1">Nobody yet</p>}
            <ul className="space-y-1 my-2">
              {ids.map((id) => {
                const name = byId[id]?.name ?? 'Unknown'
                return (
                  <li
                    key={id}
                    className={`flex items-center justify-between rounded-md pl-2 ${
                      byId[id]?.job === 'nurse' ? 'bg-[#387A74] text-white' : 'bg-gray-100 text-gray-800'
                    }`}
                  >
                    <span>{name}{byId[id] && ` (${JOBS[byId[id].job]})`}</span>
                    <button
                      type="button"
                      className="px-3 py-1.5 text-base leading-none"
                      aria-label={`Remove ${name} from ${SHIFTS[shift].name} on ${formatDate(date)}`}
                      onClick={() => onChange(shift, ids.filter((other) => other !== id))}
                    >
                      ×
                    </button>
                  </li>
                )
              })}
            </ul>
            {hasRoom && (
              <>
                <p className="text-xs font-semibold text-gray-500 mt-2">
                  {best.length ? 'Best fits' : 'Nobody fits without breaking a rule'}
                </p>
                <ul>
                  {best.slice(0, SUGGESTIONS).map((c) => (
                    <Candidate key={c.person.id} candidate={c} shift={shift} date={date} onAdd={() => add(c.person)} />
                  ))}
                </ul>
              </>
            )}
            {everyone.length > 0 && (
              <FindStaff
                label={hasRoom ? 'Find someone' : 'Add someone anyway'}
                candidates={everyone}
                shift={shift}
                date={date}
                onAdd={add}
              />
            )}
          </div>
        )
      })}
    </section>
  )
}
