import { DAYS, SHIFTS, SHIFT_IDS } from '../../scheduling/rules'

/**
 * Checkbox for each day and shift. value: { '0': ['s1'], ... } with Sunday as 0.
 * `guaranteed` uses the same shape; those shifts show as checked and can't be changed here.
 */
export default function WeekGrid({ value, onChange, label, guaranteed = {} }) {
  const isFixed = (day, shift) => (guaranteed[day] ?? []).includes(shift)
  const toggle = (day, shift) => {
    const current = value[day] ?? []
    const next = current.includes(shift) ? current.filter((s) => s !== shift) : [...current, shift]
    onChange({ ...value, [day]: next })
  }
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
                <label className={`inline-flex flex-col items-center p-2.5 ${isFixed(day, s) ? '' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-[#387A74]"
                    aria-label={`${label}: ${name} ${SHIFTS[s].name}${isFixed(day, s) ? ', guaranteed' : ''}`}
                    checked={isFixed(day, s) || (value[day] ?? []).includes(s)}
                    disabled={isFixed(day, s)}
                    onChange={() => toggle(day, s)}
                  />
                  {isFixed(day, s) && <span className="text-[11px] text-[#387A74] font-semibold">Guaranteed</span>}
                </label>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
