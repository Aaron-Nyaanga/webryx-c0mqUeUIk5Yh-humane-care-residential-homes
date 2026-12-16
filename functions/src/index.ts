import * as functions from 'firebase-functions'
import * as admin from 'firebase-admin'
import { handleMcpHttp } from './mcp/http'
import { createAdminStore } from './staffing/adminStore'
import { systemClock } from './staffing/clock'
import { createMailProvider } from './staffing/notify'
import { SITE, inviteEmail, sendDecisionEmail, sendScheduleEmails } from './staffing/staffEmail'
import { REMINDER_SCHEDULE, sendAvailabilityReminders } from './staffing/reminders'
import { FieldValue } from 'firebase-admin/firestore'
import * as nodemailer from 'nodemailer'
import { randomBytes } from 'crypto'

admin.initializeApp()

function createTransporter() {
  // The local emulator must never send real email
  if (process.env.FUNCTIONS_EMULATOR === 'true') return nodemailer.createTransport({ jsonTransport: true })
  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: (process.env.SMTP_USER || '').trim(),
      pass: (process.env.SMTP_PASS || '').replace(/\s/g, ''),
    },
  })
}

// Admin emails are for managers only. The client sends its IDs; the prefix check keeps
// lookups inside this app, and role documents can't be written from the browser.
async function requireManager(data: any, context: functions.https.CallableContext) {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be authenticated')
  }
  const { clientId, appId } = data
  if (!/^CGE0MOVxp3Vb[A-Za-z0-9_-]*$/.test(clientId) || !/^Wry9mKq4xPn2[A-Za-z0-9_-]*$/.test(appId)) {
    throw new functions.https.HttpsError('invalid-argument', 'Unknown app')
  }
  const snapshot = await admin.firestore()
    .doc(`clients/${clientId}/apps/${appId}/users/${context.auth.uid}`)
    .get()
  if (snapshot.data()?.role !== 'manager') {
    throw new functions.https.HttpsError('permission-denied', 'Managers only')
  }
}

// Logins live in this app's tenant, the same one the manager signed in through
function loginsFor(context: functions.https.CallableContext) {
  const tenant = context.auth!.token.firebase?.tenant
  return tenant ? admin.auth().tenantManager().authForTenant(tenant) : admin.auth()
}

/** The website a link should open: the live site, or a local one while testing. */
function siteFor(context: functions.https.CallableContext) {
  const origin = String(context.rawRequest?.headers?.origin ?? '')
  if (process.env.FUNCTIONS_EMULATOR === 'true' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) return origin
  return SITE
}

/**
 * Emails a "choose your password" link from the website's own address. The link opens our
 * reset page directly, with Firebase's one-time code for this login.
 */
async function sendPasswordLink(context: functions.https.CallableContext, email: string, name: unknown, reason: 'invite' | 'emailChanged') {
  const firebaseLink = await loginsFor(context).generatePasswordResetLink(email)
  const code = new URL(firebaseLink).searchParams.get('oobCode')
  if (!code) throw new Error('Firebase did not return a code')
  const link = `${siteFor(context)}/reset-password?oobCode=${encodeURIComponent(code)}`
  await createMailProvider().send({ to: email, ...inviteEmail(name, link, reason) })
}

/** Sends the password email, reporting a failure instead of throwing once the login itself is saved. */
async function trySendPasswordLink(context: functions.https.CallableContext, email: string, name: unknown, reason: 'invite' | 'emailChanged') {
  try {
    await sendPasswordLink(context, email, name, reason)
    return true
  } catch (err) {
    console.error('Password email failed:', err instanceof Error ? err.message : err)
    return false
  }
}

