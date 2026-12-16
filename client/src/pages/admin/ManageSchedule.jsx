import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  FieldPath, deleteField, getDoc, runTransaction, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { appDoc, appIds, db, fnName, functions } from '../../firebase/config'
import { useList, useRecord } from '../../scheduling/data'
import { generateSchedule, neighbourMonths } from '../../scheduling/generate'
import { reasonsAgainst } from '../../scheduling/suggest'
import {
  HOME_ID, JOBS, SHIFTS, SHIFT_IDS, TEAMS, addMonths, assignedTo, currentMonth, datesIn,
  customTimes, findProblems, shiftsOf, formatDate, formatMonth, formatTimes, openSpots, scheduleId, shiftsThrough, startDate, timesFor, usualTimes,
} from '../../scheduling/rules'
import { sentAt } from '../../components/scheduling/CallOutAlerts'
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
  rest: 'Back to back, not enough rest',
  unavailable: 'Not available',
  allNurses: 'All nurses',
  inactive: 'No longer active',
}

/** Names travel with the posted copy, because staff can't read each other's records. */
const peopleIn = (assignments, staff) => {
  const used = new Set(Object.values(assignments).flatMap((day) => SHIFT_IDS.flatMap((s) => day[s] ?? [])))
  return Object.fromEntries(staff.filter((p) => used.has(p.id)).map((p) => [p.id, { name: p.name, job: p.job }]))
}
const sameAssignments = (month, a, b) => {
  const describe = (all, d, s) =>
    assignedTo(all, d, s).map((id) => {
      const own = customTimes(all, d, s, id)
      return own ? `${id} ${own.from}-${own.to}` : id
    }).sort().join()
  return datesIn(month).every((d) => SHIFT_IDS.every((s) => describe(a, d, s) === describe(b, d, s)))
}

const withoutKey = (object, key) => Object.fromEntries(Object.entries(object ?? {}).filter(([k]) => k !== key))
/** Update arguments that replace one shift's people, and hours for anyone working different ones. */
const shiftUpdate = (date, shift, ids, times) => [
  new FieldPath('assignments', date, shift), ids,
  new FieldPath('assignments', date, 'times', shift), Object.fromEntries(Object.entries(times ?? {}).filter(([id]) => ids.includes(id))),
]

/** Emails staff from the website's address. Saving never waits on email, so a failure only changes the message. */
const emailStaff = async (name, args) => {
  try {
    return (await httpsCallable(functions, fnName(name))({ ...appIds, ...args })).data
  } catch (err) {
    console.error('Staff email failed:', err)
    return null
  }
}
const decisionNote = (result) =>
  !result ? ' The email to them did not send.' : result.noEmail ? ' They have no email address, so tell them yourself.' : ' They were emailed.'

/** People whose shifts or hours differ between two copies of a month. */
const changedPeople = (month, before, after) => {
  const describe = (all, id) => shiftsOf(all, id).filter((s) => s.date.startsWith(month))
    .map((s) => `${s.date} ${s.shift} ${JSON.stringify(customTimes(all, s.date, s.shift, id) ?? '')}`).join()
  const ids = new Set([before, after].flatMap((all) => Object.values(all).flatMap((day) => SHIFT_IDS.flatMap((s) => day?.[s] ?? []))))
  return [...ids].filter((id) => describe(before, id) !== describe(after, id))
}

const WEEKLY = ['overtime', 'limit'] // Problems about a person's week, not one day

function Stat({ value, label, bad }) {
  return (
    <p className="text-sm text-gray-600">
      <strong className={`block text-2xl ${bad ? 'text-red-700' : 'text-gray-800'}`}>{value}</strong>
      {label}
    </p>
  )
}

