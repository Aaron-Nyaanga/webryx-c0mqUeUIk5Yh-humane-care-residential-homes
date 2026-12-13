import { JOBS, addMonths, formatMonth } from '../../scheduling/rules'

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

const OVERLAPS = { s1: 's2', s2: 's1' } // Evening is inside the day shift, so picking one drops the other
/** Adds or removes a shift from one day's list. */
export const pickShift = (current, shift) =>
  current.includes(shift) ? current.filter((s) => s !== shift) : [...current.filter((s) => s !== OVERLAPS[shift]), shift].sort()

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