// ─── 1. Contact Form Email ───────────────────────────────────────────────────
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_sendContactEmail = functions.https.onCall(async (data: any, context) => {
  const { name, email, phone, inquiryType, message } = data

  if (!name || !email || !message) {
    throw new functions.https.HttpsError('invalid-argument', 'Missing required fields')
  }

  const transporter = createTransporter()

  await transporter.sendMail({
    from: `"Humane Care Website" <${process.env.SMTP_USER}>`,
    to: process.env.ADMIN_EMAIL,
    subject: `New Contact Inquiry: ${inquiryType || 'General'} from ${name}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background-color: #499D95; padding: 24px; border-radius: 8px 8px 0 0;">
          <h2 style="color: white; margin: 0;">New Contact Form Submission</h2>
          <p style="color: rgba(255,255,255,0.85); margin: 4px 0 0;">Humane Care Residential Homes</p>
        </div>
        <div style="background: #f9f9f9; padding: 24px; border-radius: 0 0 8px 8px; border: 1px solid #e5e5e5;">
          <table style="width: 100%; border-collapse: collapse;">
            <tr><td style="padding: 8px 0; color: #666; width: 140px;"><strong>Name</strong></td><td style="padding: 8px 0;">${name}</td></tr>
            <tr><td style="padding: 8px 0; color: #666;"><strong>Email</strong></td><td style="padding: 8px 0;"><a href="mailto:${email}">${email}</a></td></tr>
            <tr><td style="padding: 8px 0; color: #666;"><strong>Phone</strong></td><td style="padding: 8px 0;">${phone || 'Not provided'}</td></tr>
            <tr><td style="padding: 8px 0; color: #666;"><strong>Inquiry Type</strong></td><td style="padding: 8px 0;">${inquiryType || 'General'}</td></tr>
          </table>
          <hr style="border: none; border-top: 1px solid #e5e5e5; margin: 16px 0;" />
          <p style="color: #666; margin: 0 0 8px;"><strong>Message:</strong></p>
          <p style="background: white; padding: 16px; border-radius: 6px; border: 1px solid #e5e5e5; margin: 0; white-space: pre-wrap;">${message}</p>
        </div>
      </div>
    `,
  })

  return { success: true }
})

// ─── 2. Career Application Email ─────────────────────────────────────────────
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_sendCareerEmail = functions.https.onCall(async (data: any, context) => {
  const { name, email, phone, position, experience, preferredShifts, message } = data
  const shiftsDisplay = Array.isArray(preferredShifts) && preferredShifts.length > 0
    ? preferredShifts.join(', ')
    : (data.preferredShift || 'No preference')

  if (!name || !email || !position) {
    throw new functions.https.HttpsError('invalid-argument', 'Missing required fields')
  }

  const transporter = createTransporter()

  await transporter.sendMail({
    from: `"Humane Care Website" <${process.env.SMTP_USER}>`,
    to: process.env.ADMIN_EMAIL,
    subject: `New Application: ${position} — ${name}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background-color: #499D95; padding: 24px; border-radius: 8px 8px 0 0;">
          <h2 style="color: white; margin: 0;">New Career Application</h2>
          <p style="color: rgba(255,255,255,0.85); margin: 4px 0 0;">Humane Care Residential Homes</p>
        </div>
        <div style="background: #f9f9f9; padding: 24px; border-radius: 0 0 8px 8px; border: 1px solid #e5e5e5;">
          <table style="width: 100%; border-collapse: collapse;">
            <tr><td style="padding: 8px 0; color: #666; width: 140px;"><strong>Name</strong></td><td style="padding: 8px 0;">${name}</td></tr>
            <tr><td style="padding: 8px 0; color: #666;"><strong>Email</strong></td><td style="padding: 8px 0;"><a href="mailto:${email}">${email}</a></td></tr>
            <tr><td style="padding: 8px 0; color: #666;"><strong>Phone</strong></td><td style="padding: 8px 0;">${phone || 'Not provided'}</td></tr>
            <tr><td style="padding: 8px 0; color: #666;"><strong>Position</strong></td><td style="padding: 8px 0;"><strong>${position}</strong></td></tr>
            <tr><td style="padding: 8px 0; color: #666;"><strong>Experience</strong></td><td style="padding: 8px 0;">${experience || 'Not specified'}</td></tr>
            <tr><td style="padding: 8px 0; color: #666;"><strong>Preferred Shifts</strong></td><td style="padding: 8px 0;">${shiftsDisplay}</td></tr>
          </table>
          ${message ? `
          <hr style="border: none; border-top: 1px solid #e5e5e5; margin: 16px 0;" />
          <p style="color: #666; margin: 0 0 8px;"><strong>Cover Letter:</strong></p>
          <p style="background: white; padding: 16px; border-radius: 6px; border: 1px solid #e5e5e5; margin: 0; white-space: pre-wrap;">${message}</p>
          ` : ''}
          ${process.env.ADMIN_DASHBOARD_URL ? `
          <hr style="border: none; border-top: 1px solid #e5e5e5; margin: 16px 0;" />
          <a href="${process.env.ADMIN_DASHBOARD_URL}" style="display: inline-block; background: #499D95; color: white; padding: 10px 20px; border-radius: 6px; text-decoration: none; font-weight: bold;">Log in to view resume</a>
          ` : '<p style="color: #666;">Log in to the admin dashboard to view the resume.</p>'}
        </div>
      </div>
    `,
  })

  return { success: true }
})

