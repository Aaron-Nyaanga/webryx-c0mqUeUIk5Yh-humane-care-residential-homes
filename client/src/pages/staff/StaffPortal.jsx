import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { deleteDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { appDoc } from '../../firebase/config'
import { useAuth } from '../../context/AuthContext'
import usePageTitle from '../../hooks/usePageTitle'
import { useList, useRecord } from '../../scheduling/data'
import {
  SHIFTS, SHIFT_IDS, assignedTo, currentMonth, formatDate, formatMonth, formatTimes, openSpots, scheduleId, startDate,
} from '../../scheduling/rules'
import { needLabels, openNeeds } from '../../scheduling/posted'
import AvailabilityEditor from '../../components/scheduling/AvailabilityEditor'
import PostedSchedule from '../../components/scheduling/PostedSchedule'
import { MonthPicker, Notice, cardClass, quietButtonClass } from '../../components/scheduling/ui'

const TABS = ['Schedule', 'My availability', 'Open shifts']
const STATUS = { pending: 'Waiting for a manager', approved: 'Approved', declined: 'Declined' }
const today = () => {
  const now = new Date()
  return `${currentMonth(now)}-${String(now.getDate()).padStart(2, '0')}`
}

function OpenShifts({ month, published, staffId }) {
  const requests = useList('shiftRequests', 'staffId', staffId)
  const callOuts = useList('callOutRequests', 'staffId', staffId) ?? []
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)

  const act = async (action, text) => {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      setNotice({ text })
    } catch (err) {
      console.error('Shift request failed:', err)
      setNotice({ error: true, text: 'That did not go through. Please try again.' })
    } finally {
      setBusy(false)
    }
  }
  const spots = openSpots(month, published.assignments).filter(
    ({ date, shift }) => date >= today()
      // Not a shift they just called out of
      && !callOuts.some((c) => c.date === date && c.shift === shift && c.status === 'confirmed') && !SHIFT_IDS.some((s) => assignedTo(published.assignments, date, s).includes(staffId))
  )
  const byId = Object.fromEntries((requests ?? []).map((r) => [r.id, r]))

  return (
    <section className={cardClass}>
      <h3 className="font-semibold text-gray-800">Open shifts</h3>
      <p className="text-sm text-gray-500 mb-3">Ask for any shift you&apos;d like. It&apos;s yours once a manager approves it.</p>
      <Notice notice={notice} />
      {!spots.length && <p className="text-sm text-gray-600">No open shifts right now.</p>}
      <ul className="divide-y divide-gray-100">
        {spots.map(({ date, shift, ...hours }) => {
          const id = `${date}_${shift}_${staffId}`
          const request = byId[id]
          const label = `${formatDate(date)}, ${SHIFTS[shift].name}`
          return (
            <li key={id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-gray-800"><strong>{formatDate(startDate(date, hours))}</strong>, {SHIFTS[shift].name}, {formatTimes(hours)}<span className="block text-red-700">{needLabels(openNeeds(published, date)[shift]).join(', ')}</span></span>
              <span className="flex items-center gap-3">
                {request && <span className="text-gray-600">{STATUS[request.status]}</span>}
                {!request && (
                  <button
                    type="button"
                    className={quietButtonClass}
                    aria-label={`Request ${label}`}
                    disabled={busy || requests === undefined}
                    onClick={() =>
                      act(
                        () => setDoc(appDoc('shiftRequests', id), { month, date, shift, staffId, status: 'pending', createdAt: serverTimestamp() }),
                        `Requested ${label}.`
                      )
                    }
                  >
                    Request
                  </button>
                )}
                {request?.status === 'pending' && (
                  <button
                    type="button"
                    className={quietButtonClass}
                    aria-label={`Cancel request for ${label}`}
                    disabled={busy}
                    onClick={() => act(() => deleteDoc(appDoc('shiftRequests', id)), 'Request cancelled.')}
                  >
                    Cancel
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default function StaffPortal() {
  usePageTitle('Staff')
  const { role, staffId, logout } = useAuth()
  const [tab, setTab] = useState(TABS[0])
  const [params] = useSearchParams()
  const [month, setMonth] = useState(/^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('month')) ? params.get('month') : currentMonth())
  const published = useRecord('published', scheduleId(month))

  return (
    <div className="min-h-screen bg-gray-100">
      <header className="bg-[#387A74] text-white flex items-center justify-between px-4 md:px-6 py-3 shadow-md">
        <img
          src="https://img1.wsimg.com/isteam/ip/c4b9dfa8-0b20-4cbe-9ee1-c309928d05ca/humane-care-logo-eda3f87.png"
          alt="Humane Care"
          className="h-9"
        />
        <div className="flex items-center gap-4">
          {role === 'manager' && <Link to="/admin/dashboard" className="text-sm font-semibold hover:underline">Dashboard</Link>}
          <button onClick={logout} className="bg-white text-[#387A74] text-sm font-semibold px-4 py-1.5 rounded-lg hover:bg-gray-100">
            Logout
          </button>
        </div>
      </header>

      <main className="max-w-[90rem] mx-auto p-4 md:p-8">
        <nav className="flex flex-wrap gap-2 mb-6" aria-label="Staff pages">
          {TABS.map((name) => (
            <button
              key={name}
              type="button"
              aria-current={tab === name ? 'page' : undefined}
              onClick={() => setTab(name)}
              className={`px-4 py-2 rounded-full text-sm font-medium border ${
                tab === name ? 'bg-[#387A74] text-white border-[#387A74]' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              {name}
            </button>
          ))}
        </nav>

        {tab === 'My availability' ? (
          staffId ? <AvailabilityEditor staffId={staffId} /> : <p className="text-sm text-gray-600">Your login isn&apos;t linked to a staff record.</p>
        ) : (
          <>
            <div className="mb-5"><MonthPicker month={month} onChange={setMonth} /></div>
            {published === undefined && <p className="text-sm text-gray-500">Loading...</p>}
            {published === null && <p className={`${cardClass} text-sm text-gray-600`}>The {formatMonth(month)} schedule hasn&apos;t been posted yet.</p>}
            {published && tab === 'Schedule' && <PostedSchedule key={month} month={month} published={published} staffId={staffId} today={today()} />}
            {published && tab === 'Open shifts' && (
              staffId
                ? <OpenShifts month={month} published={published} staffId={staffId} />
                : <p className="text-sm text-gray-600">Your login isn&apos;t linked to a staff record.</p>
            )}
          </>
        )}
      </main>
    </div>
  )
}
