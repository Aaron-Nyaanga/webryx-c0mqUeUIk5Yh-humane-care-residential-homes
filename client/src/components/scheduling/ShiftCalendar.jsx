import { useState } from 'react'
import { CHOICES, CHOICE_IDS, DAYS, datesIn, formatDate, weekday } from '../../scheduling/rules'
import { pickShift } from './ui'

const STYLES = {
  s1: { short: 'Day', color: 'bg-[#f6c453] text-[#4a3200]' },
  s2: { short: 'Eve', color: 'bg-[#e58a6b] text-[#3d1407]' },
  s3: { short: 'Night', color: 'bg-[#34487a] text-white' },
  s4: { short: '9–5', color: 'bg-[#fbe7ae] text-[#4a3200]' },
  s5: { short: '5–12', color: 'bg-[#7d4a78] text-white' },
  s6: { short: '12–9', color: 'bg-[#b9d3f0] text-[#14294d]' },
}

/** Choose a shift, then tap every date for it. value: { '2027-02-05': ['s1'], ... } */
export default function ShiftCalendar({ month, value, onChange }) {
  const [choice, setChoice] = useState('s1')
  const focus = 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#387A74]'
  return (
    <div>
      <div role="group" aria-label="Shift to add" className="grid grid-cols-3 gap-2 mb-2">
        {CHOICE_IDS.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={c === choice}
            onClick={() => setChoice(c)}
            className={`rounded-xl border px-1 py-2.5 text-sm font-semibold transition-colors ${focus} ${
              c === choice ? `${STYLES[c].color} border-transparent` : 'bg-white border-gray-200 text-gray-800 hover:bg-gray-50'
            }`}
          >
            {CHOICES[c].name}
            <span className="block text-xs font-normal">{CHOICES[c].time}</span>
          </button>
        ))}
      </div>
      <p className={`text-sm mb-4 ${choice === 's6' ? 'text-gray-800 font-semibold' : 'text-gray-500'}`}>
        {choice === 's6'
          ? 'You start at 12am on the date you tap, so come in late the night before.'
          : 'Picking a shift removes any it overlaps.'}
      </p>
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {DAYS.map((d) => <span key={d} className="pb-1 text-center text-xs font-semibold text-gray-500" aria-hidden="true">{d.slice(0, 3)}</span>)}
        {datesIn(month).map((date, i) => {
          const picked = value[date] ?? []
          return (
            <button
              key={date}
              type="button"
              aria-pressed={picked.includes(choice)}
              aria-label={`${formatDate(date)}: ${picked.map((c) => CHOICES[c].name).join(' and ') || 'nothing picked'}`}
              style={i === 0 ? { gridColumnStart: weekday(date) + 1 } : undefined}
              onClick={() => onChange(pickShift(value, date, choice))}
              className={`flex min-h-20 sm:min-h-22 flex-col gap-1 rounded-xl border border-gray-200 bg-gray-50 px-0.5 py-1.5 sm:p-2 text-center sm:text-left text-sm font-semibold text-gray-800 hover:border-[#387A74] ${focus}`}
            >
              {Number(date.slice(8))}
              {picked.map((c) => (
                <span key={c} className={`rounded-md py-0.5 sm:px-2 text-[11px] sm:text-xs ${STYLES[c].color}`}>
                  <span className="sm:hidden">{STYLES[c].short}</span>
                  <span className="hidden sm:inline">{CHOICES[c].name}</span>
                </span>
              ))}
            </button>
          )
        })}
      </div>
    </div>
  )
}
