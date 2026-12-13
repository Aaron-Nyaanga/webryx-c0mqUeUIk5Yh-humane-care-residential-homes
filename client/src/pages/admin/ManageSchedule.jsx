import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  FieldPath, getDoc, runTransaction, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore'
import { appDoc, db } from '../../firebase/config'
import { useList, useRecord } from '../../scheduling/data'
import { generateSchedule, neighbourMonths } from '../../scheduling/generate'
import { reasonsAgainst } from '../../scheduling/suggest'
import {
  HOME_ID, JOBS, SHIFTS, SHIFT_IDS, TEAMS, addMonths, assignedTo, currentMonth, datesIn,
  findProblems, formatDate, formatMonth, openSpots, scheduleId,
} from '../../scheduling/rules'
import HoursTable from '../../components/scheduling/HoursTable'
import DayPanel from '../../components/scheduling/DayPanel'
import MonthCalendar from '../../components/scheduling/MonthCalendar'
import { MonthPicker, Notice, buttonClass, cardClass, inputClass, quietButtonClass } from '../../components/scheduling/ui'

const PROBLEM_NAMES = {
  nurse: 'Needs a nurse',
  open: 'Open spots',
  cover: 'Only 1 person from 9am to 5pm',
  extra: 'Too many people',
  overtime: 'Overtime',
  limit: 'Over weekly limit',
  rest: 'Not enough rest',
  unavailable: 'Not available',
  allNurses: 'All nurses',
  inactive: 'No longer active',
}

/** Names travel with the posted copy, because staff can't read each other's records. */
const peopleIn = (assignments, staff) => {
  const used = new Set(Object.values(assignments).flatMap((day) => Object.values(day).flat()))
  return Object.fromEntries(staff.filter((p) => used.has(p.id)).map((p) => [p.id, { name: p.name, job: p.job }]))
}
const sameAssignments = (month, a, b) =>
  datesIn(month).every((d) =>
    SHIFT_IDS.every((s) => [...assignedTo(a, d, s)].sort().join() === [...assignedTo(b, d, s)].sort().join()))

const WEEKLY = ['overtime', 'limit'] // Problems about a person's week, not one day

function Stat({ value, label, bad }) {
  return (
    <p className="text-sm text-gray-600">
      <strong className={`block text-2xl ${bad ? 'text-red-700' : 'text-gray-800'}`}>{value}</strong>
      {label}
    </p>
  )
}

