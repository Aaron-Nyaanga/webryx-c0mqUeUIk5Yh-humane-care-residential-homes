import { useState } from 'react'
import {
  SHIFTS, formatDate, formatHour, pickTimes, startDate, usualTimes,
} from '../../scheduling/rules'
import { inputClass } from './ui'

const CLOCK = Array.from({ length: 48 }, (_, i) => i / 2) // Every half hour

/** Changes one person's hours on one shift. `onSave(null)` goes back to the shift's usual hours. */
export default function TimesEditor({ name, date, shift, times, onSave, onClose }) {
  const [start, setStart] = useState(times.from % 24)
  const [end, setEnd] = useState(times.to % 24)
  const picked = pickTimes(shift, start, end)
  const usual = usualTimes(shift)
  const isUsual = picked.from === usual.from && picked.to === usual.to

  const clock = (label, value, onChange) => (
    <label className="text-xs text-gray-700">
      {label}
      <select className={inputClass} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {CLOCK.map((h) => <option key={h} value={h}>{formatHour(h)}</option>)}
      </select>
    </label>
  )
  const small = 'rounded-md px-3 py-1.5 text-xs font-semibold border border-[#387A74]'
  return (
    <div role="group" aria-label={`Hours for ${name}`} className="rounded-md border border-[#387A74] bg-white text-gray-800 p-2 mt-1">
      <div className="grid grid-cols-2 gap-2">
        {clock('Starts', start, setStart)}
        {clock('Ends', end, setEnd)}
      </div>
      <p className={`text-xs my-2 ${picked.error ? 'text-red-700' : 'text-gray-600'}`}>
        {picked.error ?? `${picked.to - picked.from} hours, starts ${formatDate(startDate(date, picked))} at ${formatHour(picked.from)}`}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${small} bg-[#387A74] text-white disabled:opacity-60`}
          disabled={Boolean(picked.error)}
          onClick={() => onSave(isUsual ? null : picked)}
        >
          Save hours
        </button>
        {(times.from !== usual.from || times.to !== usual.to) && (
          <button type="button" className={`${small} text-[#387A74]`} onClick={() => onSave(null)}>Back to {SHIFTS[shift].time}</button>
        )}
        <button type="button" className={`${small} text-[#387A74]`} onClick={onClose}>Cancel</button>
      </div>
    </div>
  )
}
