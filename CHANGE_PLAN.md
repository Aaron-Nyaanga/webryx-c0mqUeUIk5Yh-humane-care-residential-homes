# Change Plan — Reply to Contact Submissions

## Summary

Add the ability for admins to reply directly to contact form submissions from the admin dashboard. A "Reply" button will open a pre-filled email modal, send the reply to the submitter via the existing Nodemailer/Gmail SMTP infrastructure, and record the reply on the Firestore document.

No external services are required. The email infrastructure (Gmail SMTP via Nodemailer) is already deployed and working.

---

## Files to Modify

### 1. `functions/src/index.ts`

**What changes:** Add a new Firebase Function `CGE0MOVxp3Vb_Wry9mKq4xPn2_sendContactReply`.

**How:**
- Append a 5th export following the same pattern as `sendApprovalEmail` and `sendRejectionEmail`.
- The function is auth-gated (`context.auth` required — admin must be logged in).
- Accepts: `toEmail` (string), `name` (string), `subject` (string), `message` (string).
- Sends an email to `toEmail` from `"Humane Care Residential Homes" <SMTP_USER>` using Nodemailer.
- HTML template uses the teal header (#499D95) matching the approval email style.
- Returns `{ success: true }`.

No changes to existing functions.

---

### 2. `client/src/pages/admin/ContactSubmissions.jsx`

**What changes:**
- Add `replyTarget` state (holds the submission object when the reply modal is open, or `null`).
- Import and render `ContactReplyModal` (new component, see below).
- Update `TABS` from `['All', 'New', 'Reviewed']` to `['All', 'New', 'Reviewed', 'Replied']`.
- Update `StatusBadge` to handle a `'replied'` status (teal-blue badge, e.g. `bg-blue-100 text-blue-700`).
- Update filter logic: `'Replied'` tab filters by `s.status === 'replied'`.
- Add `handleMarkReplied` async function that calls `updateDoc` to set `{ status: 'replied', repliedAt: serverTimestamp(), replyMessage }` on the submission document.
- **Desktop table (Actions column):** Add a "Reply" button alongside "Mark Reviewed". The Reply button is shown for all statuses (admin may want to reply again or reply after reviewing). Clicking opens the modal.
- **Mobile expanded section:** Add a "Reply" button alongside "Mark Reviewed" in the expanded card footer.
- Pass `onSent` callback to `ContactReplyModal` which calls `handleMarkReplied(replyTarget.id, message)` then closes the modal.

---

## Files to Create

### 3. `client/src/components/admin/ContactReplyModal.jsx`

**Purpose:** Modal for composing and sending a reply email to a contact submitter. Modelled after `ApprovalModal`/`RejectionModal` in `client/src/components/admin/`.

**Props:**
- `submission` — the contact submission object (`id`, `name`, `email`, `inquiryType`, `message`)
- `onClose` — closes the modal without sending
- `onSent(message)` — called after successful send with the reply message text

**Contents:**
- Overlay backdrop + centered modal card.
- Header: "Reply to [submission.name]" with close (×) button.
- Read-only info row: shows original inquiry type and the submitter's email.
- Original message shown in a scrollable read-only box (context for the admin).
- Editable `subject` input, pre-filled to `Re: [inquiryType] — Humane Care Residential Homes`.
- Textarea for the reply `message` (required, min 10 characters).
- Footer: Cancel button + "Send Reply" button.
- `sending` state disables the button and shows "Sending…" text.
- `error` state shows an inline error message below the textarea.
- On submit: calls Firebase Function `CGE0MOVxp3Vb_Wry9mKq4xPn2_sendContactReply` via `httpsCallable` with `{ toEmail, name, subject, message }`, then calls `onSent(message)`.

---

## Files NOT Changed

- `firestore.rules` — existing rules already allow authenticated `update` on `contactSubmissions`, so the new `repliedAt`, `replyMessage`, and `status: 'replied'` fields can be written without rule changes.
- `firebase.json`, `stack.json`, `PROGRESS.md`, `CODEBASE.md` — no structural changes.
- All other frontend pages and components — no changes.

---

## Deploy Steps (for build phase)

1. Deploy only the new function by name:
   ```
   firebase deploy --only "functions:CGE0MOVxp3Vb_Wry9mKq4xPn2_sendContactEmail,functions:CGE0MOVxp3Vb_Wry9mKq4xPn2_sendCareerEmail,functions:CGE0MOVxp3Vb_Wry9mKq4xPn2_sendApprovalEmail,functions:CGE0MOVxp3Vb_Wry9mKq4xPn2_sendRejectionEmail,functions:CGE0MOVxp3Vb_Wry9mKq4xPn2_sendContactReply" --project $FIREBASE_PROJECT_ID
   ```
2. No new Firestore indexes needed (no new composite queries).
3. No storage rules changes.

---

## Admin Intervention Required

**No** — the existing Gmail SMTP credentials (`SMTP_USER`, `SMTP_PASS`) and Firebase project are already configured. No new external accounts, API keys, or console actions are needed.
