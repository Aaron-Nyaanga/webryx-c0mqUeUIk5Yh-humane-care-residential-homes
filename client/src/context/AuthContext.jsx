import { createContext, useContext, useEffect, useState } from 'react'
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { onSnapshot } from 'firebase/firestore'
import { auth, appDoc } from '../firebase/config'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined)
  // undefined = loading, null = no role assigned, otherwise 'manager' | 'employee'
  const [role, setRole] = useState(undefined)
  const [staffId, setStaffId] = useState(null) // their staff record, if they're on the schedule

  useEffect(() => {
    let unsubscribeRole = () => {}
    const unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      unsubscribeRole()
      unsubscribeRole = () => {}
      setUser(firebaseUser ?? null)
      if (!firebaseUser) {
        setRole(null)
        return
      }
      setRole(undefined)
      unsubscribeRole = onSnapshot(
        appDoc('users', firebaseUser.uid),
        (snapshot) => {
          setStaffId(snapshot.data()?.staffId ?? null)
          setRole(snapshot.data()?.role ?? null)
        },
        (err) => {
          console.error('Failed to load user role:', err)
          setRole(null)
        }
      )
    })
    return () => {
      unsubscribeRole()
      unsubscribeAuth()
    }
  }, [])

  const login = (email, password) => signInWithEmailAndPassword(auth, email, password)
  const logout = () => signOut(auth)
  // Reset emails link to Webmint's shared page, which forwards to this url
  const resetPassword = (email) =>
    sendPasswordResetEmail(auth, email, {
      url: `${window.location.origin}/reset-password`,
      handleCodeInApp: true,
    })

  return (
    <AuthContext.Provider value={{ user, role, staffId, login, logout, resetPassword }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
