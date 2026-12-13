import { useState } from 'react'
import {
  DAYS, JOBS, SHIFTS, SHIFT_IDS, addDays, assignedTo, customTimes, datesIn, formatDate, formatTimes, shiftsOf,
  startDate, timesFor, weekStart, weekday,
} from '../../scheduling/rules'
import { SHIFT_STYLE, hoursOf, needCount, needLabels, openNeeds, rosterOf, shiftOn, shortHour } from '../../scheduling/posted'
import { downloadSchedule, printSchedule } from '../../scheduling/image'
import { Notice, cardClass, inputClass, matchesSearch, quietButtonClass } from './ui'

const VIEWS = { person: 'By person', day: 'By day' }

/** The shift's letter, with the actual start and end below it when someone's hours are different. */
function ShiftBadge({ shift, times }) {
  const { letter, name, time, background, color } = SHIFT_STYLE[shift]
  const hours = times ? formatTimes(times) : time
  return (
    <span
      title={`${name}, ${hours}`}
      style={{ background, color }}
      className="relative flex flex-col items-center justify-center min-h-7 min-w-6 rounded font-bold text-xs"
    >
      <span aria-hidden="true">{letter}</span>
      {times && (
        <span aria-hidden="true" className="text-[10px] leading-[11px] font-semibold text-center pb-0.5">{shortHour(times.from)}<br />{shortHour(times.to)}</span>
      )}
      <span className="sr-only">{name}{times && `, ${hours}`}</span>
    </span>
  )
}

