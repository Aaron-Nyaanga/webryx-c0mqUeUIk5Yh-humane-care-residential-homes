import { useState } from 'react'
import { deleteDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { appDoc } from '../../firebase/config'
import { useList, useRecord } from '../../scheduling/data'
import { formatDate, formatTimes, shiftsOf, startDate, timesFor } from '../../scheduling/rules'
import { hoursOf, shiftName } from '../../scheduling/posted'
import { Notice, PhoneLink, buttonClass, cardClass, quietButtonClass } from './ui'

const CALL_WITHIN_HOURS = 12

const hoursUntil = ({ date, times }) => {
  const [y, m, d] = date.split('-').map(Number)
  return (new Date(y, m - 1, d, 0, times.from * 60) - Date.now()) / 3600000
}

/** The signed-in person's shifts, where they can tell a manager they can't make one. */
export default function MyShifts({ month, published, staffId }) {
  const requests = useList('callOutRequests', 'staffId', staffId)
  const phone = useRecord('settings', 'scheduling')?.callOutPhone
  const [asking, setAsking] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)

  // Listed by the day they arrive, which is the next one for hours starting after midnight
  const mine = shiftsOf(published.assignments, staffId).filter((s) => s.date.startsWith(month)).map((s) => {
    const times = timesFor(published.assignments, s.date, s.shift, staffId)
    const shift = { ...s, key: `${s.date}_${s.shift}`, times, starts: startDate(s.date, times) }
    return { ...shift, hoursLeft: hoursUntil(shift) }
  })
  const upcoming = mine.filter((s) => s.hoursLeft > 0)
  const statusOf = Object.fromEntries((requests ?? []).map((r) => [`${r.date}_${r.shift}`, r.status]))
  const confirmed = (requests ?? []).filter((r) =>
    r.month === month && r.status === 'confirmed' && !mine.some((s) => s.key === `${r.date}_${r.shift}`)
    && hoursUntil({ date: r.date, times: timesFor({}, r.date, r.shift, staffId) }) > 0)

  const act = async (action, text) => {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      setAsking(null)
      if (text) setNotice({ text })
    } catch (err) {
      console.error('Call-out failed:', err)
      setNotice({ error: true, text: 'That did not go through. Please call a manager.' })
    } finally {
      setBusy(false)
    }
  }
  const send = ({ date, shift, key }) =>
    act(
      () => setDoc(appDoc('callOutRequests', `${key}_${staffId}`), { month, date, shift, staffId, status: 'pending', createdAt: serverTimestamp() })
    )
  const cancel = ({ key }) => act(() => deleteDoc(appDoc('callOutRequests', `${key}_${staffId}`)), 'Cancelled. You are still working that shift.')

  const manager = phone ? <PhoneLink phone={phone} /> : 'a manager'
  const describe = (s) => `${formatDate(s.starts)}, ${formatTimes(s.times)}`

  const callOut = (s) => {
    const status = statusOf[s.key]
    if (s.hoursLeft <= 0 || requests === undefined) return null
    if (status === 'pending') {
      return (
        <p className="text-sm text-gray-700 mt-1">
          <strong>Waiting for a manager.</strong> You&apos;re still on this shift until they confirm.
          {s.hoursLeft < CALL_WITHIN_HOURS && <> Call {manager} now too.</>}{' '}
          <button type="button" className="underline font-semibold py-1" disabled={busy} aria-label={`Cancel call-out for ${describe(s)}`} onClick={() => cancel(s)}>Cancel</button>
        </p>
      )
    }
    if (status === 'kept') return <p className="text-sm text-red-700 mt-1">A manager still needs you on this shift. Call {manager} to talk about it.</p>
    if (asking !== s.key) {
      return (
        <button type="button" className="text-sm text-[#387A74] underline font-semibold py-1" aria-label={`Can't make it on ${describe(s)}`} onClick={() => { setNotice(null); setAsking(s.key) }}>
          Can&apos;t make it?
        </button>
      )
    }
    return (
      <div role="group" aria-label={`Call out of ${describe(s)}`} className="border border-[#387A74] rounded-lg p-3 my-2 text-sm text-gray-800">
        <p className="font-semibold">Tell a manager you can&apos;t work {describe(s)}?</p>
        <p className="mt-1">You&apos;re still on the schedule until a manager confirms.</p>
        {s.hoursLeft < CALL_WITHIN_HOURS
          ? <p className="mt-1 font-semibold text-red-700">This shift starts in less than {CALL_WITHIN_HOURS} hours, so you must also call {manager} now.</p>
          : <p className="mt-1">Questions? Call {manager}.</p>}
        <div className="flex gap-2 mt-3">
          <button type="button" className={buttonClass} disabled={busy} onClick={() => send(s)}>Send</button>
          <button type="button" className={quietButtonClass} onClick={() => setAsking(null)}>Go back</button>
        </div>
      </div>
    )
  }

  const [next] = upcoming
  return (
    <section className={`${cardClass} mb-5`} aria-label="My shifts">
      <Notice notice={notice} />
      <h3 className="font-semibold text-gray-800">
        {next ? `Your next shift: ${describe(next)}` : mine.length ? 'You have no more shifts this month.' : 'You have no shifts this month.'}
      </h3>
      {next && callOut(next)}
      {confirmed.map((r) => (
        <p key={r.id} className="text-sm text-green-800 mt-1">
          Call-out confirmed: {formatDate(r.date)}, {{ s1: 'day', s2: 'evening', s3: 'overnight' }[r.shift]} shift. You&apos;re off.
        </p>
      ))}
      {mine.length > 0 && (
        <details className="text-sm mt-1">
          <summary className="cursor-pointer text-gray-600 py-1">All my shifts ({mine.length}, {hoursOf(published.assignments, staffId)} hours)</summary>
          <ul className="text-gray-800 grid sm:grid-cols-2 gap-x-8 mt-1">
            {mine.map((s) => (
              <li key={s.key} className="border-b border-gray-100 py-2">
                <div className="flex justify-between">
                  <strong>{formatDate(s.starts)}</strong>
                  <span>{shiftName(s.shift, s.times)}, {formatTimes(s.times)}</span>
                </div>
                {s !== next && callOut(s)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
