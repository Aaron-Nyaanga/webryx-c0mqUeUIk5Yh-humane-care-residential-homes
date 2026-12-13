import { useState } from 'react'
import {
  JOBS, OVERTIME_AFTER, addDays, datesIn, formatDate, formatMonth, maxHoursOf, weekHours, weekStart,
} from '../../scheduling/rules'
import { hoursOf } from '../../scheduling/posted'
import { cardClass, inputClass, matchesSearch } from './ui'

const shortDate = (date) => formatDate(date).split(', ')[1]

/**
 * Managers only: each person's hours for the month and for every week in it, most hours first.
 * `monthAssignments` is this month alone; `assignments` also has the neighbouring months, so weeks are whole.
 */
export default function HoursTable({ month, staff, monthAssignments, assignments }) {
  const [search, setSearch] = useState('')
  const weeks = [...new Set(datesIn(month).map(weekStart))]
  const rows = staff
    .map((person) => ({ person, total: hoursOf(monthAssignments, person.id) }))
    // Someone who left still shows while they have shifts this month
    .filter(({ person, total }) => person.active !== false || total > 0)
    .sort((a, b) => b.total - a.total || a.person.name.localeCompare(b.person.name))
  const found = rows.filter(({ person }) => matchesSearch(person, search))
  const head = 'sticky top-0 z-10 bg-white border-b border-gray-200 px-2 py-2 font-medium text-gray-600 whitespace-nowrap'

  return (
    <section className={`${cardClass} min-w-0`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <h3 className="font-semibold text-gray-800">Employee hours</h3>
        <input
          type="search"
          aria-label="Search employee hours"
          placeholder="Search by name or job"
          className={`${inputClass} sm:!w-56`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <p className="text-xs text-gray-500 mb-2">
        Only managers see this. Weeks run Sunday to Saturday and include days from the month before or after. Red is over {OVERTIME_AFTER} hours or the person&apos;s limit.
      </p>
      <div className="relative overflow-auto max-h-[32rem]">
        <table className="w-full text-sm border-separate border-spacing-0">
          <thead>
            <tr>
              <th className={`${head} left-0 !z-20 text-left`}>Name</th>
              <th className={`${head} text-right`}>{formatMonth(month).split(' ')[0]}</th>
              {weeks.map((week) => (
                <th key={week} className={`${head} text-right`} aria-label={`Week of ${formatDate(week)} to ${formatDate(addDays(week, 6))}`}>
                  {shortDate(week)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {found.map(({ person, total }) => (
              <tr key={person.id} data-hours={person.id}>
                <th scope="row" className="sticky left-0 bg-white text-left font-normal text-gray-800 px-2 py-1.5 border-b border-gray-100">
                  {person.name} <span className="text-gray-500 text-xs whitespace-nowrap">{JOBS[person.job]}{person.active === false && ', left'}</span>
                </th>
                <td className="text-right font-semibold text-gray-800 px-2 border-b border-gray-100">{total}</td>
                {weeks.map((week) => {
                  const hours = weekHours(assignments, person.id, week)
                  const over = hours > Math.min(maxHoursOf(person), OVERTIME_AFTER)
                  return (
                    <td key={week} className={`text-right px-2 border-b border-gray-100 whitespace-nowrap ${over ? 'text-red-700 font-semibold' : hours ? 'text-gray-700' : 'text-gray-500'}`}>
                      {hours}{over && ' over'}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!found.length && <p className="text-sm text-gray-600 py-3">Nobody matches that.</p>}
      </div>
    </section>
  )
}
