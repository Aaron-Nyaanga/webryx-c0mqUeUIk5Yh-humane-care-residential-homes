import { useState } from 'react'
import { DAYS, SHIFTS, SHIFT_IDS, datesIn, formatDate, weekday } from '../../scheduling/rules'
import { pickShift } from './ui'

const STYLES = {
  s1: { name: 'Day', short: 'Day', color: 'bg-[#f6c453] text-[#4a3200]' },
  s2: { name: 'Evening', short: 'Eve', color: 'bg-[#e58a6b] text-[#3d1407]' },
  s3: { name: 'Night', short: 'Night', color: 'bg-[#34487a] text-white' },
}

/** Choose a shift, then tap every date for it. value: { '2027-02-05': ['s1'], ... } */
export default function ShiftCalendar({ month, value, onChange }) {
  const [shift, setShift] = useState('s1')
  const toggle = (date) => onChange({ ...value, [date]: pickShift(value[date] ?? [], shift) })
  const focus = 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#387A74]'
  return (
    <div>
      <div role="group" aria-label="Shift to add" className="grid grid-cols-3 gap-2 mb-4">
        {SHIFT_IDS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === shift}
            onClick={() => setShift(s)}
            className={`rounded-xl border px-2 py-2.5 text-sm font-semibold transition-colors ${focus} ${
              s === shift ? `${STYLES[s].color} border-transparent` : 'bg-white border-gray-200 text-gray-800 hover:bg-gray-50'
            }`}
          >
            {STYLES[s].name}
            <span className="block text-xs font-normal">{SHIFTS[s].time}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {DAYS.map((d) => <span key={d} className="pb-1 text-center text-xs font-semibold text-gray-500" aria-hidden="true">{d.slice(0, 3)}</span>)}
        {datesIn(month).map((date, i) => {
          const picked = value[date] ?? []
          return (
            <button
              key={date}
              type="button"
              aria-pressed={picked.includes(shift)}
              aria-label={`${formatDate(date)}: ${picked.map((s) => STYLES[s].name).join(' and ') || 'nothing picked'}`}
              style={i === 0 ? { gridColumnStart: weekday(date) + 1 } : undefined}
              onClick={() => toggle(date)}
              className={`flex h-20 sm:h-22 flex-col gap-1 rounded-xl border border-gray-200 bg-gray-50 px-0.5 py-1.5 sm:p-2 text-center sm:text-left text-sm font-semibold text-gray-800 hover:border-[#387A74] ${focus}`}
            >
              {Number(date.slice(8))}
              {picked.map((s) => (
                <span key={s} className={`rounded-md py-0.5 sm:px-2 text-[11px] sm:text-xs ${STYLES[s].color}`}>
                  <span className="sm:hidden">{STYLES[s].short}</span>
                  <span className="hidden sm:inline">{STYLES[s].name}</span>
                </span>
              ))}
            </button>
          )
        })}
      </div>
    </div>
  )
}