/** `start` is a date to open on, used when a manager reviews a call-out. */
export default function ManageSchedule({ start }) {
  const [month, setMonth] = useState(start ? start.slice(0, 7) : addMonths(currentMonth(), 1))
  const [previous, next] = neighbourMonths(month)
  const staff = useList('staff')
  const usual = useList('availability')
  const monthly = useList('monthAvailability', 'month', month)
  const nextMonthly = useList('monthAvailability', 'month', addMonths(month, 1))
  const requests = useList('shiftRequests', 'month', month)
  const callOutRequests = useList('callOutRequests', 'month', month)
  const schedule = useRecord('schedules', scheduleId(month))
  const before = useRecord('schedules', scheduleId(previous))
  const after = useRecord('schedules', scheduleId(next))
  const published = useRecord('published', scheduleId(month))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const [approving, setApproving] = useState(false)
  const [reviewed, setReviewed] = useState(false)
  const [sendEmails, setSendEmails] = useState(true)
  const [selected, setSelected] = useState(start ?? `${month}-01`)
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [personId, setPersonId] = useState('')
  const panelRef = useRef(null)

  const ready = [staff, usual, monthly, nextMonthly, requests, callOutRequests, schedule, before, after, published].every((x) => x !== undefined)
  const existing = useMemo(
    () => ({ ...(before?.assignments ?? {}), ...(after?.assignments ?? {}) }),
    [before, after]
  )
  const usualOf = useMemo(() => Object.fromEntries((usual ?? []).map((u) => [u.id, u])), [usual])
  const weekly = useMemo(() => {
    const byStaff = (list) => Object.fromEntries((list ?? []).map((m) => [m.staffId, m]))
    const [now, later] = [byStaff(monthly), byStaff(nextMonthly)]
    return Object.fromEntries((staff ?? []).map((p) => [p.id, shiftsThrough(p, usualOf[p.id], now[p.id], month, later[p.id])]))
  }, [staff, usualOf, monthly, nextMonthly, month])
  const offDates = useMemo(() => {
    const off = {}
    for (const m of [...(monthly ?? []), ...(nextMonthly ?? [])]) (off[m.staffId] ??= []).push(...(m.offDates ?? []))
    return off
  }, [monthly, nextMonthly])
  const callOuts = useMemo(() => Object.values(schedule?.callOuts ?? {}), [schedule])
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
  const unconfirmed = active.filter((p) => !(monthly ?? []).some((m) => m.staffId === p.id))
  const hasShifts = (p) => !usualOf[p.id]?.varies && Object.values(usualOf[p.id]?.weekly ?? {}).some((shifts) => shifts.length)
  const waiting = [
    { people: unconfirmed.filter((p) => !hasShifts(p)), text: (n) => `No availability yet for ${n}. A draft gives them only guaranteed shifts` },
    { people: unconfirmed.filter(hasShifts), text: (n) => `Using the usual week for ${n} who haven't confirmed` },
  ].filter((group) => group.people.length)
  const changed = Boolean(schedule && published && !sameAssignments(month, schedule.assignments, published.assignments))

  const createDraft = () => {
    // A new draft keeps the call-out history and doesn't book those people that day
    const away = { ...offDates }
    for (const c of callOuts) away[c.staffId] = [...(away[c.staffId] ?? []), startDate(c.date, c.times ?? usualTimes(c.shift))]
    if (schedule && !window.confirm(`Replace the ${formatMonth(month)} draft? Changes you made by hand will be lost.`)) return
    act(
      () =>
        setDoc(appDoc('schedules', scheduleId(month)), {
          homeId: HOME_ID,
          month,
          assignments: generateSchedule({ month, staff, weekly, offDates: away, existing }),
          callOuts: schedule?.callOuts ?? {},
          updatedAt: serverTimestamp(),
        }),
      'Draft created. Staff can\'t see it until you approve it.'
    )
  }
  const setCell = (date, shift, ids, times) => {
    setReviewed(false)
    act(() =>
      updateDoc(
        appDoc('schedules', scheduleId(month)),
        ...shiftUpdate(date, shift, ids, times),
        'updatedAt', serverTimestamp()
      ))
  }
  const approve = async () => {
    const before = published?.assignments
    let saved
    let posted = false
    await act(async () => {
      // Post what is saved, not what this screen last showed
      saved = (await getDoc(appDoc('schedules', scheduleId(month)))).data()
      await setDoc(appDoc('published', scheduleId(month)), {
        homeId: HOME_ID,
        month,
        assignments: saved.assignments,
        people: peopleIn(saved.assignments, staff),
        publishedAt: serverTimestamp(),
      })
      setApproving(false)
      setReviewed(false)
      posted = true
    })
    if (!posted) return
    const text = `${formatMonth(month)} is posted. Staff can see it when they sign in.`
    if (!sendEmails) return setNotice({ text })
    // A first posting goes to everyone; later ones only to people whose shifts changed
    const staffIds = before ? changedPeople(month, before, saved.assignments) : undefined
    if (staffIds && !staffIds.length) return setNotice({ text: `${text} Nobody's shifts changed, so no emails were sent.` })
    setNotice({ text: `${text} Emailing staff...` })
    const result = await emailStaff('sendScheduleEmails', { month, ...(staffIds ? { staffIds } : {}) })
    if (!result) return setNotice({ error: true, text: `${text} The emails to staff did not send. Please try posting again later.` })
    setNotice({
      error: result.failed > 0,
      text: `${text} Emailed ${result.sent} ${result.sent === 1 ? 'person' : 'people'}${staffIds ? ' whose shifts changed' : ''}.`
        + `${result.failed ? ` ${result.failed} did not send.` : ''}${result.skipped ? ` ${result.skipped} have no email address.` : ''}`,
    })
  }

  // Changes the draft and the posted copy together, so staff see it at once
  const callOutId = (date, shift, staffId) => `${date}_${shift}_${staffId}`
  const changeBoth = (requestId, change) =>
    runTransaction(db, async (tx) => {
      const requestRef = appDoc('callOutRequests', requestId)
      const request = (await tx.get(requestRef)).data()
      const draftRef = appDoc('schedules', scheduleId(month))
      const postedRef = appDoc('published', scheduleId(month))
      const draft = (await tx.get(draftRef)).data()
      const posted = (await tx.get(postedRef)).data()
      change({ tx, draftRef, postedRef, draft, posted, requestRef, request })
    })
  const nameOf = (id) => staff.find((p) => p.id === id)?.name ?? 'This person'

  // Also used to confirm a call-out the employee sent
  const callOut = async (date, shift, staffId, sent = false) => {
    if (!window.confirm(`${nameOf(staffId)} called out of ${SHIFTS[shift].name} on ${formatDate(date)}? Staff will see the open spot right away.`)) return
    setReviewed(false)
    let saved = false
    await act(async () => { await changeBoth(callOutId(date, shift, staffId), ({ tx, draftRef, postedRef, draft, posted, requestRef, request }) => {
      if (sent && request?.status !== 'pending') {
        throw Object.assign(new Error('Call-out changed'), { userMessage: 'They cancelled this call-out, or someone already answered it.' })
      }
      const remove = (all) => shiftUpdate(
        date, shift, assignedTo(all, date, shift).filter((id) => id !== staffId), all[date]?.times?.[shift]
      )
      const own = customTimes(posted.assignments, date, shift, staffId) ?? null
      tx.update(
        draftRef, ...remove(draft.assignments),
        new FieldPath('callOuts', callOutId(date, shift, staffId)), { date, shift, staffId, times: own, recordedAt: new Date().toISOString() },
        'updatedAt', serverTimestamp()
      )
      tx.update(postedRef, ...remove(posted.assignments), 'publishedAt', serverTimestamp())
      // Tells the employee they're off, whether or not they sent it from their page
      tx.set(requestRef, { createdAt: serverTimestamp(), ...request, month, date, shift, staffId, status: 'confirmed', decidedAt: serverTimestamp() })
    }); saved = true })
    if (!saved) return
    const text = `${nameOf(staffId)} is off that shift. The open spot is on the posted schedule.`
    if (!sent) return setNotice({ text })
    setNotice({ text: text + decisionNote(await emailStaff('sendDecisionEmail', { kind: 'callOut', id: callOutId(date, shift, staffId) })) })
  }
  const undoCallOut = ({ date, shift, staffId, times: own }) => {
    setReviewed(false)
    act(() => changeBoth(callOutId(date, shift, staffId), ({ tx, draftRef, postedRef, draft, posted, requestRef }) => {
      const restore = (all) => shiftUpdate(
        date, shift, [...assignedTo(all, date, shift).filter((id) => id !== staffId), staffId],
        { ...withoutKey(all[date]?.times?.[shift], staffId), ...(own ? { [staffId]: own } : {}) }
      )
      const person = staff.find((p) => p.id === staffId)
      tx.update(
        draftRef, ...restore(draft.assignments),
        new FieldPath('callOuts', callOutId(date, shift, staffId)), deleteField(), 'updatedAt', serverTimestamp()
      )
      tx.update(
        postedRef, ...restore(posted.assignments),
        new FieldPath('people', staffId), { name: person.name, job: person.job }, 'publishedAt', serverTimestamp()
      )
      tx.delete(requestRef)
    }), `${nameOf(staffId)} is back on that shift. If someone was covering, remove them and post the change.`)
  }

  const answerCallOut = async (request, status, text) => {
    let saved = false
    await act(async () => {
      await updateDoc(appDoc('callOutRequests', request.id), { status, decidedAt: serverTimestamp() })
      saved = true
    })
    if (saved) setNotice({ text: text + decisionNote(await emailStaff('sendDecisionEmail', { kind: 'callOut', id: request.id })) })
  }

  const spotFor = (all, { date, shift }) => openSpots(month, all).find((s) => s.date === date && s.shift === shift)
  const decide = async (request, accept) => {
    const offered = accept && spotFor(published.assignments, request)
    if (offered?.partial && !window.confirm(`This spot is only ${formatTimes(offered)}. Approve ${nameOf(request.staffId)} for those hours?`)) return
    let saved = false
    await act(async () => {
      const requestRef = appDoc('shiftRequests', request.id)
      const draftRef = appDoc('schedules', scheduleId(month))
      const postedRef = appDoc('published', scheduleId(month))
      await runTransaction(db, async (tx) => {
        if (accept) {
          const draft = (await tx.get(draftRef)).data()
          const posted = (await tx.get(postedRef)).data()
          const { date, shift, staffId } = request
          const spots = [draft, posted].map((d) => spotFor(d.assignments, request))
          // The hours must still be the ones just approved
          if (!offered || spots.some((s) => s?.from !== offered.from || s?.to !== offered.to)) {
            throw Object.assign(new Error('Spot changed'), {
              userMessage: 'That spot was filled or its hours changed. Check the day, post any changes, then try again.',
            })
          }
          const fill = (all) => shiftUpdate(
            date, shift, [...assignedTo(all, date, shift), staffId],
            { ...all[date]?.times?.[shift], ...(offered.partial ? { [staffId]: { from: offered.from, to: offered.to } } : {}) }
          )
          const person = staff.find((p) => p.id === staffId)
          tx.update(draftRef, ...fill(draft.assignments), 'updatedAt', serverTimestamp())
          tx.update(
            postedRef,
            ...fill(posted.assignments),
            new FieldPath('people', staffId), { name: person.name, job: person.job },
            'publishedAt', serverTimestamp()
          )
        }
        tx.update(requestRef, { status: accept ? 'approved' : 'declined', decidedAt: serverTimestamp() })
      })
      saved = true
    })
    if (!saved) return
    const text = accept ? 'Request approved and the posted schedule is updated.' : 'Request declined.'
    setNotice({ text: text + decisionNote(await emailStaff('sendDecisionEmail', { kind: 'shiftRequest', id: request.id })) })
  }

  const context = { assignments, staff: staff ?? [], weekly, offDates, callOuts }
  const counts = Object.entries(PROBLEM_NAMES)
    .map(([type, name]) => ({ type, name, items: problems.filter((p) => p.type === type) }))
    .filter((group) => group.items.length)
  const byDay = {}
  for (const p of problems) if (!WEEKLY.includes(p.type)) (byDay[`${p.date}/${p.team}`] ??= []).push(p)
  const problemsFor = (date, team) => byDay[`${date}/${team}`] ?? []
  const teamIds = Object.keys(TEAMS)
  const totalShifts = datesIn(month).length * teamIds.length
  const overtime = problems.filter((p) => p.type === 'overtime')
  const overtimePeople = new Set(overtime.map((p) => p.staffId)).size
  const countOf = (type) => problems.filter((p) => p.type === type).length

  const selectDay = (date) => {
    setSelected(date)
    // On small screens the panel sits below the calendar
    if (window.innerWidth < 1280) setTimeout(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const pendingCallOuts = (callOutRequests ?? []).filter((r) => r.status === 'pending').sort((a, b) => a.id.localeCompare(b.id))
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
                {waiting.map(({ people, text }) => (
                  <details key={text(0)}>
                    <summary className="cursor-pointer py-1">{text(people.length)}</summary>
                    <p className="max-h-32 overflow-y-auto">{people.map((p) => p.name).sort().join(', ')}</p>
                  </details>
                ))}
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

          {pendingCallOuts.length > 0 && schedule && published && (
            <section className={`${cardClass} mb-5 !border-red-700`}>
              <h3 className="font-semibold text-gray-800 mb-2">Call-outs to confirm</h3>
              <ul className="divide-y divide-gray-100">
                {pendingCallOuts.map((r) => {
                  const working = assignedTo(published.assignments, r.date, r.shift).includes(r.staffId)
                  return (
                    <li key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <span className="text-gray-800">
                        <strong>{nameOf(r.staffId)}</strong> can&apos;t work {formatDate(r.date)}, {SHIFTS[r.shift].name} {formatTimes(timesFor(published.assignments, r.date, r.shift, r.staffId))}
                        <span className="block text-gray-600">{working ? `Sent ${sentAt(r)}` : 'They are already off this shift.'}</span>
                      </span>
                      {working ? (
                        <span className="flex flex-wrap gap-2">
                          <button type="button" className={buttonClass} disabled={busy} onClick={() => { selectDay(r.date); callOut(r.date, r.shift, r.staffId, true) }}>Confirm call-out</button>
                          <button type="button" className={quietButtonClass} disabled={busy} onClick={() => answerCallOut(r, 'kept', `${nameOf(r.staffId)} stays on that shift. Their page asks them to call.`)}>Keep on shift</button>
                        </span>
                      ) : (
                        <button type="button" className={quietButtonClass} disabled={busy} onClick={() => answerCallOut(r, 'confirmed', 'Cleared.')}>Clear</button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {pending.length > 0 && schedule && published && (
            <section className={`${cardClass} mb-5`}>
              <h3 className="font-semibold text-gray-800 mb-2">Open shift requests</h3>
              <ul className="divide-y divide-gray-100">
                {pending.map((r) => {
                  const person = staff.find((p) => p.id === r.staffId)
                  if (!person) return null
                  const hours = spotFor(published.assignments, r) ?? usualTimes(r.shift)
                  const reasons = reasonsAgainst(context, person, r.date, r.shift, hours).filter((x) => x !== 'not available')
                  return (
                    <li key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <span className="text-gray-800">
                        <strong>{person.name}</strong> ({JOBS[person.job]}), {formatDate(r.date)}, {SHIFTS[r.shift].name} {formatTimes(hours)}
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
              <label className="flex items-start gap-2 text-sm text-gray-800 mt-2">
                <input type="checkbox" className="w-5 h-5 accent-[#387A74]" checked={sendEmails} onChange={(e) => setSendEmails(e.target.checked)} />
                {published ? 'Email the people whose shifts changed, with their new list' : 'Email all staff that it\'s posted, with their own shifts'}
              </label>
              <div className="flex flex-wrap gap-2 mt-4">
                <button type="button" className={buttonClass} disabled={busy || (problems.length > 0 && !reviewed)} onClick={approve}>
                  Post {formatMonth(month)} for all staff
                </button>
                <button type="button" className={quietButtonClass} onClick={() => setApproving(false)}>Cancel</button>
              </div>
            </section>
          )}

          {schedule && overtime.length > 0 && (
            <section role="alert" className={`${cardClass} mb-5 !border-red-700 !bg-red-50`}>
              <h3 className="font-semibold text-red-800">
                Overtime in this {published && !changed ? 'schedule' : 'draft'}: {overtimePeople} {overtimePeople === 1 ? 'person' : 'people'}
              </h3>
              <p className="text-sm text-gray-700">A draft uses overtime only when nobody else can work. Change any you don&apos;t want.</p>
              <ul className="mt-2 max-h-64 overflow-y-auto divide-y divide-red-200 text-sm text-gray-800">
                {overtime.map((p) => (
                  <li key={`${p.staffId}/${p.date}`} className="flex flex-wrap items-center justify-between gap-x-3 py-1.5">
                    {p.message}
                    <button type="button" className="text-red-800 font-semibold underline py-1" aria-label={`Show shifts for ${nameOf(p.staffId)}`} onClick={() => setPersonId(p.staffId)}>Show shifts</button>
                  </li>
                ))}
              </ul>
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
                  busy={busy}
                  onChange={(shift, ids, times) => setCell(selected, shift, ids, times)}
                  canCallOut={(shift, id) => Boolean(published) && assignedTo(published.assignments, selected, shift).includes(id)}
                  onCallOut={(shift, id) => callOut(selected, shift, id)}
                  onUndoCallOut={undoCallOut}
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
