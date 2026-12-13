import { DAYS, SHIFTS, SHIFT_IDS } from '../../scheduling/rules'
import { pickShift } from './ui'

/** Checkbox for each day and shift. value: { '0': ['s1'], ... } with Sunday as 0. */
export default function WeekGrid({ value, onChange, label }) {
  const toggle = (day, shift) => onChange({ ...value, [day]: pickShift(value[day] ?? [], shift) })
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{label}</caption>
      <thead>
        <tr>
          <th className="text-left font-medium text-gray-500 pb-2">Day</th>
          {SHIFT_IDS.map((s) => (
            <th key={s} className="font-medium text-gray-500 pb-2 px-1">
              {SHIFTS[s].name}
              <span className="block text-xs font-normal">{SHIFTS[s].time}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {DAYS.map((name, day) => (
          <tr key={name} className="border-t border-gray-100">
            <th scope="row" className="text-left font-normal text-gray-700 py-1">{name}</th>
            {SHIFT_IDS.map((s) => (
              <td key={s} className="text-center">
                <label className="inline-flex p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-[#387A74]"
                    aria-label={`${label}: ${name} ${SHIFTS[s].name}`}
                    checked={(value[day] ?? []).includes(s)}
                    onChange={() => toggle(day, s)}
                  />
                </label>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
