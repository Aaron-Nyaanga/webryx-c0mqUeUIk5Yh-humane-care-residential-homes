"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REMINDER_SCHEDULE = exports.DUE_DAY = void 0;
exports.reminderEmail = reminderEmail;
exports.sendAvailabilityReminders = sendAvailabilityReminders;
const rules_js_1 = require("../scheduling/rules.js");
const clock_1 = require("./clock");
const store_1 = require("./store");
/** Availability is due on this day of the month before. The availability page says the same. */
exports.DUE_DAY = 20;
/** 9am on the 1st, 17th, 18th and 19th, Virginia time. */
exports.REMINDER_SCHEDULE = '0 9 1,17-19 * *';
const STAFF_PAGE = 'https://humanecareresidentialhomes.com/staff';
function reminderEmail(name, month, due, daysLeft, hasAccess) {
    const [monthName] = (0, rules_js_1.formatMonth)(month).split(' ');
    const [dueMonth] = (0, rules_js_1.formatMonth)(due).split(' ');
    const when = daysLeft === 1 ? `tomorrow, ${dueMonth} ${exports.DUE_DAY}` : `by ${dueMonth} ${exports.DUE_DAY}`;
    return {
        subject: `${daysLeft === 1 ? 'Due tomorrow' : 'Reminder'}: set your ${monthName} availability`,
        text: [
            `Hi ${name.trim().split(/\s+/)[0]},`,
            '',
            `Please set your availability for ${(0, rules_js_1.formatMonth)(month)}. It is due ${when}.`,
            '',
            ...(hasAccess
                ? [`1. Sign in at ${STAFF_PAGE}`, '2. Open "My availability"', `3. Choose the shifts you can work in ${monthName}, then save`]
                : ['You don\'t have a login for the staff page yet. Please ask your manager to send you an invite.']),
            '',
            'Thank you,',
            'Humane Care Residential Homes',
        ].join('\n'),
    };
}
/**
 * Emails active staff who haven't sent next month's availability. Safe to run twice: each day is
 * claimed first, so a repeated run sends nothing.
 */
async function sendAvailabilityReminders(store, clock, mail) {
    var _a;
    const today = (0, clock_1.dateInNewYork)(clock.now());
    const due = today.slice(0, 7);
    const month = (0, rules_js_1.addMonths)(due, 1);
    if (!mail.configured)
        throw new Error('Email is not configured, so no reminders were sent.');
    // Once a schedule is posted, its availability can't change
    if (await store.get('published', (0, rules_js_1.scheduleId)(month)))
        return { month, sent: 0, failed: 0, skipped: 'posted' };
    const claimed = await store.runTransaction(async (tx) => {
        if (await tx.get('availabilityReminders', today))
            return false;
        tx.set('availabilityReminders', today, { month, startedAt: store_1.SERVER_TIMESTAMP });
        return true;
    });
    if (!claimed)
        return { month, sent: 0, failed: 0, skipped: 'already sent today' };
    const [staff, monthly] = await Promise.all([
        store.list('staff'),
        store.list('monthAvailability', { whereField: 'month', whereValue: month }),
    ]);
    const done = new Set(monthly.map((doc) => doc.data.staffId));
    const sent = [];
    const failed = [];
    for (const { id, data } of staff) {
        const email = typeof data.email === 'string' ? data.email.trim() : '';
        if (data.active === false || !email || done.has(id))
            continue;
        try {
            const message = reminderEmail(String((_a = data.name) !== null && _a !== void 0 ? _a : ''), month, due, exports.DUE_DAY - Number(today.slice(8)), data.hasAccess === true);
            await mail.send(Object.assign({ to: email }, message));
            sent.push(id);
        }
        catch (err) {
            // One bad address must not stop everyone else's
            failed.push(id);
            console.error(`Availability reminder failed for staff ${id}:`, err instanceof Error ? err.message : err);
        }
    }
    await store.runTransaction(async (tx) => {
        tx.set('availabilityReminders', today, { month, finishedAt: store_1.SERVER_TIMESTAMP, sent, failed });
    });
    return { month, sent: sent.length, failed: failed.length };
}
//# sourceMappingURL=reminders.js.map