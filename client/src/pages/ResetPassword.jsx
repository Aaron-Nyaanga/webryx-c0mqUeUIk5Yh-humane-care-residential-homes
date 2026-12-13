import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth'
import { auth } from '../firebase/config'
import usePageTitle from '../hooks/usePageTitle'

const MIN_LENGTH = 8
const inputClass =
  'w-full border border-gray-300 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#499D95] focus:border-transparent'

/** Opened from the reset email. Webmint's reset page forwards here with ?oobCode=... */
export default function ResetPassword() {
  usePageTitle('Reset Password')
  const [searchParams] = useSearchParams()
  const oobCode = searchParams.get('oobCode')

  const [status, setStatus] = useState(oobCode ? 'checking' : 'invalid') // checking | ready | invalid | done
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!oobCode) return
    let cancelled = false
    verifyPasswordResetCode(auth, oobCode)
      .then((accountEmail) => {
        if (cancelled) return
        setEmail(accountEmail)
        setStatus('ready')
      })
      .catch(() => {
        if (!cancelled) setStatus('invalid')
      })
    return () => {
      cancelled = true
    }
  }, [oobCode])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (password.length < MIN_LENGTH) {
      setError(`Password must be at least ${MIN_LENGTH} characters.`)
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await confirmPasswordReset(auth, oobCode, password)
      setStatus('done')
    } catch (err) {
      if (err.code === 'auth/expired-action-code' || err.code === 'auth/invalid-action-code') {
        setStatus('invalid')
      } else if (
        err.code === 'auth/weak-password' ||
        err.code === 'auth/password-does-not-meet-requirements'
      ) {
        setError('Please choose a stronger password.')
      } else {
        console.error('Password reset failed:', err)
        setError('We could not save your password. Please try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#2d4a47] p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-8">
        <img
          src="https://img1.wsimg.com/isteam/ip/c4b9dfa8-0b20-4cbe-9ee1-c309928d05ca/humane-care-logo-eda3f87.png"
          alt="Humane Care"
          className="h-12 mx-auto mb-2"
        />
        <h1 className="text-2xl font-bold text-center text-gray-800 mt-2 mb-6">Reset Password</h1>

        {status === 'checking' && (
          <p className="text-center text-sm text-gray-500">Checking your link...</p>
        )}

        {status === 'invalid' && (
          <p className="text-center text-sm text-gray-700">
            This reset link has expired or was already used. Go to the login page and choose
            &ldquo;Forgot password?&rdquo; to get a new one.
          </p>
        )}

        {status === 'done' && (
          <p role="status" className="text-center text-sm text-green-700">
            Your password has been changed. You can now sign in.
          </p>
        )}

        {status === 'ready' && (
          <form onSubmit={handleSubmit} noValidate>
            <p className="text-sm text-gray-500 text-center mb-4 break-words">
              Choose a new password for <strong>{email}</strong>
            </p>
            <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="new-password">
              New password
            </label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${inputClass} mb-4`}
            />
            <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="confirm-password">
              Confirm new password
            </label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={`${inputClass} mb-6`}
            />
            <button
              type="submit"
              disabled={saving}
              className="w-full bg-[#499D95] hover:bg-[#387A74] text-white font-semibold py-2 px-4 rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {saving ? 'Saving...' : 'Save New Password'}
            </button>
            {error && <p role="alert" className="mt-4 text-sm text-red-600 text-center">{error}</p>}
          </form>
        )}

        {(status === 'invalid' || status === 'done') && (
          <Link
            to="/admin/login"
            className="block mt-6 text-center text-sm font-medium text-[#387A74] hover:underline"
          >
            Go to sign in
          </Link>
        )}
      </div>
    </div>
  )
}
