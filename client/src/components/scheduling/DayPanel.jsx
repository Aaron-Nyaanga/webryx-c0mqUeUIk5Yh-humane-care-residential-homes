import { useState } from 'react'
import {
  JOBS, OVERTIME_AFTER, SHIFTS, SHIFT_IDS, assignedTo, customTimes, formatDate, formatTimes, maxHoursOf, startDate, timesFor, usualTimes, weekHours,
} from '../../scheduling/rules'
import { candidatesFor } from '../../scheduling/suggest'
import TimesEditor from './TimesEditor'
import { PhoneLink, cardClass, inputClass, matchesSearch } from './ui'

const SUGGESTIONS = 3
const sameTimes = (a, b) => a.from === b.from && a.to === b.to

function Candidate({ candidate, shift, date, onAdd }) {
  const { person, hours, reasons, times } = candidate
  const isPart = !sameTimes(times, usualTimes(shift))
  return (
    <li className="flex items-center justify-between gap-2 py-1.5">
      <span className="text-gray-800">
        {person.name} <span className="text-gray-500">({JOBS[person.job]})</span>
        <span className={`block text-xs ${reasons.length ? 'text-red-700' : 'text-gray-500'}`}>
          {reasons.length ? reasons.join(', ') : `${hours} of ${maxHoursOf(person)} hours that week`}
          {isPart && `, ${formatTimes(times)}`}
        </span>
        {person.phone && <PhoneLink phone={person.phone} className="block text-xs text-[#387A74] underline" />}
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
        {found.map((c) => <Candidate key={c.person.id} candidate={c} shift={shift} date={date} onAdd={() => onAdd(c)} />)}
      </ul>
      {!found.length && <p className="text-gray-500 py-2">Nobody else matches that.</p>}
    </details>
  )
}

const linkClass = 'text-xs font-semibold underline py-1 disabled:opacity-60'

/**
 * One day's team, with suggestions for anything still open.
 * `onChange(shift, ids, times)` saves a shift; `canCallOut(shift, id)` is true once staff can see that shift.
 */
export default function DayPanel({ date, context, problems, busy, onChange, canCallOut, onCallOut, onUndoCallOut }) {
  const [editing, setEditing] = useState(null)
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
        const times = context.assignments[date]?.times?.[shift] ?? {}
        const { gap, best, others } = candidatesFor(context, date, shift)
        const callOuts = context.callOuts.filter((c) => c.date === date && c.shift === shift)
        const everyone = [...best, ...others]
        // Someone filling part of a shift, or who picked only part of it, gets only those hours
        const add = ({ person: { id }, times: own }) =>
          onChange(shift, [...ids, id], sameTimes(own, usualTimes(shift)) ? times : { ...times, [id]: { from: own.from, to: own.to } })
        const setTimes = (id, picked) => {
          const { [id]: _, ...rest } = times
          onChange(shift, ids, picked ? { ...rest, [id]: picked } : rest)
          setEditing(null)
        }
        return (
          <div key={shift} className="border-t border-gray-200 mt-4 pt-3 text-sm" data-shift={shift}>
            <h4 className="font-semibold text-gray-800">
              {SHIFTS[shift].name} <span className="font-normal text-gray-500">{SHIFTS[shift].time}</span>
            </h4>
            {!ids.length && <p className="text-gray-500 py-1">Nobody yet</p>}
            <ul className="space-y-1 my-2">
              {ids.map((id) => {
                const name = byId[id]?.name ?? 'Unknown'
                const own = timesFor(context.assignments, date, shift, id)
                const key = `${shift}/${id}`
                const week = weekHours(context.assignments, id, date)
                return (
                  <li key={id}>
                    <div className={`rounded-md pl-2 ${byId[id]?.job === 'nurse' ? 'bg-[#387A74] text-white' : 'bg-gray-100 text-gray-800'}`}>
                      <div className="flex items-center justify-between">
                        <span>{name}{byId[id] && ` (${JOBS[byId[id].job]})`}</span>
                        <button
                          type="button"
                          className="px-3 py-1.5 text-base leading-none"
                          aria-label={`Remove ${name} from ${SHIFTS[shift].name} on ${formatDate(date)}`}
                          onClick={() => onChange(shift, ids.filter((other) => other !== id), times)}
                        >
                          ×
                        </button>
                      </div>
                      {customTimes(context.assignments, date, shift, id) && (
                        <p className="text-xs font-semibold">
                          {formatTimes(own)}{own.from >= 24 && `, starts ${formatDate(startDate(date, own))}`}
                        </p>
                      )}
                      {week > OVERTIME_AFTER && (
                        <p className="w-fit rounded bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-800">Overtime: {week} hours this week</p>
                      )}
                      <div className="flex gap-4">
                        <button type="button" className={linkClass} aria-label={`Change hours for ${name}`} onClick={() => setEditing(editing === key ? null : key)}>
                          Change hours
                        </button>
                        {canCallOut(shift, id) && (
                          <button type="button" className={linkClass} disabled={busy} aria-label={`${name} called out`} onClick={() => onCallOut(shift, id)}>
                            Called out
                          </button>
                        )}
                      </div>
                    </div>
                    {editing === key && (
                      <TimesEditor name={name} date={date} shift={shift} times={own} onSave={(picked) => setTimes(id, picked)} onClose={() => setEditing(null)} />
                    )}
                  </li>
                )
              })}
              {callOuts.map((c) => (
                <li key={c.staffId} className="flex items-center justify-between rounded-md border border-dashed border-red-700 text-red-700 px-2 py-1">
                  <span>{byId[c.staffId]?.name ?? 'Unknown'} called out</span>
                  <button type="button" className={linkClass} disabled={busy} aria-label={`Undo call-out for ${byId[c.staffId]?.name}`} onClick={() => onUndoCallOut(c)}>Undo</button>
                </li>
              ))}
            </ul>
            {gap && (
              <>
                <p className="text-xs font-semibold text-gray-500 mt-2">
                  {best.length ? 'Best fits' : 'Nobody fits without breaking a rule'}{gap.partial && ` for ${formatTimes(gap)}`}
                </p>
                <ul>
                  {best.slice(0, SUGGESTIONS).map((c) => (
                    <Candidate key={c.person.id} candidate={c} shift={shift} date={date} onAdd={() => add(c)} />
                  ))}
                </ul>
              </>
            )}
            {everyone.length > 0 && (
              <FindStaff
                label={gap ? 'Find someone' : 'Add someone anyway'}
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