/** One row per person. Wide screens fit the month; phones show the chosen week. */
function ByPerson({ dates, week, people, published, staffId, today }) {
  const hide = (date) => (weekStart(date) === week ? '' : 'hidden lg:table-cell')
  const tint = (date) => (date === today ? 'bg-[#E3F1EF]' : [0, 6].includes(weekday(date)) ? 'bg-gray-50' : '')
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-auto max-h-[75vh]">
      <table className="w-full text-sm border-separate border-spacing-0">
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-20 bg-white text-left font-medium text-gray-600 px-2 lg:px-3 py-2 border-b border-gray-200">Name</th>
            {dates.map((date) => (
              <th
                key={date}
                aria-label={formatDate(date)}
                className={`sticky top-0 z-10 px-0.5 py-2 text-center font-semibold border-b border-gray-200 ${
                  date === today ? 'bg-[#387A74] text-white' : 'bg-white text-gray-800'
                } ${hide(date)}`}
              >
                <span className="block text-[11px] font-normal">
                  <span className="lg:hidden">{DAYS[weekday(date)].slice(0, 3)}</span>
                  <span className="hidden lg:inline">{DAYS[weekday(date)][0]}</span>
                </span>
                {Number(date.slice(8))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map((person) => {
            const mine = person.id === staffId
            return (
              <tr key={person.id}>
                <th
                  scope="row"
                  className={`sticky left-0 z-10 text-left font-normal px-2 lg:px-3 py-1 border-b border-gray-100 lg:whitespace-nowrap ${
                    mine ? 'bg-[#387A74] text-white' : 'bg-white text-gray-800'
                  }`}
                >
                  <span className={mine ? 'font-bold' : ''}>{person.short}{mine && ' (you)'}</span>
                  <span className={`block text-[11px] ${mine ? 'text-white' : 'text-gray-500'}`}>{JOBS[person.job]}</span>
                </th>
                {dates.map((date) => (
                  <td key={date} className={`px-0.5 py-1 border-b border-gray-100 ${tint(date)} ${hide(date)}`}>
                    {shiftOn(published.assignments, date, person.id).map((s) => <ShiftBadge key={s} shift={s} times={customTimes(published.assignments, date, s, person.id)} />)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
        {/* Stays in view while a long list scrolls */}
        <tfoot className="sticky bottom-0 z-20">
          {Object.entries(JOBS).map(([job, name]) => (
            <tr key={job}>
              <th scope="row" className="sticky left-0 z-10 bg-red-50 text-left font-semibold text-red-700 whitespace-nowrap px-2 lg:px-3 py-1.5">{name} needed</th>
              {dates.map((date) => (
                <td key={date} className={`bg-red-50 text-center font-semibold text-red-700 ${hide(date)}`}>{needCount(published, date, job) || ''}</td>
              ))}
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  )
}

/** Calendar of names on wide screens, a list of days on phones. */
function ByDay({ dates, week, people, published, staffId, today, search }) {
  const byId = Object.fromEntries(people.map((p) => [p.id, p]))
  return (
    <div>
      <div className="hidden lg:grid grid-cols-7 gap-1.5 mb-1 text-center text-sm text-gray-600" aria-hidden="true">
        {DAYS.map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-7 gap-1.5">
        {dates.map((date, i) => {
          const needs = openNeeds(published, date)
          return (
            <section
              key={date}
              aria-label={formatDate(date)}
              style={i === 0 ? { '--first-column': weekday(date) + 1 } : undefined}
              className={`${weekStart(date) === week ? '' : 'hidden lg:block'} ${i === 0 ? 'lg:col-start-(--first-column)' : ''} bg-white rounded-lg border p-2 text-sm lg:text-xs ${
                date === today ? 'border-[#387A74] ring-2 ring-[#387A74]' : 'border-gray-200'
              }`}
            >
              <h4 className="font-sans font-bold text-gray-800 text-sm">
                <span className="lg:hidden">{formatDate(date)}</span>
                <span className="hidden lg:inline">{Number(date.slice(8))}</span>
                {date === today && <span className="font-normal text-[#387A74]"> Today</span>}
              </h4>
              {SHIFT_IDS.map((s) => (
                <div key={s} className="border-t border-gray-100 mt-1 pt-1">
                  <p className="text-[11px] text-gray-500">{SHIFT_STYLE[s].name}, {SHIFTS[s].time}</p>
                  {assignedTo(published.assignments, date, s).map((id) => {
                    const person = byId[id]
                    const own = customTimes(published.assignments, date, s, id)
                    const marked = id === staffId || (search && person && matchesSearch(person, search))
                    return (
                      <p key={id} className={`rounded px-1 -mx-1 ${marked ? 'bg-[#387A74] text-white font-semibold' : 'text-gray-800'}`}>
                        {person ? `${person.short} (${JOBS[person.job]})` : 'Unknown'}{own && <strong className="block">{formatTimes(own)}</strong>}
                      </p>
                    )
                  })}
                  {needLabels(needs[s]).map((label) => <p key={label} className="font-semibold text-red-700">{label}</p>)}
                </div>
              ))}
            </section>
          )
        })}
      </div>
    </div>
  )
}

export default function PostedSchedule({ month, published, staffId, today }) {
  const dates = datesIn(month)
  const [view, setView] = useState('person')
  const [search, setSearch] = useState('')
  const [day, setDay] = useState(today.startsWith(month) ? today : dates[0])
  const [notice, setNotice] = useState(null)
  const week = weekStart(day)
  const roster = rosterOf(published)
  // Your own row first, so you never have to look for it
  const people = [...roster].sort((a, b) => (b.id === staffId) - (a.id === staffId))
  const found = people.filter((p) => matchesSearch(p, search))
  // Listed by the day they arrive, which is the next one for hours starting after midnight
  const mine = (staffId ? shiftsOf(published.assignments, staffId).filter((s) => s.date.startsWith(month)) : []).map((s) => {
    const times = timesFor(published.assignments, s.date, s.shift, staffId)
    return { ...s, times, starts: startDate(s.date, times) }
  })
  const nextShift = mine.find((s) => s.starts >= today)
  const postedAt = published.publishedAt?.toDate?.()

  const moveWeek = (days) => {
    const target = addDays(day, days)
    setDay(target < dates[0] ? dates[0] : target > dates.at(-1) ? dates.at(-1) : target)
  }
  const copy = (action) => async () => {
    setNotice(null)
    try {
      await action({ month, published, postedAt, staffId, view })
    } catch (err) {
      console.error('Could not create the schedule copy:', err)
      setNotice({ error: true, text: 'The copy could not be created. Please try again.' })
    }
  }

  return (
    <div>
      {staffId && (
        <section className={`${cardClass} mb-5`}>
          <h3 className="font-semibold text-gray-800">
            {nextShift
              ? `Your next shift: ${formatDate(nextShift.starts)}, ${formatTimes(nextShift.times)}`
              : mine.length ? 'You have no more shifts this month.' : 'You have no shifts this month.'}
          </h3>
          {mine.length > 0 && (
            <details className="text-sm mt-1">
              <summary className="cursor-pointer text-gray-600 py-1">All my shifts ({mine.length}, {hoursOf(published.assignments, staffId)} hours)</summary>
              <ul className="text-gray-800 grid sm:grid-cols-2 gap-x-8 mt-1">
                {mine.map(({ date, shift, times, starts }) => (
                  <li key={date + shift} className="flex justify-between border-b border-gray-100 py-2">
                    <strong>{formatDate(starts)}</strong>
                    <span>{SHIFT_STYLE[shift].name}, {formatTimes(times)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex rounded-lg border border-gray-300 overflow-hidden" role="group" aria-label="Schedule view">
          {Object.entries(VIEWS).map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={`px-4 py-2 text-sm font-semibold ${view === id ? 'bg-[#387A74] text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
            >
              {name}
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="Find a person"
          placeholder="Find a person"
          className={`${inputClass} sm:!w-56`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="flex gap-2">
          <button type="button" className={quietButtonClass} onClick={copy(downloadSchedule)}>Download image</button>
          <button type="button" className={quietButtonClass} onClick={copy(printSchedule)}>Print or PDF</button>
        </div>
      </div>
      <Notice notice={notice} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-700 mb-3">
        {view === 'person' && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {SHIFT_IDS.map((s) => (
              <li key={s} className="flex items-center gap-1.5">
                <ShiftBadge shift={s} />{SHIFT_STYLE[s].name}, {SHIFTS[s].time}
              </li>
            ))}
          </ul>
        )}
        {postedAt && <p className="text-gray-500">Posted {postedAt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</p>}
      </div>

      <div className="flex items-center justify-between gap-2 mb-3 lg:hidden">
        <button type="button" className={quietButtonClass} disabled={week <= dates[0]} onClick={() => moveWeek(-7)}>Earlier week</button>
        <button type="button" className={quietButtonClass} disabled={addDays(week, 6) >= dates.at(-1)} onClick={() => moveWeek(7)}>Later week</button>
      </div>

      {search && !found.length && <p className="text-sm text-gray-600 mb-3">Nobody on this schedule matches that.</p>}
      {view === 'person' ? (
        <ByPerson dates={dates} week={week} people={found} published={published} staffId={staffId} today={today} />
      ) : (
        <ByDay dates={dates} week={week} people={people} published={published} staffId={staffId} today={today} search={search.trim()} />
      )}
      <p className="text-xs text-gray-500 mt-2">Night shifts are listed on the day they start, even for someone who comes in after midnight. Times in a box mean different hours than usual.</p>
    </div>
  )
}
