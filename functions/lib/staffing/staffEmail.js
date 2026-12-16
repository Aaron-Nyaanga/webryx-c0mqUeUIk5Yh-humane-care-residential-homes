"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SITE = void 0;
exports.shiftLabel = shiftLabel;
exports.shiftLines = shiftLines;
exports.inviteEmail = inviteEmail;
exports.scheduleEmail = scheduleEmail;
exports.decisionEmail = decisionEmail;
exports.sendScheduleEmails = sendScheduleEmails;
exports.sendDecisionEmail = sendDecisionEmail;
// Emails to staff from the website's own address (support@), so they don't depend on Firebase's
// shared mail servers. Each one is plain text with the hours spelled out.
const rules_js_1 = require("../scheduling/rules.js");
const store_1 = require("./store");
exports.SITE = 'https://humanecareresidentialhomes.com';
const SIGN_OFF = ['', 'Thank you,', 'Humane Care Residential Homes'];
const firstName = (name) => String(name !== null && name !== void 0 ? name : '').trim().split(/\s+/)[0] || 'there';
/** "Evening" for 5pm to 12am, "Short Evening" for 5pm to 9pm, and the usual name otherwise. */
function shiftLabel(shift, times) {
    var _a;
    const choice = Object.values(rules_js_1.CHOICES)
        .find((c) => c.shift === shift && c.from === times.from && c.to === times.to);
    return `${(_a = choice === null || choice === void 0 ? void 0 : choice.name) !== null && _a !== void 0 ? _a : rules_js_1.CHOICES[shift].name}, ${(0, rules_js_1.formatTimes)(times)}`;
}
/** One line per shift: "Fri, Jan 1: Evening, 5pm–12am", dated the day they arrive. */
function shiftLines(assignments, month, staffId) {
    const lines = [];
    for (const date of (0, rules_js_1.datesIn)(month)) {
        for (const shift of rules_js_1.SHIFT_IDS) {
            if (!(0, rules_js_1.assignedTo)(assignments, date, shift).includes(staffId))
                continue;
            const times = (0, rules_js_1.timesFor)(assignments, date, shift, staffId);
            lines.push(`${(0, rules_js_1.formatDate)((0, rules_js_1.startDate)(date, times))}: ${shiftLabel(shift, times)}`);
        }
    }
    return lines;
}
function inviteEmail(name, link, reason) {
    return {
        subject: reason === 'invite' ? 'Set up your Humane Care staff login' : 'Your Humane Care login email changed',
        text: [
            `Hi ${firstName(name)},`,
            '',
            reason === 'invite'
                ? 'Humane Care Residential Homes set up a login for you on the staff page, where you see your schedule and set your availability.'
                : 'Your manager changed the email you sign in with to this address. Your old password no longer works.',
            '',
            'Choose your password here:',
            link,
            '',
            'This link works for 1 hour. If it has expired, ask your manager to send a new one.',
            `After that, sign in at ${exports.SITE}/login`,
            ...SIGN_OFF,
        ].join('\n'),
    };
}
function scheduleEmail(name, month, lines, changed, hasAccess) {
    const label = (0, rules_js_1.formatMonth)(month);
    return {
        subject: changed ? `Your ${label} schedule changed` : `The ${label} schedule is posted`,
        text: [
            `Hi ${firstName(name)},`,
            '',
            changed ? `Your shifts for ${label} changed. Here is your updated list.` : `The ${label} schedule is posted.`,
            '',
            ...(lines.length ? [`Your shifts (${lines.length}):`, ...lines] : [`You have no shifts in ${label}.`]),
            '',
            hasAccess
                ? `See the full schedule and open shifts at ${exports.SITE}/staff`
                : 'You don\'t have a login for the staff page yet. Ask your manager to send you an invite.',
            ...SIGN_OFF,
        ].join('\n'),
    };
}
function decisionEmail(name, kind, status, when, phone) {
    const call = phone ? `call ${phone}` : 'call a manager';
    const body = {
        'shiftRequest/approved': ['Your shift request was approved', `You're on the schedule for ${when}.`],
        'shiftRequest/declined': ['Your shift request was not approved', `Your request for ${when} was not approved. Questions? Please ${call}.`],
        'callOut/confirmed': ['Your call-out is confirmed', `You're off ${when}. A manager has your call-out.`],
        'callOut/kept': ['A manager still needs you on your shift', `A manager still needs you for ${when}. You're still on the schedule. Please ${call} to talk about it.`],
    };
    const [subject, line] = body[`${kind}/${status}`];
    return { subject, text: [`Hi ${firstName(name)},`, '', line, '', `See your shifts at ${exports.SITE}/staff`, ...SIGN_OFF].join('\n') };
}
async function sendEach(mail, list) {
    const result = { sent: 0, failed: 0, skipped: 0, failedIds: [] };
    for (const { id, email, message } of list) {
        try {
            await mail.send(Object.assign({ to: email }, message));
            result.sent += 1;
        }
        catch (err) {
            // One bad address must not stop everyone else's
            result.failed += 1;
            result.failedIds.push(id);
            console.error(`Email to staff ${id} failed:`, err instanceof Error ? err.message : err);
        }
    }
    return result;
}
const emailOf = (doc) => (typeof (doc === null || doc === void 0 ? void 0 : doc.email) === 'string' ? doc.email.trim() : '');
/**
 * Emails active staff that `month` is posted, each with their own shifts. `staffIds` limits it to
 * people whose shifts changed. The same posting is never emailed twice.
 */
