import { useEffect, useState } from 'react'
import { serverTimestamp, setDoc } from 'firebase/firestore'
import { appDoc } from '../../firebase/config'
import { useRecord } from '../../scheduling/data'
import {
  DAYS, addMonths, currentMonth, datesIn, formatDate, formatMonth, scheduleId, weekday,
} from '../../scheduling/rules'
import WeekGrid from './WeekGrid'
import { MonthPicker, Notice, buttonClass, cardClass } from './ui'

/** Usual week plus dates off for one month. Used by staff, and by managers on someone's behalf. */
export default function AvailabilityEditor({ staffId, isManager = false }) {
  const [month, setMonth] = useState(addMonths(currentMonth(), 1))
  const person = useRecord('staff', staffId)
  const usual = useRecord('availability', staffId)
  const monthly = useRecord('monthAvailability', `${month}_${staffId}`)
  const published = useRecord('published', scheduleId(month))
  const [weekly, setWeekly] = useState({})
  const [offDates, setOffDates] = useState([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    if (usual !== undefined) setWeekly(usual?.weekly ?? {})
  }, [usual])
  useEffect(() => {
    setOffDates(monthly?.offDates ?? [])
  }, [monthly])

  const save = async (action, text) => {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      setNotice({ text })
    } catch (err) {
      console.error('Failed to save availability:', err)
      setNotice({ error: true, text: 'That could not be saved. Please try again.' })
    } finally {
      setBusy(false)
    }
  }
  const saveUsual = () =>
    save(() => setDoc(appDoc('availability', staffId), { weekly, updatedAt: serverTimestamp() }), 'Usual week saved.')
  const confirmMonth = () =>
    save(
      () =>
        setDoc(appDoc('monthAvailability', `${month}_${staffId}`), {
          month,
          staffId,
          offDates: [...offDates].sort(),
          confirmedAt: serverTimestamp(),
        }),
      `${formatMonth(month)} confirmed.`
    )

  if (usual === undefined || person === undefined) return <p className="text-sm text-gray-500">Loading...</p>
  const locked = Boolean(published) && !isManager
  const guaranteed = person?.guaranteed ?? {}
  const hasGuaranteed = Object.values(guaranteed).some((shifts) => shifts.length)
  const hasUsual = hasGuaranteed || Object.values(usual?.weekly ?? {}).some((shifts) => shifts.length)
  let hint = 'Not confirmed yet.'
  if (!hasUsual) hint = 'Save a usual week first.'
  else if (monthly) hint = 'Confirmed. You can still change it until the schedule is posted.'

  return (
    <div>
      <Notice notice={notice} />
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <section className={cardClass}>
          <h3 className="font-semibold text-gray-800">1. Usual week</h3>
          <p className="text-sm text-gray-500 mb-4">
            Check every shift that normally works. You only need to change this when your routine changes.
          </p>
          {hasGuaranteed && (
            <p className="text-sm text-gray-700 mb-3">
              {isManager
                ? 'Guaranteed shifts are set with Edit on the Staff page.'
                : 'Your guaranteed shifts are already included. Ask a manager to change them.'}
            </p>
          )}
          <WeekGrid label="Usual week" value={weekly} onChange={setWeekly} guaranteed={guaranteed} />
          <button type="button" className={`${buttonClass} mt-4`} disabled={busy} onClick={saveUsual}>
            Save usual week
          </button>
        </section>

        <section className={cardClass}>
          <h3 className="font-semibold text-gray-800">2. Confirm the month</h3>
          <p className="text-sm text-gray-500 mb-4">
            Please confirm by the 15th of the month before. Tap any dates you can&apos;t work.
          </p>
          <MonthPicker month={month} onChange={(m) => { setMonth(m); setNotice(null) }} />
          <div className="grid grid-cols-7 gap-1 mt-4 text-center">
            {DAYS.map((d) => <span key={d} className="text-xs text-gray-500">{d.slice(0, 3)}</span>)}
            {datesIn(month).map((date, i) => {
              const off = offDates.includes(date)
              return (
                <button
                  key={date}
                  type="button"
                  disabled={locked || monthly === undefined}
                  aria-pressed={off}
                  aria-label={`${formatDate(date)}${off ? ', off' : ''}`}
                  style={i === 0 ? { gridColumnStart: weekday(date) + 1 } : undefined}
                  onClick={() => setOffDates(off ? offDates.filter((d) => d !== date) : [...offDates, date])}
                  className={`h-11 rounded-lg text-sm border disabled:opacity-60 ${
                    off
                      ? 'bg-red-600 border-red-600 text-white font-semibold'
                      : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  {Number(date.slice(8))}
                  {off && <span className="block text-[10px] leading-none">Off</span>}
                </button>
              )
            })}
          </div>
          {locked ? (
            <p className="text-sm text-gray-600 mt-4">
              This schedule is already posted. Please talk to a manager about changes.
            </p>
          ) : (
            <>
              <button
                type="button"
                className={`${buttonClass} mt-4`}
                disabled={busy || monthly === undefined || !hasUsual}
                onClick={confirmMonth}
              >
                {monthly ? 'Update' : 'Confirm'} {formatMonth(month)}
              </button>
              <p className="text-sm text-gray-500 mt-2">{hint}</p>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
