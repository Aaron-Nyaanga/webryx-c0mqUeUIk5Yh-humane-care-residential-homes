import {
  DAYS, SHIFT_IDS, TEAMS, addDays, assignedTo, datesIn, formatDate, formatTimes, timesFor, weekStart, weekday,
} from '../../scheduling/rules'
import { quietButtonClass } from './ui'

function TeamStatus({ team, problems }) {
  const ok = !problems.length
  const needsNurse = problems.some((p) => p.type === 'nurse')
  return (
    <span
      className={`flex flex-wrap items-center justify-between gap-x-1 rounded px-1.5 py-0.5 text-xs ${
        ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700 font-semibold'
      }`}
    >
      <span>{team.name}</span>
      <span>{ok ? '✓' : needsNurse ? 'No nurse' : '!'}</span>
    </span>
  )
}

/**
 * Month at a glance. Wide screens show the whole month; phones show the selected week as a list.
 * problemsFor(date, teamId) returns that team's problems.
 */
export default function MonthCalendar({ month, assignments, selected, onSelect, problemsFor, onlyProblems, personId }) {
  const dates = datesIn(month)
  const selectedWeek = weekStart(selected)
  const moveWeek = (days) => {
    const target = addDays(selected, days)
    onSelect(target < dates[0] ? dates[0] : target > dates.at(-1) ? dates.at(-1) : target)
  }
  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3 md:hidden">
        <button type="button" className={quietButtonClass} disabled={selectedWeek <= dates[0]} onClick={() => moveWeek(-7)}>Earlier week</button>
        <button type="button" className={quietButtonClass} disabled={addDays(selectedWeek, 6) >= dates.at(-1)} onClick={() => moveWeek(7)}>Later week</button>
      </div>
      <div className="hidden md:grid grid-cols-7 gap-1.5 mb-1 text-center text-xs text-gray-500" aria-hidden="true">
        {DAYS.map((d) => <span key={d}>{d.slice(0, 3)}</span>)}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-7 gap-1.5">
        {dates.map((date, i) => {
          const teams = Object.values(TEAMS).map((team) => ({ team, problems: problemsFor(date, team.id) }))
          const problems = teams.flatMap((t) => t.problems)
          const working = personId ? SHIFT_IDS.filter((s) => assignedTo(assignments, date, s).includes(personId)) : []
          const dim = (onlyProblems && !problems.length) || (personId && !working.length)
          return (
            <button
              key={date}
              type="button"
              data-date={date}
              aria-pressed={date === selected}
              aria-label={`${formatDate(date)}: ${problems.map((p) => p.message).join(', ') || 'covered'}`}
              onClick={() => onSelect(date)}
              // Only the first day needs a column; the rest follow it
              style={i === 0 ? { '--first-column': weekday(date) + 1 } : undefined}
              className={`${weekStart(date) === selectedWeek ? 'flex' : 'hidden md:flex'} flex-col justify-start ${
                i === 0 ? 'md:col-start-(--first-column)' : ''
              } text-left rounded-lg border bg-white p-2 min-h-24 transition-opacity hover:border-[#387A74] ${
                date === selected ? 'border-[#387A74] ring-2 ring-[#387A74]' : 'border-gray-200'
              } ${dim ? 'opacity-35' : ''}`}
            >
              <span className="block text-sm font-semibold text-gray-800 mb-1">
                <span className="md:hidden">{formatDate(date)}</span>
                <span className="hidden md:inline">{Number(date.slice(8))}</span>
              </span>
              <span className="space-y-1 block">
                {personId
                  ? working.map((s) => (
                      <span key={s} className="block rounded bg-[#387A74] text-white px-1.5 py-0.5 text-xs">{formatTimes(timesFor(assignments, date, s, personId))}</span>
                    ))
                  : teams.map(({ team, problems: list }) => <TeamStatus key={team.id} team={team} problems={list} />)}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