// ─── 3. Approval Email to Applicant ──────────────────────────────────────────
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_sendApprovalEmail = functions.https.onCall(async (data: any, context) => {
  await requireManager(data, context)

  const { toEmail, position, subject, message } = data

  if (!toEmail || !message) {
    throw new functions.https.HttpsError('invalid-argument', 'Missing required fields')
  }

  const transporter = createTransporter()

  await transporter.sendMail({
    from: `"Humane Care Residential Homes" <${process.env.SMTP_USER}>`,
    to: toEmail,
    subject: subject || `Your Application at Humane Care Residential Homes — ${position}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background-color: #499D95; padding: 24px; border-radius: 8px 8px 0 0;">
          <h2 style="color: white; margin: 0;">Humane Care Residential Homes</h2>
          <p style="color: rgba(255,255,255,0.85); margin: 4px 0 0;">9006 Celestial Lane, Chesterfield, VA 23832</p>
        </div>
        <div style="background: white; padding: 24px; border-radius: 0 0 8px 8px; border: 1px solid #e5e5e5;">
          <p style="white-space: pre-wrap; line-height: 1.6; color: #333;">${message}</p>
        </div>
      </div>
    `,
  })

  return { success: true }
})

// ─── 4. Rejection Email to Applicant ─────────────────────────────────────────
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_sendRejectionEmail = functions.https.onCall(async (data: any, context) => {
  await requireManager(data, context)

  const { toEmail, subject, message } = data

  if (!toEmail || !message) {
    throw new functions.https.HttpsError('invalid-argument', 'Missing required fields')
  }

  const transporter = createTransporter()

  await transporter.sendMail({
    from: `"Humane Care Residential Homes" <${process.env.SMTP_USER}>`,
    to: toEmail,
    subject: subject || `Regarding Your Application at Humane Care Residential Homes`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background-color: #387A74; padding: 24px; border-radius: 8px 8px 0 0;">
          <h2 style="color: white; margin: 0;">Humane Care Residential Homes</h2>
          <p style="color: rgba(255,255,255,0.85); margin: 4px 0 0;">9006 Celestial Lane, Chesterfield, VA 23832</p>
        </div>
        <div style="background: white; padding: 24px; border-radius: 0 0 8px 8px; border: 1px solid #e5e5e5;">
          <p style="white-space: pre-wrap; line-height: 1.6; color: #333;">${message}</p>
        </div>
      </div>
    `,
  })

  return { success: true }
})

// ─── 5. Contact Reply Email ───────────────────────────────────────────────────
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_sendContactReply = functions.https.onCall(async (data: any, context) => {
  await requireManager(data, context)

  const { toEmail, subject, message } = data

  if (!toEmail || !message) {
    throw new functions.https.HttpsError('invalid-argument', 'Missing required fields')
  }

  const transporter = createTransporter()

  await transporter.sendMail({
    from: `"Humane Care Residential Homes" <${process.env.SMTP_USER}>`,
    to: toEmail,
    subject: subject || `Re: Your Inquiry — Humane Care Residential Homes`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background-color: #499D95; padding: 24px; border-radius: 8px 8px 0 0;">
          <h2 style="color: white; margin: 0;">Humane Care Residential Homes</h2>
          <p style="color: rgba(255,255,255,0.85); margin: 4px 0 0;">9006 Celestial Lane, Chesterfield, VA 23832</p>
        </div>
        <div style="background: white; padding: 24px; border-radius: 0 0 8px 8px; border: 1px solid #e5e5e5;">
          <p style="white-space: pre-wrap; line-height: 1.6; color: #333;">${message}</p>
        </div>
      </div>
    `,
  })

  return { success: true }
})

