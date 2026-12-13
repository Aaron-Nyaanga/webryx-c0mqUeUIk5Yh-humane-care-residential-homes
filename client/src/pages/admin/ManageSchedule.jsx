import { useMemo, useState } from 'react'
import {
  FieldPath, getDoc, runTransaction, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore'
import { appDoc, db } from '../../firebase/config'
import { useList, useRecord } from '../../scheduling/data'
import { generateSchedule, neighbourMonths } from '../../scheduling/generate'
import {
  HOME_ID, JOBS, OVERTIME_AFTER, SHIFTS, SHIFT_IDS, addMonths, assignedTo, breaksRest, currentMonth, datesIn,
  findProblems, formatDate, formatMonth, isAvailable, openSpots, scheduleId, shiftsOf, weekHours,
} from '../../scheduling/rules'
import { MonthPicker, Notice, buttonClass, cardClass, quietButtonClass } from '../../components/scheduling/ui'

const PROBLEM_NAMES = {
  nurse: 'No nurse',
  open: 'Open spots',
  cover: 'Short from 9am to 5pm',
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

function ShiftCell({ date, shift, ids, staff, reasonsFor, onChange }) {
  const byId = Object.fromEntries(staff.map((p) => [p.id, p]))
  const options = staff
    .filter((p) => p.active !== false && !ids.includes(p.id))
    .map((p) => ({ ...p, reasons: reasonsFor(p, date, shift) }))
    .sort((a, b) => a.reasons.length - b.reasons.length || a.name.localeCompare(b.name))
  return (
    <div className="space-y-1">
      {ids.map((id) => (
        <span
          key={id}
          className={`flex items-center justify-between gap-1 rounded-md pl-2 text-sm ${
            byId[id]?.job === 'nurse' ? 'bg-[#387A74] text-white' : 'bg-gray-100 text-gray-800'
          }`}
        >
          <span>{byId[id]?.name ?? 'Unknown'}{byId[id] && <span className="text-xs"> ({JOBS[byId[id].job]})</span>}</span>
          <button
            type="button"
            className="px-2 py-1 text-base leading-none"
            aria-label={`Remove ${byId[id]?.name ?? 'person'} from ${SHIFTS[shift].name} on ${formatDate(date)}`}
            onClick={() => onChange(ids.filter((other) => other !== id))}
          >
            ×
          </button>
        </span>
      ))}
      <select
        value=""
        aria-label={`Add to ${SHIFTS[shift].name} on ${formatDate(date)}`}
        onChange={(e) => onChange([...ids, e.target.value])}
        className="w-full text-xs text-gray-600 border border-dashed border-gray-300 rounded-md px-1 py-1.5 bg-white"
      >
        <option value="">Add...</option>
        {options.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} ({JOBS[p.job]}){p.reasons.length ? ` - ${p.reasons.join(', ')}` : ''}
          </option>
        ))}
      </select>
    </div>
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

  /** Why someone may be a poor fit, shown in the menu. Managers can still choose them. */
  const reasonsFor = (person, date, shift) => {
    const reasons = []
    if (SHIFT_IDS.some((s) => s !== shift && assignedTo(assignments, date, s).includes(person.id))) reasons.push('already working')
    else if (breaksRest(assignments, person.id, date, shift)) reasons.push('not enough rest')
    if (!isAvailable(person, date, shift, weekly, offDates)) reasons.push('not available')
    const hours = weekHours(assignments, person.id, date) + SHIFTS[shift].hours
    if (hours > OVERTIME_AFTER) reasons.push(`overtime: ${hours} hours`)
    else if (hours > person.maxHours) reasons.push(`over limit: ${hours} hours`)
    return reasons
  }

  const counts = Object.entries(PROBLEM_NAMES)
    .map(([type, name]) => ({ type, name, items: problems.filter((p) => p.type === type) }))
    .filter((group) => group.items.length)
  const byDate = {}
  for (const p of problems) if (p.type !== 'overtime' && p.type !== 'limit') (byDate[p.date] ??= []).push(p)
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
              <p className="text-sm text-gray-600">
                {active.length - unconfirmed.length} of {active.length} confirmed for {formatMonth(month)}.
                {unconfirmed.length > 0 && ` Using the usual week for: ${unconfirmed.map((p) => p.name).join(', ')}.`}
              </p>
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
            </div>
          </section>

          {pending.length > 0 && schedule && published && (
            <section className={`${cardClass} mb-5`}>
              <h3 className="font-semibold text-gray-800 mb-2">Open shift requests</h3>
              <ul className="divide-y divide-gray-100">
                {pending.map((r) => {
                  const person = staff.find((p) => p.id === r.staffId)
                  if (!person) return null
                  const reasons = reasonsFor(person, r.date, r.shift).filter((x) => x !== 'not available')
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

          {schedule && (
            <section className={`${cardClass} mb-5`}>
              <h3 className="font-semibold text-gray-800 mb-2">
                {problems.length ? `${problems.length} things to review` : 'Nothing to review'}
              </h3>
              {counts.map(({ type, name, items }) => (
                <details key={type} className="border-t border-gray-100 py-2 text-sm">
                  <summary className="cursor-pointer text-gray-800">{name}: {items.length}</summary>
                  <ul className="mt-2 pl-4 text-gray-600 space-y-1">
                    {items.map((p, i) => (
                      <li key={i}>{type === 'overtime' || type === 'limit' ? p.message : `${formatDate(p.date)}: ${p.message}`}</li>
                    ))}
                  </ul>
                </details>
              ))}
              {approving && (
                <div className="border-t border-gray-200 mt-3 pt-4">
                  {problems.length > 0 && (
                    <label className="flex items-start gap-2 text-sm text-gray-800 mb-3">
                      <input type="checkbox" className="w-5 h-5 accent-[#387A74]" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                      I reviewed these, including any shifts without a nurse and any overtime.
                    </label>
                  )}
                  <div className="flex gap-2">
                    <button type="button" className={buttonClass} disabled={busy || (problems.length > 0 && !reviewed)} onClick={approve}>
                      Post {formatMonth(month)} for all staff
                    </button>
                    <button type="button" className={quietButtonClass} onClick={() => setApproving(false)}>Cancel</button>
                  </div>
                </div>
              )}
            </section>
          )}

          {schedule && (
            <>
              <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-x-auto mb-5">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="bg-gray-50 text-gray-600 text-left">
                    <tr>
                      <th className="px-3 py-2 font-medium">Date</th>
                      {SHIFT_IDS.map((s) => <th key={s} className="px-3 py-2 font-medium w-1/4">{SHIFTS[s].name}, {SHIFTS[s].time}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {datesIn(month).map((date) => (
                      <tr key={date} className="border-t border-gray-200 align-top" data-date={date}>
                        <th scope="row" className="px-3 py-3 text-left font-semibold text-gray-800 w-44">
                          {formatDate(date)}
                          {(byDate[date] ?? []).map((p, i) => (
                            <span key={i} className="block font-normal text-xs text-red-700 mt-1">{p.message}</span>
                          ))}
                        </th>
                        {SHIFT_IDS.map((s) => (
                          <td key={s} className="px-3 py-3">
                            <ShiftCell
                              date={date}
                              shift={s}
                              ids={assignedTo(assignments, date, s)}
                              staff={staff}
                              reasonsFor={reasonsFor}
                              onChange={(ids) => setCell(date, s, ids)}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <section className={cardClass}>
                <h3 className="font-semibold text-gray-800 mb-2">Hours in {formatMonth(month)}</h3>
                <ul className="text-sm text-gray-700 grid sm:grid-cols-2 gap-x-8">
                  {active.map((p) => {
                    const shifts = shiftsOf(schedule.assignments, p.id)
                    const hours = shifts.reduce((sum, s) => sum + SHIFTS[s.shift].hours, 0)
                    return (
                      <li key={p.id} className="flex justify-between border-b border-gray-100 py-1.5">
                        <span>{p.name}</span>
                        <span>{hours} hours, {shifts.length} shifts</span>
                      </li>
                    )
                  })}
                </ul>
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}
