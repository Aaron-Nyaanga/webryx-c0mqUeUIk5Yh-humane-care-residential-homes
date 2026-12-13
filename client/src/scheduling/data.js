import { useEffect, useState } from 'react'
import { onSnapshot, query, where } from 'firebase/firestore'
import { appColl, appDoc } from '../firebase/config'

/** Live list of a collection, optionally where `field` equals `value`. undefined while loading. */
export function useList(name, field, value) {
  const key = `${name}/${field ?? ''}/${value ?? ''}`
  const [state, setState] = useState({ key: null, items: undefined })
  useEffect(() => {
    const source = field ? query(appColl(name), where(field, '==', value)) : appColl(name)
    return onSnapshot(
      source,
      (snap) => setState({ key, items: snap.docs.map((d) => ({ ...d.data(), id: d.id })) }),
      (err) => {
        console.error(`Failed to load ${name}:`, err)
        setState({ key, items: [] })
      }
    )
  }, [name, field, value, key])
  return state.key === key ? state.items : undefined
}

/** Live document. undefined while loading, null when it doesn't exist. */
export function useRecord(name, id) {
  const [state, setState] = useState({ id: null, record: undefined })
  useEffect(() => {
    if (!id) return
    return onSnapshot(
      appDoc(name, id),
      (snap) => setState({ id, record: snap.exists() ? snap.data() : null }),
      (err) => {
        console.error(`Failed to load ${name}:`, err)
        setState({ id, record: null })
      }
    )
  }, [name, id])
  return state.id === id ? state.record : undefined
}