// ─── 6. Staff Access ──────────────────────────────────────────────────────────
// Gives a staff member a login, or turns it off. The website then sends Firebase's
// "set your password" email, so nobody else ever knows the password.
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_setStaffAccess = functions.https.onCall(async (data: any, context) => {
  await requireManager(data, context)
  const { clientId, appId, staffId, enabled } = data
  if (typeof staffId !== 'string' || !/^[A-Za-z0-9]+$/.test(staffId) || typeof enabled !== 'boolean') {
    throw new functions.https.HttpsError('invalid-argument', 'Missing required fields')
  }

  const app = admin.firestore().doc(`clients/${clientId}/apps/${appId}`)
  const staffRef = app.collection('staff').doc(staffId)
  const staff = (await staffRef.get()).data()
  if (!staff) throw new functions.https.HttpsError('not-found', 'Staff member not found')

  const auth = loginsFor(context)
  const now = FieldValue.serverTimestamp()

  if (!enabled) {
    if (staff.uid) {
      const userRef = app.collection('users').doc(staff.uid)
      if ((await userRef.get()).data()?.role === 'manager') {
        throw new functions.https.HttpsError('failed-precondition', "A manager's login can't be turned off here.")
      }
      await userRef.set({ role: 'none', updatedAt: now }, { merge: true })
      await auth.updateUser(staff.uid, { disabled: true })
      await auth.revokeRefreshTokens(staff.uid)
    }
    await staffRef.update({ hasAccess: false })
    return { success: true }
  }

  const email = String(staff.email || '').trim().toLowerCase()
  if (!email) throw new functions.https.HttpsError('failed-precondition', 'Add an email address first.')

  let uid: string | undefined = staff.uid
  if (!uid) {
    try {
      uid = (await auth.getUserByEmail(email)).uid
    } catch (err: any) {
      if (err.code !== 'auth/user-not-found') throw err
    }
  }
  if (uid) {
    const linked = await app.collection('staff').where('uid', '==', uid).get()
    if (linked.docs.some((d) => d.id !== staffId)) {
      throw new functions.https.HttpsError('already-exists', 'Another staff member already uses this email.')
    }
  }

  const isManager = !!uid && (await app.collection('users').doc(uid).get()).data()?.role === 'manager'
  const password = randomBytes(24).toString('base64url')
  if (!uid) {
    uid = (await auth.createUser({ email, displayName: staff.name, password })).uid
  } else if (!isManager) {
    // Replace any password set before we gave access, so only the email's owner can get in
    await auth.updateUser(uid, { disabled: false, password })
    await auth.revokeRefreshTokens(uid)
  }

  const batch = admin.firestore().batch()
  batch.set(app.collection('users').doc(uid), {
    email, staffId, role: isManager ? 'manager' : 'employee', updatedAt: now,
  }, { merge: true })
  batch.update(staffRef, { uid, hasAccess: true })
  await batch.commit()
  // Older pages send Firebase's email themselves; newer ones ask for ours
  const emailed = !isManager && data.sendEmail === true ? await trySendPasswordLink(context, email, staff.name, 'invite') : undefined
  return { success: true, email, isManager, emailed }
})

// Changes the email a staff member signs in with. The old password stops working, and the website
// then sends the new address a "set your password" email.
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_changeStaffEmail = functions.https.onCall(async (data: any, context) => {
  await requireManager(data, context)
  const { clientId, appId, staffId } = data
  const email = String(data.email || '').trim().toLowerCase()
  if (typeof staffId !== 'string' || !/^[A-Za-z0-9]+$/.test(staffId) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new functions.https.HttpsError('invalid-argument', 'Enter a valid email address.')
  }

  const app = admin.firestore().doc(`clients/${clientId}/apps/${appId}`)
  const staffRef = app.collection('staff').doc(staffId)
  const staff = (await staffRef.get()).data()
  if (!staff?.uid) throw new functions.https.HttpsError('failed-precondition', 'This person has no login yet. Edit their email and save instead.')
  const userRef = app.collection('users').doc(staff.uid)
  if ((await userRef.get()).data()?.role === 'manager') {
    throw new functions.https.HttpsError('failed-precondition', "A manager's email can't be changed here.")
  }
  const taken = () => new functions.https.HttpsError('already-exists', 'Someone else already uses that email.')
  const sameEmail = await app.collection('staff').where('email', '==', email).get()
  if (sameEmail.docs.some((d) => d.id !== staffId)) throw taken()

  const auth = loginsFor(context)
  const before = (await auth.getUser(staff.uid)).email
  try {
    await auth.updateUser(staff.uid, { email, emailVerified: false, password: randomBytes(24).toString('base64url') })
  } catch (err: any) {
    if (err.code === 'auth/email-already-exists') throw taken()
    throw err
  }
  try {
    const now = FieldValue.serverTimestamp()
    const batch = admin.firestore().batch()
    batch.update(userRef, { email, updatedAt: now })
    batch.update(staffRef, { email, updatedAt: now })
    await batch.commit()
  } catch (err) {
    // Keep the login and the staff record on the same address
    await auth.updateUser(staff.uid, { email: before })
    throw err
  }
  await auth.revokeRefreshTokens(staff.uid)
  const hasAccess = staff.hasAccess === true
  const emailed = hasAccess && data.sendEmail === true ? await trySendPasswordLink(context, email, staff.name, 'emailChanged') : undefined
  return { success: true, email, hasAccess, emailed }
})