async function sendScheduleEmails(store, mail, month, staffIds) {
    var _a, _b, _c;
    if (!mail.configured)
        throw new Error('Email is not configured.');
    const published = await store.get('published', (0, rules_js_1.scheduleId)(month));
    if (!published)
        throw new Error('That month is not posted.');
    const at = published.publishedAt;
    const key = `${month}_${(_b = (_a = at === null || at === void 0 ? void 0 : at.toMillis) === null || _a === void 0 ? void 0 : _a.call(at)) !== null && _b !== void 0 ? _b : String(published.publishedAt)}_${staffIds ? 'changed' : 'all'}`;
    const claimed = await store.runTransaction(async (tx) => {
        if (await tx.get('scheduleEmails', key))
            return false;
        tx.set('scheduleEmails', key, { month, startedAt: store_1.SERVER_TIMESTAMP });
        return true;
    });
    if (!claimed)
        return { sent: 0, failed: 0, skipped: 0, already: true };
    const assignments = ((_c = published.assignments) !== null && _c !== void 0 ? _c : {});
    const only = staffIds && new Set(staffIds);
    const staff = (await store.list('staff')).filter(({ id, data }) => data.active !== false && (!only || only.has(id)));
    const withEmail = staff.filter(({ data }) => emailOf(data));
    const result = await sendEach(mail, withEmail.map(({ id, data }) => ({
        id,
        email: emailOf(data),
        message: scheduleEmail(data.name, month, shiftLines(assignments, month, id), Boolean(only), data.hasAccess === true),
    })));
    await store.runTransaction(async (tx) => {
        tx.set('scheduleEmails', key, { month, finishedAt: store_1.SERVER_TIMESTAMP, sent: result.sent, failedIds: result.failedIds });
    });
    return { sent: result.sent, failed: result.failed, skipped: staff.length - withEmail.length };
}
/** Emails someone that a manager answered their shift request or call-out. Sent once per answer. */
async function sendDecisionEmail(store, mail, kind, id) {
    var _a, _b, _c, _d;
    if (!mail.configured)
        throw new Error('Email is not configured.');
    const collection = kind === 'shiftRequest' ? 'shiftRequests' : 'callOutRequests';
    const request = await store.get(collection, id);
    const status = String((_a = request === null || request === void 0 ? void 0 : request.status) !== null && _a !== void 0 ? _a : '');
    const answers = kind === 'shiftRequest' ? ['approved', 'declined'] : ['confirmed', 'kept'];
    if (!request || !answers.includes(status))
        throw new Error('That request has not been answered.');
    if (request.emailedStatus === status)
        return { sent: 0, already: true };
    const staffId = String(request.staffId);
    const person = await store.get('staff', staffId);
    const email = emailOf(person);
    if (!email)
        return { sent: 0, noEmail: true };
    const [date, shift, month] = [String(request.date), String(request.shift), String(request.month)];
    const published = await store.get('published', (0, rules_js_1.scheduleId)(month));
    const draft = await store.get('schedules', (0, rules_js_1.scheduleId)(month));
    // Their own hours: on the schedule, or what was saved when they called out
    const saved = (_c = ((_b = draft === null || draft === void 0 ? void 0 : draft.callOuts) !== null && _b !== void 0 ? _b : {})[`${date}_${shift}_${staffId}`]) === null || _c === void 0 ? void 0 : _c.times;
    const onSchedule = (0, rules_js_1.assignedTo)((_d = published === null || published === void 0 ? void 0 : published.assignments) !== null && _d !== void 0 ? _d : {}, date, shift).includes(staffId);
    const times = (saved !== null && saved !== void 0 ? saved : (onSchedule ? (0, rules_js_1.timesFor)(published === null || published === void 0 ? void 0 : published.assignments, date, shift, staffId) : (0, rules_js_1.usualTimes)(shift)));
    const settings = await store.get('settings', 'scheduling');
    const message = decisionEmail(person === null || person === void 0 ? void 0 : person.name, kind, status, `${(0, rules_js_1.formatDate)((0, rules_js_1.startDate)(date, times))}, ${shiftLabel(shift, times)}`, typeof (settings === null || settings === void 0 ? void 0 : settings.callOutPhone) === 'string' ? settings.callOutPhone : '');
    await mail.send(Object.assign({ to: email }, message));
    await store.runTransaction(async (tx) => {
        tx.update(collection, id, [{ path: ['emailedStatus'], value: status }, { path: ['emailedAt'], value: store_1.SERVER_TIMESTAMP }]);
    });
    return { sent: 1 };
}
//# sourceMappingURL=staffEmail.js.map