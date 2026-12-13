import { CHOICES, CHOICE_IDS, JOBS, addDays, addMonths, formatMonth } from '../../scheduling/rules'

export const buttonClass =
  'bg-[#387A74] hover:bg-[#2d4a47] text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
export const quietButtonClass =
  'bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 text-sm font-semibold px-4 py-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
export const inputClass =
  'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#499D95] focus:border-transparent'
export const cardClass = 'bg-white rounded-xl border border-gray-200 shadow-sm p-5'

export function MonthPicker({ month, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" aria-label="Previous month" className={quietButtonClass} onClick={() => onChange(addMonths(month, -1))}>‹</button>
      <span className="font-semibold text-gray-800 min-w-36 text-center" aria-live="polite">{formatMonth(month)}</span>
      <button type="button" aria-label="Next month" className={quietButtonClass} onClick={() => onChange(addMonths(month, 1))}>›</button>
    </div>
  )
}

export function Notice({ notice }) {
  if (!notice) return null
  return (
    <p
      role={notice.error ? 'alert' : 'status'}
      className={`text-sm rounded-lg px-4 py-2 mb-4 ${notice.error ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-800'}`}
    >
      {notice.text}
    </p>
  )
}

// s6 is picked on the morning it happens, so on that date it runs from midnight
const overlap = (a, b, days = 0) => {
  const [x, y] = [CHOICES[a], CHOICES[b]]
  const start = (c) => c.from - c.offset * 24
  const gap = days * 24
  return start(x) < y.to - y.offset * 24 + gap && start(y) + gap < x.to - x.offset * 24
}
/** Pairs of choices on one day's list that can't both be worked. */
export const overlapsIn = (list) => list.flatMap((a, i) => list.slice(i + 1).filter((b) => overlap(a, b)).map((b) => [a, b]))

/**
 * Adds or removes a choice on one day, dropping anything it overlaps there or on the days beside it
 * (a night shift runs into the next morning). Keys are dates, or weekdays from 0 to 6.
 */
export function pickShift(value, key, choice) {
  const current = value[key] ?? []
  if (current.includes(choice)) return { ...value, [key]: current.filter((c) => c !== choice) }
  const beside = (days) => (String(key).length > 1 ? addDays(key, days) : (Number(key) + days + 7) % 7)
  const next = { ...value }
  for (const days of [-1, 0, 1]) {
    const day = days ? beside(days) : key
    if (next[day]) next[day] = next[day].filter((c) => !overlap(choice, c, days))
  }
  next[key] = [...(next[key] ?? []), choice].sort((a, b) => CHOICE_IDS.indexOf(a) - CHOICE_IDS.indexOf(b))
  return next
}

/** Matches every word typed against a person's name and job, in any order. */
export const matchesSearch = (person, search) => {
  const text = `${person.name} ${JOBS[person.job]}`.toLowerCase()
  return search.toLowerCase().split(/\s+/).every((word) => text.includes(word))
}

export const isPhone = (phone) => phone.replace(/\D/g, '').length >= 10

/** Tap to call. Ten plain digits are shown as (804) 555-0100. */
export const PhoneLink = ({ phone, className = 'underline font-semibold whitespace-nowrap' }) => (
  <a className={className} href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone.replace(/^(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3')}</a>
)
