## users

Access roles. Document ID: the Firebase Auth uid. Set with functions/scripts/set-user-role.js; never writable from the browser.

Fields:
- email: string
- role: string — "manager" | "employee"
- updatedAt: timestamp

## jobPositions

Each document represents an open job position displayed on the Careers page.

Document ID: slug string (e.g. "lpn", "dsp", "rn")

Fields:
- title: string — display name (e.g. "Licensed Practical Nurse (LPN)")
- slug: string — matches the document ID
- openings: number — number of available positions, minimum 0
- updatedAt: timestamp — server timestamp, updated when openings change

## contactSubmissions

Each document represents a contact form submission from the public website.

Fields:
- name: string — full name of the person submitting
- email: string — their email address
- phone: string — their phone number (optional)
- inquiryType: string — one of: "General Inquiry", "Admission Interest", "Visiting Hours", "Employment", "Other"
- message: string — their message
- status: string — "new" (default on create)
- createdAt: timestamp — server timestamp on creation

## careerApplications

Each document represents a career application submitted through the Careers page.

Fields:
- name: string — applicant's full name
- email: string — applicant's email address
- phone: string — applicant's phone number
- position: string — one of: "Registered Nurse (RN)", "Licensed Practical Nurse (LPN)", "Direct Support Professional (DSP)"
- experience: string — years of experience
- message: string — cover letter / additional info (optional)
- resumePath: string — Firebase Storage path of the uploaded resume (managers only)
- resumeUrl: string — older applications only; replaced by resumePath
- status: string — "new" | "reviewed" | "approved" | "rejected" (default: "new")
- statusHistory: array — log of status changes: [{ status, message, changedAt }]
- createdAt: timestamp — server timestamp on creation

## Staff scheduling

Dates are "YYYY-MM-DD", months "YYYY-MM", shifts "s1" (9am-9pm), "s2" (5pm-9pm), "s3" (9pm-9am). Availability and guaranteed shifts can also hold "s4" (9am-5pm), "s5" (5pm-12am) and "s6" (12am-9am, the morning of that date); see CHOICES in rules.js. The schedule stores those as s1, s2 and the previous day's s3 with custom `times`. Weekday keys are "0" (Sunday) to "6".

- staff/{id}: name, email, job ("nurse" | "dsp"), employment ("full" | "part"), maxHours, guaranteed ({ weekday: [shift] }; placed first when their own availability includes the shift, and used alone until they enter any), active, phone (optional). uid and hasAccess are set only by the setStaffAccess function, and once there is a uid only changeStaffEmail can change email. users/{uid}.staffId links a login to this record.
- availability/{staffId}: weekly ({ weekday: [shift] }), varies (true when they pick dates each month instead of a usual week; missing on weeks saved before guaranteed shifts could be changed, so those shifts are added to `weekly`), updatedAt
- monthAvailability/{month_staffId}: month, staffId, offDates, dates (optional, { date: [shift] }), confirmedAt. When `dates` is present it replaces the usual week and guaranteed shifts for that month: a guaranteed shift is placed first only on dates where they picked it.
- schedules/{home_month}: homeId, month, assignments ({ date: { shift: [staffId], times?: { shift: { staffId: { from, to } } } } }), callOuts ({ date_shift_staffId: { date, shift, staffId, times, recordedAt } }), updatedAt. Draft, managers only. `times` holds only people working different hours, counted from midnight of `date` (12am-9am on a night shift is 24 to 33). callOuts must never be copied to published.
- published/{home_month}: the posted copy staff can read, plus people ({ staffId: { name, job } }) and publishedAt
- shiftRequests/{date_shift_staffId}: month, date, shift, staffId, status ("pending" | "approved" | "declined"), createdAt, decidedAt
- callOutRequests/{date_shift_staffId}: month, date, shift, staffId, status ("pending" | "confirmed" | "kept"), createdAt, decidedAt. Sent by the employee, or written when a manager records a call-out.
- availabilityReminders/{date}: month, startedAt or finishedAt, sent ([staffId]), failed ([staffId]). Written by the reminder function so a day is never sent twice.
- scheduleEmails/{month_publishedAt_all|changed}: month, sent, failedIds. Written by sendScheduleEmails so one posting is emailed once.
- emulatorOutbox (top level, local emulator only): emails the functions would have sent. Real mail is never sent from the emulator.
- shiftRequests and callOutRequests also get emailedStatus and emailedAt from sendDecisionEmail.
- settings/scheduling: callOutPhone, updatedAt. Staff can read it.