export default function ManageSchedule() {
  const [month, setMonth] = useState(addMonths(currentMonth(), 1))
  const [previous, next] = neighbourMonths(month)
  const staff = useList('staff')
  const usual = useList('availability')
  const monthly = useList('monthAvailability', 'month', month)
  const requests = useList('shiftRequests', 'month', month)
  const schedule = useRecord('schedules', scheduleId(month))
  const before = useRecord('schedules', scheduleId(previous))
  const after = useRecord('schedules', scheduleId(next))
  const published = useRecord('published', scheduleId(month))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const [approving, setApproving] = useState(false)
  const [reviewed, setReviewed] = useState(false)
  const [selected, setSelected] = useState(`${month}-01`)
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [personId, setPersonId] = useState('')
  const panelRef = useRef(null)

  const ready = [staff, usual, monthly, requests, schedule, before, after, published].every((x) => x !== undefined)
  const existing = useMemo(
    () => ({ ...(before?.assignments ?? {}), ...(after?.assignments ?? {}) }),
    [before, after]
  )
  const weekly = useMemo(() => Object.fromEntries((usual ?? []).map((u) => [u.id, u.weekly ?? {}])), [usual])
  const offDates = useMemo(
    () => Object.fromEntries((monthly ?? []).map((m) => [m.staffId, m.offDates ?? []])),
    [monthly]
  )
  const assignments = useMemo(() => ({ ...existing, ...(schedule?.assignments ?? {}) }), [existing, schedule])
  const problems = useMemo(
    () => (ready && schedule ? findProblems({ month, assignments, staff, weekly, offDates }) : []),
    [ready, schedule, month, assignments, staff, weekly, offDates]
  )

  const changeMonth = (m) => {
    setMonth(m)
    setSelected(`${m}-01`)
    setNotice(null)
    setApproving(false)
  }
  const act = async (action, text) => {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      if (text) setNotice({ text })
    } catch (err) {
      console.error('Schedule action failed:', err)
      setNotice({ error: true, text: err.userMessage ?? 'That could not be saved. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  const active = (staff ?? []).filter((p) => p.active !== false)
  const unconfirmed = active.filter((p) => !(p.id in offDates))
  const changed = Boolean(schedule && published && !sameAssignments(month, schedule.assignments, published.assignments))

  const createDraft = () => {
    if (schedule && !window.confirm(`Replace the ${formatMonth(month)} draft? Changes you made by hand will be lost.`)) return
    act(
      () =>
        setDoc(appDoc('schedules', scheduleId(month)), {
          homeId: HOME_ID,
          month,
          assignments: generateSchedule({ month, staff, weekly, offDates, existing }),
          updatedAt: serverTimestamp(),
        }),
      'Draft created. Staff can\'t see it until you approve it.'
    )
  }
  const setCell = (date, shift, ids) => {
    setReviewed(false)
    act(() =>
      updateDoc(
        appDoc('schedules', scheduleId(month)),
        new FieldPath('assignments', date, shift), ids,
        'updatedAt', serverTimestamp()
      ))
  }
  const approve = () =>
    act(async () => {
      // Post what is saved, not what this screen last showed
      const saved = (await getDoc(appDoc('schedules', scheduleId(month)))).data()
      await setDoc(appDoc('published', scheduleId(month)), {
        homeId: HOME_ID,
        month,
        assignments: saved.assignments,
        people: peopleIn(saved.assignments, staff),
        publishedAt: serverTimestamp(),
      })
      setApproving(false)
      setReviewed(false)
    }, `${formatMonth(month)} is posted. Staff can see it when they sign in.`)

  const decide = (request, accept) =>
    act(async () => {
      const requestRef = appDoc('shiftRequests', request.id)
      const draftRef = appDoc('schedules', scheduleId(month))
      const postedRef = appDoc('published', scheduleId(month))
      await runTransaction(db, async (tx) => {
        if (accept) {
          const draft = (await tx.get(draftRef)).data()
          const posted = (await tx.get(postedRef)).data()
          const { date, shift, staffId } = request
          const isOpen = (a) => openSpots(month, a).some((s) => s.date === date && s.shift === shift)
          if (!isOpen(draft.assignments) || !isOpen(posted.assignments)) {
            throw Object.assign(new Error('Spot taken'), { userMessage: 'That spot is already filled.' })
          }
          const path = new FieldPath('assignments', date, shift)
          const person = staff.find((p) => p.id === staffId)
          tx.update(draftRef, path, [...assignedTo(draft.assignments, date, shift), staffId], 'updatedAt', serverTimestamp())
          tx.update(
            postedRef,
            path, [...assignedTo(posted.assignments, date, shift), staffId],
            new FieldPath('people', staffId), { name: person.name, job: person.job },
            'publishedAt', serverTimestamp()
          )
        }
        tx.update(requestRef, { status: accept ? 'approved' : 'declined', decidedAt: serverTimestamp() })
      })
    }, accept ? 'Request approved and the posted schedule is updated.' : 'Request declined.')

  const context = { assignments, staff: staff ?? [], weekly, offDates }
  const counts = Object.entries(PROBLEM_NAMES)
    .map(([type, name]) => ({ type, name, items: problems.filter((p) => p.type === type) }))
    .filter((group) => group.items.length)
  const byDay = {}
  for (const p of problems) if (!WEEKLY.includes(p.type)) (byDay[`${p.date}/${p.team}`] ??= []).push(p)
  const problemsFor = (date, team) => byDay[`${date}/${team}`] ?? []
  const teamIds = Object.keys(TEAMS)
  const totalShifts = datesIn(month).length * teamIds.length
  const countOf = (type) => problems.filter((p) => p.type === type).length

  const selectDay = (date) => {
    setSelected(date)
    // On small screens the panel sits below the calendar
    if (window.innerWidth < 1280) setTimeout(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const pending = (requests ?? []).filter((r) => r.status === 'pending').sort((a, b) => a.id.localeCompare(b.id))

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Schedule</h2>
          <p className="text-sm text-gray-600">
            {!ready ? 'Loading...' : !schedule ? 'No draft yet' : !published ? 'Draft, only managers can see it' : changed ? 'Posted, with changes staff can\'t see yet' : 'Posted'}
          </p>
        </div>
        <MonthPicker month={month} onChange={changeMonth} />
      </div>
      <Notice notice={notice} />

      {ready && (
        <>
          <section className={`${cardClass} mb-5`}>
            <h3 className="font-semibold text-gray-800">Availability</h3>
            {!active.length ? (
              <p className="text-sm text-gray-600">Add your staff first, on the Staff page.</p>
            ) : (
              <div className="text-sm text-gray-600">
                <p>{active.length - unconfirmed.length} of {active.length} confirmed for {formatMonth(month)}.</p>
                {unconfirmed.length > 0 && (
                  <details>
                    <summary className="cursor-pointer py-1">Using the usual week for {unconfirmed.length} who haven&apos;t confirmed</summary>
                    <p className="max-h-32 overflow-y-auto">{unconfirmed.map((p) => p.name).sort().join(', ')}</p>
                  </details>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-2 mt-4">
              <button type="button" className={schedule ? quietButtonClass : buttonClass} disabled={busy || !active.length} onClick={createDraft}>
                {schedule ? 'Create a new draft' : 'Create draft'}
              </button>
              {schedule && (!published || changed) && !approving && (
                <button type="button" className={buttonClass} disabled={busy} onClick={() => setApproving(true)}>
                  {published ? 'Post changes' : 'Approve and post'}
                </button>
              )}
              {published && <Link to={`/staff?month=${month}`} className={quietButtonClass}>See what staff see</Link>}
            </div>
          </section>

          {pending.length > 0 && schedule && published && (
            <section className={`${cardClass} mb-5`}>
              <h3 className="font-semibold text-gray-800 mb-2">Open shift requests</h3>
              <ul className="divide-y divide-gray-100">
                {pending.map((r) => {
                  const person = staff.find((p) => p.id === r.staffId)
                  if (!person) return null
                  const reasons = reasonsAgainst(context, person, r.date, r.shift).filter((x) => x !== 'not available')
                  return (
                    <li key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <span className="text-gray-800">
                        <strong>{person.name}</strong> ({JOBS[person.job]}), {formatDate(r.date)}, {SHIFTS[r.shift].name} {SHIFTS[r.shift].time}
                        {reasons.length > 0 && <span className="block text-red-700">Check first: {reasons.join(', ')}</span>}
                      </span>
                      <span className="flex gap-2">
                        <button type="button" className={buttonClass} disabled={busy} onClick={() => decide(r, true)}>Approve</button>
                        <button type="button" className={quietButtonClass} disabled={busy} onClick={() => decide(r, false)}>Decline</button>
                      </span>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {approving && schedule && (
            <section className={`${cardClass} mb-5 border-[#387A74]`}>
              <h3 className="font-semibold text-gray-800 mb-2">
                {problems.length ? `Review before posting (${problems.length})` : 'Ready to post'}
              </h3>
              {counts.map(({ type, name, items }) => (
                <details key={type} className="border-t border-gray-100 py-2 text-sm">
                  <summary className="cursor-pointer text-gray-800">{name}: {items.length}</summary>
                  <ul className="mt-2 pl-4 text-gray-600 space-y-1">
                    {items.map((p, i) => <li key={i}>{WEEKLY.includes(type) ? p.message : `${formatDate(p.date)}: ${p.message}`}</li>)}
                  </ul>
                </details>
              ))}
              {problems.length > 0 && (
                <label className="flex items-start gap-2 text-sm text-gray-800 mt-2">
                  <input type="checkbox" className="w-5 h-5 accent-[#387A74]" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                  I reviewed these, including any shifts without a nurse and any overtime.
                </label>
              )}
              <div className="flex flex-wrap gap-2 mt-4">
                <button type="button" className={buttonClass} disabled={busy || (problems.length > 0 && !reviewed)} onClick={approve}>
                  Post {formatMonth(month)} for all staff
                </button>
                <button type="button" className={quietButtonClass} onClick={() => setApproving(false)}>Cancel</button>
              </div>
            </section>
          )}

          {schedule && (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr] gap-5 items-start">
              <div>
                <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
                  <div className="flex flex-wrap gap-6">
                    <Stat value={`${totalShifts - Object.keys(byDay).length} of ${totalShifts}`} label="shifts covered" />
                    <Stat value={countOf('nurse')} label="need a nurse" bad={countOf('nurse') > 0} />
                    <Stat value={countOf('open')} label="other open shifts" bad={countOf('open') > 0} />
                    <Stat value={countOf('overtime')} label="weeks with overtime" bad={countOf('overtime') > 0} />
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-2 text-sm text-gray-700">
                      <input type="checkbox" className="w-5 h-5 accent-[#387A74]" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
                      Needs attention
                    </label>
                    <select aria-label="Show one person's shifts" className={`${inputClass} !w-44`} value={personId} onChange={(e) => setPersonId(e.target.value)}>
                      <option value="">Everyone</option>
                      {[...active].sort((a, b) => a.name.localeCompare(b.name)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </div>
                </div>
                <MonthCalendar
                  month={month}
                  assignments={assignments}
                  selected={selected}
                  onSelect={selectDay}
                  problemsFor={problemsFor}
                  onlyProblems={onlyProblems}
                  personId={personId}
                />
              </div>

              <div className="scroll-mt-4 xl:row-span-2" ref={panelRef}>
                <DayPanel
                  key={selected}
                  date={selected}
                  context={context}
                  problems={teamIds.flatMap((team) => problemsFor(selected, team))}
                  onChange={(shift, ids) => setCell(selected, shift, ids)}
                />
              </div>
              <HoursTable month={month} staff={staff} monthAssignments={schedule.assignments} assignments={assignments} />
            </div>
          )}
        </>
      )}
    </div>
  )
}
