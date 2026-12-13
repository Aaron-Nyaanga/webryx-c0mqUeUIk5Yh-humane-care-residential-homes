import { CHOICES, CHOICE_IDS, DAYS } from '../../scheduling/rules'
import { pickShift } from './ui'

/** Checkbox for each day and shift. value: { '0': ['s1'], ... } with Sunday as 0. */
export default function WeekGrid({ value, onChange, label }) {
  return (
    <div>
      <table className="w-full table-fixed text-sm">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className="align-bottom">
            <th className="w-11 sm:w-24 text-left font-medium text-gray-500 pb-2">Day</th>
            {CHOICE_IDS.map((c) => (
              <th key={c} className="font-medium text-gray-500 pb-2 px-0.5 text-[11px] sm:text-xs leading-tight">
                <span className="hidden sm:block">{CHOICES[c].name}</span>
                {CHOICES[c].time.split('–')[0]}–<br />{CHOICES[c].time.split('–')[1]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DAYS.map((name, day) => (
            <tr key={name} className="border-t border-gray-100">
              <th scope="row" className="text-left font-normal text-gray-700 py-1">
                <span className="sm:hidden" aria-hidden="true">{name.slice(0, 3)}</span>
                <span className="sr-only sm:not-sr-only">{name}</span>
              </th>
              {CHOICE_IDS.map((c) => (
                <td key={c} className="text-center">
                  <label className="inline-flex p-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-5 h-5 accent-[#387A74]"
                      aria-label={`${label}: ${name} ${CHOICES[c].name} ${CHOICES[c].time}`}
                      checked={(value[day] ?? []).includes(c)}
                      onChange={() => onChange(pickShift(value, day, c))}
                    />
                  </label>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-gray-500 mt-2">12am–9am means early that same morning. Picking a shift removes any it overlaps.</p>
    </div>
  )
}
