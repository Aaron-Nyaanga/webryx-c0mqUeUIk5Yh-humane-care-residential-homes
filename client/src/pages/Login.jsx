import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import usePageTitle from '../hooks/usePageTitle'

/** One login for everyone. The dashboard route sends employees on to their schedule. */
export default function Login() {
  usePageTitle('Sign In')
  const { login, resetPassword, user } = useAuth()
  const navigate = useNavigate()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [resetting, setResetting] = useState(false)
  const [resetSent, setResetSent] = useState(false)

  useEffect(() => {
    if (user) navigate('/admin/dashboard')
  }, [user])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await login(email, password)
      navigate('/admin/dashboard')
    } catch (err) {
      setError('Invalid email or password. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const switchMode = (toReset) => {
    setResetting(toReset)
    setResetSent(false)
    setError('')
  }

  const handleReset = async (e) => {
    e.preventDefault()
    setResetSent(false)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.')
      return
    }
    setLoading(true)
    setError('')
    try {
      await resetPassword(email.trim())
      setResetSent(true)
    } catch (err) {
      if (err.code === 'auth/user-not-found') {
        // Same message either way, so strangers can't check who has an account
        setResetSent(true)
      } else if (err.code === 'auth/invalid-email' || err.code === 'auth/missing-email') {
        setError('Please enter a valid email address.')
      } else {
        console.error('Password reset failed:', err)
        setError('We could not send the email. Please try again in a few minutes.')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#2d4a47]">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-8">
        <img
          src="https://img1.wsimg.com/isteam/ip/c4b9dfa8-0b20-4cbe-9ee1-c309928d05ca/humane-care-logo-eda3f87.png"
          alt="Humane Care"
          className="h-12 mx-auto mb-2"
        />
        <h1 className="text-2xl font-bold text-center text-gray-800 mt-2">Sign In</h1>
        <p className="text-center text-gray-500 text-sm mb-6">{resetting ? 'Enter your email to reset your password' : 'Enter your email and password'}</p>

        <form onSubmit={resetting ? handleReset : handleSubmit} noValidate>
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#499D95] focus:border-transparent"
            />
          </div>

          {!resetting && <div className="mb-6">
            <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#499D95] focus:border-transparent"
            />
          </div>}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#499D95] hover:bg-[#387A74] text-white font-semibold py-2 px-4 rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {resetting
              ? (loading ? 'Sending...' : 'Send Reset Link')
              : (loading ? 'Signing in...' : 'Sign In')}
          </button>

          <button
            type="button"
            onClick={() => switchMode(!resetting)}
            className="block mx-auto mt-4 text-sm font-medium text-[#387A74] hover:underline"
          >
            {resetting ? 'Back to sign in' : 'Forgot password?'}
          </button>

          {resetSent && (
            <p role="status" className="mt-4 text-sm text-green-700 text-center">
              If that email has an account, a reset link is on its way. Check your spam folder too.
            </p>
          )}

          {error && (
            <p className="mt-4 text-sm text-red-600 text-center">{error}</p>
          )}
        </form>
      </div>
    </div>
  )
}
