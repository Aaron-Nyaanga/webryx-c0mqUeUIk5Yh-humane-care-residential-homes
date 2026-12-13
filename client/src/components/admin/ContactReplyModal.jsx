import { useState, useEffect } from 'react'
import { httpsCallable } from 'firebase/functions'
import { functions, fnName, appIds } from '../../firebase/config'

export default function ContactReplyModal({ submission, onClose, onSent }) {
  const defaultSubject = submission
    ? `Re: ${submission.inquiryType || 'Your Inquiry'} — Humane Care Residential Homes`
    : ''

  const [subject, setSubject] = useState(defaultSubject)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (submission) {
      setSubject(`Re: ${submission.inquiryType || 'Your Inquiry'} — Humane Care Residential Homes`)
      setMessage('')
      setError('')
    }
  }, [submission])

  if (!submission) return null

  const handleSend = async () => {
    if (message.trim().length < 10) {
      setError('Reply must be at least 10 characters.')
      return
    }
    setSending(true)
    setError('')
    try {
      const sendContactReply = httpsCallable(functions, fnName('sendContactReply'))
      await sendContactReply({
        ...appIds,
        toEmail: submission.email,
        name: submission.name,
        subject,
        message,
      })
      onSent(message)
    } catch (err) {
      setError('Failed to send reply. Please try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full mx-4 overflow-hidden">
        {/* Header */}
        <div className="bg-[#499D95] px-6 py-4 rounded-t-2xl relative">
          <button
            onClick={onClose}
            className="absolute top-3 right-4 text-white/80 hover:text-white text-2xl font-light leading-none"
            aria-label="Close"
          >
            &times;
          </button>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center flex-shrink-0">
              <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
              </svg>
            </div>
            <div>
              <h3 className="text-white font-bold text-lg leading-tight">Reply to {submission.name}</h3>
              <p className="text-white/80 text-sm">{submission.email}</p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="px-6 py-4 space-y-4">
          {/* Info row */}
          <div className="flex items-center gap-4 text-sm text-gray-500">
            <span>
              <span className="font-semibold text-gray-600">Inquiry:</span>{' '}
              {submission.inquiryType || '—'}
            </span>
            <span>
              <span className="font-semibold text-gray-600">To:</span>{' '}
              {submission.email}
            </span>
          </div>

          {/* Original message (read-only) */}
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase mb-1">Original Message</p>
            <div className="bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-600 max-h-24 overflow-y-auto whitespace-pre-wrap">
              {submission.message || '—'}
            </div>
          </div>

          {/* Subject */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">Subject</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#499D95] focus:border-transparent"
            />
          </div>

          {/* Reply message */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">Reply Message</label>
            <textarea
              rows={6}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your reply here..."
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#499D95] focus:border-transparent resize-y"
            />
            <p className="text-xs text-gray-400 mt-1 text-right">{message.length} characters</p>
          </div>

          {error && (
            <p className="text-sm text-red-600 font-medium">{error}</p>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-200 flex justify-end gap-3">
          <button
            onClick={onClose}
            disabled={sending}
            className="px-4 py-2 text-sm font-semibold text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSend}
            disabled={sending}
            className="px-4 py-2 text-sm font-semibold bg-[#499D95] text-white rounded-lg hover:bg-[#387A74] disabled:opacity-60 transition-colors"
          >
            {sending ? 'Sending…' : 'Send Reply'}
          </button>
        </div>
      </div>
    </div>
  )
}
