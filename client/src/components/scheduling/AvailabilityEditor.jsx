import { useEffect, useState } from 'react'
import { serverTimestamp, setDoc, writeBatch } from 'firebase/firestore'
import { appDoc, db } from '../../firebase/config'
import { useRecord } from '../../scheduling/data'
import {
  DAYS, addMonths, currentMonth, datesIn, formatDate, formatMonth, scheduleId, shiftsFor, weekday,
} from '../../scheduling/rules'
import ShiftCalendar from './ShiftCalendar'
import WeekGrid from './WeekGrid'
import { MonthPicker, Notice, buttonClass, cardClass, overlapsIn } from './ui'

const anyShifts = (value) => Object.values(value ?? {}).some((shifts) => shifts.length)

/**
 * A usual week plus dates off for one month, or the exact shifts for one month when someone's
 * weeks vary. Used by staff, and by managers on someone's behalf.
 */
export default function AvailabilityEditor({ staffId, isManager = false }) {
  const [month, setMonth] = useState(addMonths(currentMonth(), 1))
  const person = useRecord('staff', staffId)
  const usual = useRecord('availability', staffId)
  const monthly = useRecord('monthAvailability', `${month}_${staffId}`)
  const published = useRecord('published', scheduleId(month))
  const [weekly, setWeekly] = useState({})
  const [offDates, setOffDates] = useState([])
  const [dates, setDates] = useState({})
  const [picked, setPicked] = useState(null) // Until they choose, go by what is saved
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    if (usual === undefined || person === undefined) return
    // Someone who picks dates each month may still have a usual week saved to go back to
    setWeekly(usual?.varies ? usual.weekly : shiftsFor(person ?? {}, usual, null))
  }, [usual, person])
  useEffect(() => {
    setOffDates(monthly?.offDates ?? [])
    setDates(monthly?.dates ?? {})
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
    save(() => setDoc(appDoc('availability', staffId), { weekly, varies: false, updatedAt: serverTimestamp() }), 'Usual week saved.')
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

  const toggleOff = (date) => setOffDates(offDates.includes(date) ? offDates.filter((d) => d !== date) : [...offDates, date])
  const saveDates = () =>
    save(() => {
      const chosen = Object.entries(dates).filter(([, shifts]) => shifts.length)
      const batch = writeBatch(db)
      // Kept in case they go back to a usual week
      batch.set(appDoc('availability', staffId), { weekly: usual?.weekly ?? {}, varies: true, updatedAt: serverTimestamp() })
      batch.set(appDoc('monthAvailability', `${month}_${staffId}`), {
        month,
        staffId,
        offDates: [], // A date left blank is already off
        dates: Object.fromEntries(chosen),
        confirmedAt: serverTimestamp(),
      })
      return batch.commit()
    }, `${formatMonth(month)} saved.`)

  if (usual === undefined || person === undefined) return <p className="text-sm text-gray-500">Loading...</p>
  const locked = Boolean(published) && !isManager
  // Everyone starts with picking dates, unless they already saved a usual week
  const varies = picked ?? usual?.varies ?? !anyShifts(usual?.weekly)
  const hasUsual = !usual?.varies && anyShifts(shiftsFor(person ?? {}, usual, null))
  // Weeks saved before could have overlapping shifts
  const overlaps = DAYS.filter((_, day) => overlapsIn(weekly[day] ?? []).length)
  const confirmed = Boolean(monthly) && Boolean(monthly.dates) === varies
  let hint = varies ? 'Not saved yet.' : 'Not confirmed yet.'
  if (!varies && !hasUsual) hint = 'Save a usual week first.'
  else if (confirmed) hint = `${varies ? 'Saved' : 'Confirmed'}. You can still change it until the schedule is posted.`

  return (
    <div>
      <fieldset className="mb-5">
        <legend className="text-sm font-semibold text-gray-800 mb-2">{isManager ? 'How do they work?' : 'How do you work?'}</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {[[true, 'Different days each week'], [false, 'Same days most weeks']].map(([value, text]) => (
            <label key={text} className="flex items-center gap-2 text-sm text-gray-800 cursor-pointer py-1">
              <input
                type="radio"
                name="week-type"
                className="w-5 h-5 accent-[#387A74]"
                checked={varies === value}
                onChange={() => { setPicked(value); setNotice(null) }}
              />
              {text}
            </label>
          ))}
        </div>
      </fieldset>
      <Notice notice={notice} />
      {varies ? (
        <section className={`${cardClass} max-w-4xl`}>
          <h3 className="font-semibold text-gray-800">Shifts for the month</h3>
          <p className="text-sm text-gray-500 mb-4">
            Choose a shift, then tap every date {isManager ? 'they' : 'you'} can work it. Tap again to remove it. Please finish by the 15th of the month before. Dates left blank won&apos;t be scheduled.
          </p>
          <MonthPicker month={month} onChange={(m) => { setMonth(m); setNotice(null) }} />
          <fieldset disabled={locked || busy || monthly === undefined} className="mt-4 disabled:opacity-60">
            <ShiftCalendar month={month} value={dates} onChange={setDates} />
          </fieldset>
          {locked ? (
            <p className="text-sm text-gray-600 mt-4">
              This schedule is already posted. Please talk to a manager about changes.
            </p>
          ) : (
            <>
              <button type="button" className={`${buttonClass} mt-4`} disabled={busy || monthly === undefined} onClick={saveDates}>
                Save {formatMonth(month)}
              </button>
              <p className="text-sm text-gray-500 mt-2">{hint}</p>
            </>
          )}
        </section>
      ) : (
        <div className="grid lg:grid-cols-2 gap-5 items-start">
          <section className={cardClass}>
            <h3 className="font-semibold text-gray-800">1. Usual week</h3>
            <p className="text-sm text-gray-500 mb-4">
              Check every shift that normally works. You only need to change this when your routine changes.
            </p>
            <WeekGrid label="Usual week" value={weekly} onChange={setWeekly} />
            {overlaps.length > 0 && (
              <p className="text-sm text-red-700 mt-3">Some shifts overlap. Choose one of them for {overlaps.join(', ')}.</p>
            )}
            <button type="button" className={`${buttonClass} mt-4`} disabled={busy || overlaps.length > 0} onClick={saveUsual}>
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
                    onClick={() => toggleOff(date)}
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
                  {confirmed ? 'Update' : 'Confirm'} {formatMonth(month)}
                </button>
                <p className="text-sm text-gray-500 mt-2">{hint}</p>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
