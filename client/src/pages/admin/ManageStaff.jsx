import { useState } from 'react'
import { addDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { appColl, appDoc, appIds, fnName, functions } from '../../firebase/config'
import { useList, useRecord } from '../../scheduling/data'
import { JOBS, SHIFTS, formatDate, formatTimes, usualTimes } from '../../scheduling/rules'
import AvailabilityEditor from '../../components/scheduling/AvailabilityEditor'
import WeekGrid from '../../components/scheduling/WeekGrid'
import { Notice, buttonClass, cardClass, inputClass, isPhone, matchesSearch, quietButtonClass } from '../../components/scheduling/ui'

const blank = { name: '', email: '', phone: '', job: 'dsp', employment: 'part', maxHours: '', guaranteed: {}, active: true }

function StaffForm({ person, onClose, onSaved }) {
  const [form, setForm] = useState({ ...blank, ...person, maxHours: person.maxHours ?? '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value })

  const submit = async (e) => {
    e.preventDefault()
    const maxHours = form.maxHours === '' ? null : Number(form.maxHours)
    const email = form.email.trim().toLowerCase()
    if (!form.name.trim()) return setError('Enter a name.')
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Enter a valid email address.')
    if (person.uid && !email) return setError('Enter an email. They sign in with it.')
    if (maxHours !== null && !(maxHours >= 4 && maxHours <= 84)) return setError('Weekly hours must be between 4 and 84, or blank for no limit.')
    const phone = form.phone.trim()
    if (phone && !isPhone(phone)) return setError('Enter a phone number with area code, or leave it blank.')
    const record = {
      name: form.name.trim(),
      email,
      phone,
      job: form.job,
      employment: form.employment,
      maxHours,
      guaranteed: form.guaranteed,
      active: form.active,
      updatedAt: serverTimestamp(),
    }
    const newLogin = Boolean(person.uid) && email !== person.email
    if (newLogin && !window.confirm(`Change ${person.name}'s login to ${email}? Their old email and password will stop working.`)) return
    setBusy(true)
    let emailed
    if (newLogin) {
      try {
        ({ data: { emailed } } = await httpsCallable(functions, fnName('changeStaffEmail'))({ ...appIds, staffId: person.id, email, sendEmail: true }))
      } catch (err) {
        console.error('Failed to change email:', err)
        const known = ['functions/failed-precondition', 'functions/already-exists', 'functions/invalid-argument'].includes(err.code)
        setError(known ? err.message : 'The email could not be changed. Please try again.')
        setBusy(false)
        return
      }
    }
    try {
      if (person.id) await updateDoc(appDoc('staff', person.id), record)
      else await addDoc(appColl('staff'), { ...record, createdAt: serverTimestamp() })
      if (!newLogin || !person.hasAccess) return onSaved(`${record.name} saved.`)
      onSaved(emailed
        ? `${record.name} saved. We emailed ${email} a link to set a new password.`
        : `${record.name} saved, but the password email didn't send. Click Resend invite.`)
    } catch (err) {
      console.error('Failed to save staff member:', err)
      setError('That could not be saved. Please try again.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className={`${cardClass} mb-6`}>
      <h3 className="font-semibold text-gray-800 mb-4">{person.id ? `Edit ${person.name}` : 'Add a staff member'}</h3>
      <div className="grid sm:grid-cols-2 gap-4 mb-5">
        <label className="text-sm text-gray-700">
          Full name
          <input className={inputClass} value={form.name} onChange={set('name')} />
        </label>
        <label className="text-sm text-gray-700">
          Email
          <input
            type="email"
            className={inputClass}
            value={form.email}
            onChange={set('email')}
          />
          {person.uid && <span className="text-xs text-gray-500">They sign in with this. If you change it, they&apos;ll need to set a new password.</span>}
        </label>
        <label className="text-sm text-gray-700">
          Phone (optional)
          <input type="tel" className={inputClass} value={form.phone} onChange={set('phone')} />
          <span className="text-xs text-gray-500">Only managers see it, next to people who could cover a shift.</span>
        </label>
        <label className="text-sm text-gray-700">
          Job
          <select className={inputClass} value={form.job} onChange={set('job')}>
            {Object.entries(JOBS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700">
          Employment
          <select className={inputClass} value={form.employment} onChange={set('employment')}>
            <option value="full">Full-time</option>
            <option value="part">Part-time</option>
          </select>
        </label>
        <label className="text-sm text-gray-700">
          Most hours per week (optional)
          <input type="number" min="4" max="84" className={inputClass} value={form.maxHours} onChange={set('maxHours')} />
          <span className="text-xs text-gray-500">Leave blank for no limit. Drafts then go over 40 hours only when nobody else can work.</span>
        </label>
        {person.id && (
          <label className="text-sm text-gray-700 flex items-center gap-2">
            <input
              type="checkbox"
              className="w-5 h-5 accent-[#387A74]"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
            />
            Include in new schedules
          </label>
        )}
      </div>
      <h4 className="text-sm font-semibold text-gray-700">Guaranteed shifts</h4>
      <p className="text-sm text-gray-500 mb-2">They get these before anyone else, whenever their own availability includes the shift. Until they enter availability, they get these every week.</p>
      <div className="max-w-xl">
        <WeekGrid label="Guaranteed shifts" value={form.guaranteed} onChange={(guaranteed) => setForm({ ...form, guaranteed })} />
      </div>
      {error && <p role="alert" className="text-sm text-red-700 mt-3">{error}</p>}
      <div className="flex gap-2 mt-4">
        <button type="submit" className={buttonClass} disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
        <button type="button" className={quietButtonClass} onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}

/** The number employees are told to call when they can't work. */
function CallOutPhone({ saved }) {
  const [phone, setPhone] = useState(saved)
  const [notice, setNotice] = useState(null)
  const save = async (e) => {
    e.preventDefault()
    if (!isPhone(phone)) return setNotice({ error: true, text: 'Enter a phone number with area code.' })
    try {
      await setDoc(appDoc('settings', 'scheduling'), { callOutPhone: phone.trim(), updatedAt: serverTimestamp() })
      setNotice({ text: 'Phone number saved.' })
    } catch (err) {
      console.error('Failed to save the call-out number:', err)
      setNotice({ error: true, text: 'That could not be saved. Please try again.' })
    }
  }
  return (
    <form onSubmit={save} noValidate className={`${cardClass} mb-6`}>
      <label className="text-sm text-gray-700" htmlFor="call-out-phone">Number employees call when they can&apos;t work</label>
      <div className="flex gap-2 mt-1 max-w-sm">
        <input id="call-out-phone" type="tel" className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} />
        <button type="submit" className={quietButtonClass}>Save</button>
      </div>
      <p className="text-xs text-gray-500 my-1">Only signed-in staff see it.</p>
      <Notice notice={notice} />
    </form>
  )
}

export default function ManageStaff() {
  const staff = useList('staff')
  const schedules = useList('schedules')
  const settings = useRecord('settings', 'scheduling')
  const [editing, setEditing] = useState(null)
  const [availabilityFor, setAvailabilityFor] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [notice, setNotice] = useState(null)
  const [search, setSearch] = useState('')

  const setAccess = async (person, enabled) => {
    if (!enabled && !window.confirm(`Turn off ${person.name}'s login?`)) return
    setBusyId(person.id)
    setNotice(null)
    try {
      const { data } = await httpsCallable(functions, fnName('setStaffAccess'))({ ...appIds, staffId: person.id, enabled, sendEmail: true })
      if (!enabled) setNotice({ text: `${person.name} can no longer sign in.` })
      else if (data.isManager) setNotice({ text: `${person.name} is linked to their manager login.` })
      else if (data.emailed) setNotice({ text: `Invite sent to ${data.email} from support@humanecarerh.com. It asks them to choose a password.` })
      else setNotice({ error: true, text: `${person.name} has a login, but the invite email didn't send. Click Resend invite.` })
    } catch (err) {
      console.error('Failed to change access:', err)
      const known = ['functions/failed-precondition', 'functions/already-exists'].includes(err.code)
      setNotice({ error: true, text: known ? err.message : 'That did not finish. Please try again.' })
    } finally {
      setBusyId(null)
    }
  }

  const resendInvite = async (person) => {
    setBusyId(person.id)
    setNotice(null)
    try {
      const { data } = await httpsCallable(functions, fnName('sendStaffInvite'))({ ...appIds, staffId: person.id })
      setNotice({ text: `Password email sent to ${data.email}.` })
    } catch (err) {
      console.error('Failed to send password email:', err)
      const known = ['functions/failed-precondition', 'functions/unavailable'].includes(err.code)
      setNotice({ error: true, text: known ? err.message : 'The email could not be sent. Please try again in a few minutes.' })
    } finally {
      setBusyId(null)
    }
  }

  if (availabilityFor) {
    return (
      <div>
        <button type="button" className={`${quietButtonClass} mb-4`} onClick={() => setAvailabilityFor(null)}>Back to staff</button>
        <h2 className="text-2xl font-bold text-gray-800 mb-5">{availabilityFor.name}&apos;s availability</h2>
        <AvailabilityEditor staffId={availabilityFor.id} isManager />
      </div>
    )
  }

  const callOuts = (schedules ?? [])
    .flatMap((s) => Object.values(s.callOuts ?? {}))
    .sort((a, b) => b.date.localeCompare(a.date))
  const sorted = (staff ?? []).filter((p) => matchesSearch(p, search)).sort(
    (a, b) => (b.active !== false) - (a.active !== false) || a.name.localeCompare(b.name)
  )
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h2 className="text-2xl font-bold text-gray-800">Staff</h2>
        {!editing && (
          <button type="button" className={buttonClass} onClick={() => { setNotice(null); setEditing({}) }}>
            Add staff member
          </button>
        )}
      </div>
      <Notice notice={notice} />
      {settings !== undefined && !editing && <CallOutPhone saved={settings?.callOutPhone ?? ''} />}
      {editing && (
        <StaffForm
          key={editing.id ?? 'new'}
          person={editing}
          onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setNotice({ text }) }}
        />
      )}
      {!staff && <p className="text-sm text-gray-500">Loading...</p>}
      {staff && !staff.length && !editing && (
        <p className="text-sm text-gray-600">No staff yet. Add each person who works shifts at the home.</p>
      )}
      {staff?.length > 0 && (
        <input
          type="search"
          placeholder="Search by name or job"
          aria-label="Search staff"
          className={`${inputClass} mb-4 sm:max-w-sm`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}
      {staff?.length > 0 && !sorted.length && <p className="text-sm text-gray-600">Nobody matches that.</p>}
      {sorted.length > 0 && (
        <ul className="bg-white rounded-xl border border-gray-200 shadow-sm divide-y divide-gray-100">
          {sorted.map((person) => {
            const missed = callOuts.filter((c) => c.staffId === person.id)
            return (
            <li key={person.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-gray-800">
                  {person.name}
                  {person.active === false && <span className="font-normal text-gray-500"> (not scheduled)</span>}
                </p>
                <p className="text-sm text-gray-600">
                  {JOBS[person.job]}, {person.employment === 'full' ? 'full-time' : 'part-time'}, {person.maxHours ? `up to ${person.maxHours} hours a week` : 'no set limit'}
                </p>
                <p className="text-sm text-gray-500">
                  {person.email || 'No email'}, {person.hasAccess ? 'can sign in' : 'no login'}{person.phone && `, ${person.phone}`}
                </p>
                {missed.length > 0 && (
                  <details className="text-sm text-gray-600">
                    <summary className="cursor-pointer py-1">Called out {missed.length} {missed.length === 1 ? 'time' : 'times'}</summary>
                    <ul className="max-h-40 overflow-y-auto">
                      {missed.map((c) => (
                        <li key={c.date + c.shift}>{formatDate(c.date)}, {c.date.slice(0, 4)}, {SHIFTS[c.shift].name} {formatTimes(c.times ?? usualTimes(c.shift))}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={quietButtonClass} onClick={() => { setNotice(null); setEditing(person) }}>Edit</button>
                <button type="button" className={quietButtonClass} onClick={() => setAvailabilityFor(person)}>Availability</button>
                {person.hasAccess && (
                  <button type="button" className={quietButtonClass} disabled={busyId === person.id} onClick={() => resendInvite(person)}>Resend invite</button>
                )}
                <button
                  type="button"
                  className={quietButtonClass}
                  disabled={busyId === person.id || (!person.hasAccess && !person.email)}
                  onClick={() => setAccess(person, !person.hasAccess)}
                >
                  {busyId === person.id ? 'Working...' : person.hasAccess ? 'Turn off login' : 'Invite'}
                </button>
              </div>
            </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
