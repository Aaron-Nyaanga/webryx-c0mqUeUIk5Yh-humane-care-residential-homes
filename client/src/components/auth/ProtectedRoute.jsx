import { Navigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'

/** Managers only unless `roles` says otherwise. Firestore and Storage rules enforce the same on the data. */
export default function ProtectedRoute({ children, roles = ['manager'] }) {
  const { user, role, logout } = useAuth()

  // Still loading auth state or role
  if (user === undefined || (user && role === undefined)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-teal-500 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/admin/login" replace />
  }

  if (role === 'employee' && !roles.includes(role)) {
    return <Navigate to="/staff" replace />
  }

  if (!roles.includes(role)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 w-full max-w-md p-8 text-center">
          <h1 className="text-xl font-bold text-gray-800">No access</h1>
          <p className="text-sm text-gray-500 mt-2 mb-6">
            Your account can&apos;t open this page. If you think it should, ask a manager.
          </p>
          <button
            onClick={logout}
            className="bg-[#499D95] hover:bg-[#387A74] text-white text-sm font-semibold py-2 px-6 rounded-lg transition-colors"
          >
            Log out
          </button>
        </div>
      </div>
    )
  }

  return children
}