function appStore(data: any) {
  const { clientId, appId } = data
  return createAdminStore(clientId, appId)
}
const fail = (err: unknown) => new functions.https.HttpsError('failed-precondition', err instanceof Error ? err.message : 'That did not work.')

// Sends a staff member a new "choose your password" email from the website's address.
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_sendStaffInvite = functions.https.onCall(async (data: any, context) => {
  await requireManager(data, context)
  const { staffId } = data
  if (typeof staffId !== 'string' || !/^[A-Za-z0-9]+$/.test(staffId)) throw new functions.https.HttpsError('invalid-argument', 'Missing required fields')
  const staff = await appStore(data).get('staff', staffId)
  const email = String(staff?.email || '').trim().toLowerCase()
  if (!staff?.uid || staff.hasAccess !== true || !email) throw new functions.https.HttpsError('failed-precondition', 'This person has no login. Click Invite instead.')
  try {
    await sendPasswordLink(context, email, staff.name, 'invite')
  } catch (err) {
    console.error('Invite email failed:', err instanceof Error ? err.message : err)
    throw new functions.https.HttpsError('unavailable', 'The email could not be sent. Please try again in a few minutes.')
  }
  return { success: true, email }
})

// Tells staff a month was posted, each with their own shifts. staffIds limits it to people whose shifts changed.
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_sendScheduleEmails = functions
  .runWith({ timeoutSeconds: 300 })
  .https.onCall(async (data: any, context) => {
    await requireManager(data, context)
    const { month, staffIds } = data
    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
      || (staffIds !== undefined && (!Array.isArray(staffIds) || staffIds.length > 500 || staffIds.some((id: unknown) => typeof id !== 'string')))) {
      throw new functions.https.HttpsError('invalid-argument', 'Missing required fields')
    }
    try {
      return await sendScheduleEmails(appStore(data), createMailProvider(), month, staffIds)
    } catch (err) {
      throw fail(err)
    }
  })

// Tells someone a manager answered their shift request or call-out.
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_sendDecisionEmail = functions.https.onCall(async (data: any, context) => {
  await requireManager(data, context)
  const { kind, id } = data
  if (!['shiftRequest', 'callOut'].includes(kind) || typeof id !== 'string' || !/^\d{4}-\d{2}-\d{2}_s[1-3]_[A-Za-z0-9]+$/.test(id)) {
    throw new functions.https.HttpsError('invalid-argument', 'Missing required fields')
  }
  try {
    return await sendDecisionEmail(appStore(data), createMailProvider(), kind, id)
  } catch (err) {
    throw fail(err)
  }
})

// Staffing MCP for the owner's assistants. Stateless Streamable HTTP.
// Deploy this function to Firebase. The website is on Vercel: client/vercel.json
// proxies https://humanecareresidentialhomes.com/mcp to this function on the
// next Vercel deploy. Auth is the MCP_API_TOKEN bearer secret.
// MCP_ALLOW_WRITES must be the string true before any write tool runs.
// MCP_CLIENT_ID and MCP_APP_ID are the website's VITE_CLIENT_ID and VITE_APP_ID.
// None of these are committed.
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_mcp = functions
  .region('us-central1')
  .https.onRequest((req, res) => handleMcpHttp(req, res))

// Emails staff who haven't set next month's availability. Uses the same MCP_CLIENT_ID and MCP_APP_ID.
export const CGE0MOVxp3Vb_Wry9mKq4xPn2_availabilityReminders = functions
  .region('us-central1')
  .runWith({ timeoutSeconds: 540 })
  .pubsub.schedule(REMINDER_SCHEDULE)
  .timeZone('America/New_York')
  .onRun(async () => {
    const [clientId, appId] = [process.env.MCP_CLIENT_ID || '', process.env.MCP_APP_ID || ''].map((id) => id.trim())
    if (!/^CGE0MOVxp3Vb[A-Za-z0-9_-]*$/.test(clientId) || !/^Wry9mKq4xPn2[A-Za-z0-9_-]*$/.test(appId)) throw new Error('Unknown app')
    console.log('Availability reminders:', await sendAvailabilityReminders(createAdminStore(clientId, appId), systemClock(), createMailProvider()))
  })
