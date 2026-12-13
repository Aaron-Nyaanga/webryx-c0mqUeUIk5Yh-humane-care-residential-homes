import { useList } from '../../scheduling/data'
import { SHIFTS, formatDate } from '../../scheduling/rules'
import { buttonClass } from './ui'

export const sentAt = (request) =>
  request.createdAt?.toDate?.().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) ?? 'just now'

/** Shown on every manager page while someone is waiting to hear about a call-out. */
export default function CallOutAlerts({ onReview }) {
  const pending = useList('callOutRequests', 'status', 'pending') ?? []
  const staff = useList('staff') ?? []
  if (!pending.length) return null
  return (
    <section role="alert" className="bg-red-50 border border-red-700 rounded-xl p-4 mb-6">
      <h2 className="font-sans font-bold text-red-700">Waiting for you: {pending.length} {pending.length === 1 ? 'call-out' : 'call-outs'}</h2>
      <ul>
        {[...pending].sort((a, b) => a.id.localeCompare(b.id)).map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 mt-2 text-sm text-gray-800">
            <span>
              <strong>{staff.find((p) => p.id === r.staffId)?.name ?? 'Someone'}</strong> can&apos;t work {formatDate(r.date)}, {SHIFTS[r.shift].name}. Sent {sentAt(r)}.
            </span>
            <button type="button" className={buttonClass} onClick={() => onReview(r)}>Review</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
