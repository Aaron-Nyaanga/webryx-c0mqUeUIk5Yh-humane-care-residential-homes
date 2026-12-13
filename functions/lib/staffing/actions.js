"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.approveShiftRequest = approveShiftRequest;
exports.declineShiftRequest = declineShiftRequest;
exports.recordCallOut = recordCallOut;
exports.keepOnShift = keepOnShift;
exports.undoCallOut = undoCallOut;
const rules_js_1 = require("../scheduling/rules.js");
const errors_1 = require("./errors");
const ids_1 = require("./ids");
const store_1 = require("./store");
// These writes follow ManageSchedule.jsx (callOut, undoCallOut, answerCallOut, decide).
// The posted schedule is what staff see. callOuts stay on the draft and are never copied over.
// There is no separate "needs coverage" flag: removing the person opens the spot.
const SPOT_CHANGED = 'That spot was filled or its hours changed. Check the day, post any changes, then try again.';
const CALL_OUT_CHANGED = 'They cancelled this call-out, or someone already answered it.';
function personOf(data) {
    if (!data || typeof data.name !== 'string' || !data.name.trim())
        throw new errors_1.ActionError('No staff member with that id.');
    return { name: data.name, job: data.job };
}
function assignmentsOf(doc) {
    const value = doc === null || doc === void 0 ? void 0 : doc.assignments;
    if (value == null)
        return {};
    if (typeof value !== 'object' || Array.isArray(value))
        throw new errors_1.ActionError('That schedule could not be read.');
    return value;
}
function requireSchedule(doc, kind) {
    if (!doc) {
        throw new errors_1.ActionError(kind === 'posted'
            ? 'That month is not posted yet, so staff would not see the change. Post the schedule on the admin page first.'
            : 'There is no draft schedule for that month.');
    }
    return doc;
}
function idsOn(all, date, shift) {
    var _a;
    const value = (_a = all === null || all === void 0 ? void 0 : all[date]) === null || _a === void 0 ? void 0 : _a[shift];
    if (value == null)
        return [];
    if (!Array.isArray(value) || value.some((id) => typeof id !== 'string')) {
        throw new errors_1.ActionError('The schedule data for that shift is not a list of people.');
    }
    return value;
}
/** Same field paths as shiftUpdate in ManageSchedule.jsx. Dates stay one segment, so hyphens are safe. */
function shiftFields(date, shift, ids, times) {
    const kept = Object.fromEntries(Object.entries(times !== null && times !== void 0 ? times : {}).filter(([id]) => ids.includes(id)));
    return [
        { path: ['assignments', date, shift], value: ids },
        { path: ['assignments', date, 'times', shift], value: kept },
    ];
}
function withoutId(times, staffId) {
    return Object.fromEntries(Object.entries(times !== null && times !== void 0 ? times : {}).filter(([id]) => id !== staffId));
}
function spotFor(month, all, target) {
    return (0, rules_js_1.openSpots)(month, all)
        .find((spot) => spot.date === target.date && spot.shift === target.shift);
}
function audit(action, summary, target) {
    return {
        actor: 'mcp',
        action,
        at: store_1.SERVER_TIMESTAMP,
        staffId: target.staffId,
        date: target.date,
        shift: target.shift,
        requestId: target.id,
        summary,
    };
}
function hoursOf(from, to) {
    return { from, to, hoursLabel: (0, rules_js_1.formatTimes)({ from, to }) };
}
function shiftName(shift) {
    return rules_js_1.SHIFTS[shift].name;
}
function targetFrom(input) {
    return (0, ids_1.resolveShiftTarget)(input);
}
async function approveShiftRequest(store, input) {
    const target = targetFrom(input);
    const confirmPartial = (0, ids_1.optionalBoolean)(input.confirmPartial, 'confirmPartial') === true;
    const month = target.date.slice(0, 7);
    const scheduleKey = (0, rules_js_1.scheduleId)(month);
    return store.runTransaction(async (tx) => {
        var _a;
        const request = await tx.get('shiftRequests', target.id);
        const staffDoc = await tx.get('staff', target.staffId);
        const draftDoc = await tx.get('schedules', scheduleKey);
        const postedDoc = await tx.get('published', scheduleKey);
        if (!request)
            throw new errors_1.ActionError('No shift request with that id.');
        if (request.status !== 'pending')
            throw new errors_1.ActionError('That request is not waiting for a decision.');
        if (request.date !== target.date || request.shift !== target.shift || request.staffId !== target.staffId || request.month !== month) {
            throw new errors_1.ActionError('That request does not match the shift.');
        }
        const staff = personOf(staffDoc);
        const draft = requireSchedule(draftDoc, 'draft');
        const posted = requireSchedule(postedDoc, 'posted');
        const draftAssignments = assignmentsOf(draft);
        const postedAssignments = assignmentsOf(posted);
        const offered = spotFor(month, postedAssignments, target);
        const draftSpot = spotFor(month, draftAssignments, target);
        // The hours on the draft and the posted copy must still be the ones being approved.
        if (!offered || (draftSpot === null || draftSpot === void 0 ? void 0 : draftSpot.from) !== offered.from || (draftSpot === null || draftSpot === void 0 ? void 0 : draftSpot.to) !== offered.to)
            throw new errors_1.ActionError(SPOT_CHANGED);
        if (idsOn(postedAssignments, target.date, target.shift).includes(target.staffId) || idsOn(draftAssignments, target.date, target.shift).includes(target.staffId)) {
            throw new errors_1.ActionError('That person is already on that shift.');
        }
        if (offered.partial && !confirmPartial) {
            throw new errors_1.ActionError(`This spot is only ${(0, rules_js_1.formatTimes)(offered)}. Pass confirmPartial true to approve ${staff.name} for those hours.`);
        }
        const fill = (all) => {
            var _a, _b, _c;
            return shiftFields(target.date, target.shift, [...idsOn(all, target.date, target.shift), target.staffId], Object.assign(Object.assign({}, ((_c = (_b = (_a = all[target.date]) === null || _a === void 0 ? void 0 : _a.times) === null || _b === void 0 ? void 0 : _b[target.shift]) !== null && _c !== void 0 ? _c : {})), (offered.partial ? { [target.staffId]: { from: offered.from, to: offered.to } } : {})));
        };
        const message = 'Request approved and the posted schedule is updated.';
        tx.update('schedules', scheduleKey, [...fill(draftAssignments), { path: ['updatedAt'], value: store_1.SERVER_TIMESTAMP }]);
        tx.update('published', scheduleKey, [
            ...fill(postedAssignments),
            { path: ['people', target.staffId], value: { name: staff.name, job: (_a = staff.job) !== null && _a !== void 0 ? _a : null } },
            { path: ['publishedAt'], value: store_1.SERVER_TIMESTAMP },
        ]);
        tx.update('shiftRequests', target.id, [
            { path: ['status'], value: 'approved' },
            { path: ['decidedAt'], value: store_1.SERVER_TIMESTAMP },
        ]);
        tx.add('auditLog', audit('approve_shift_request', message, target));
        return Object.assign(Object.assign({ message, requestId: target.id, staffId: target.staffId, staffName: staff.name, date: target.date, shift: target.shift, shiftName: shiftName(target.shift), partial: offered.partial }, hoursOf(offered.from, offered.to)), { audited: true });
    });
}
async function declineShiftRequest(store, input) {
    const target = targetFrom(input);
    return store.runTransaction(async (tx) => {
        const request = await tx.get('shiftRequests', target.id);
        const staffDoc = await tx.get('staff', target.staffId);
        if (!request)
            throw new errors_1.ActionError('No shift request with that id.');
        if (request.status !== 'pending')
            throw new errors_1.ActionError('That request is not waiting for a decision.');
        if (request.date !== target.date || request.shift !== target.shift || request.staffId !== target.staffId) {
            throw new errors_1.ActionError('That request does not match the shift.');
        }
        const message = 'Request declined.';
        tx.update('shiftRequests', target.id, [
            { path: ['status'], value: 'declined' },
            { path: ['decidedAt'], value: store_1.SERVER_TIMESTAMP },
        ]);
        tx.add('auditLog', audit('decline_shift_request', message, target));
        return {
            message,
            requestId: target.id,
            staffId: target.staffId,
            staffName: typeof (staffDoc === null || staffDoc === void 0 ? void 0 : staffDoc.name) === 'string' ? staffDoc.name : null,
            date: target.date,
            shift: target.shift,
            shiftName: shiftName(target.shift),
            audited: true,
        };
    });
}
function customHours(value) {
    if (value == null)
        return null;
    if (typeof value !== 'object' || Array.isArray(value))
        throw new errors_1.ActionError('That call-out has hours this tool does not understand.');
    const from = value.from;
    const to = value.to;
    if (typeof from !== 'number' || typeof to !== 'number')
        throw new errors_1.ActionError('That call-out has hours this tool does not understand.');
    return { from, to };
}
function assertCallOutShape(request, target) {
    const month = target.date.slice(0, 7);
    if (request.date !== target.date || request.shift !== target.shift || request.staffId !== target.staffId || request.month !== month) {
        throw new errors_1.ActionError('That call-out request does not match the shift.');
    }
}
async function recordCallOut(store, input, clock) {
    const target = targetFrom(input);
    const confirmRequest = (0, ids_1.optionalBoolean)(input.confirmRequest, 'confirmRequest') === true;
    const month = target.date.slice(0, 7);
    const scheduleKey = (0, rules_js_1.scheduleId)(month);
    const outcome = await store.runTransaction(async (tx) => {
        var _a;
        const request = await tx.get('callOutRequests', target.id);
        const staffDoc = await tx.get('staff', target.staffId);
        const draftDoc = await tx.get('schedules', scheduleKey);
        const postedDoc = await tx.get('published', scheduleKey);
        if (confirmRequest && (request === null || request === void 0 ? void 0 : request.status) !== 'pending')
            throw new errors_1.ActionError(CALL_OUT_CHANGED);
        if (request)
            assertCallOutShape(request, target);
        const staff = personOf(staffDoc);
        const draft = requireSchedule(draftDoc, 'draft');
        const posted = requireSchedule(postedDoc, 'posted');
        const postedAssignments = assignmentsOf(posted);
        const onShift = idsOn(postedAssignments, target.date, target.shift).includes(target.staffId);
        if (!onShift) {
            if (!confirmRequest)
                throw new errors_1.ActionError('That person is not on the posted shift.');
            const message = 'Cleared.';
            tx.update('callOutRequests', target.id, [
                { path: ['status'], value: 'confirmed' },
                { path: ['decidedAt'], value: store_1.SERVER_TIMESTAMP },
            ]);
            tx.add('auditLog', audit('record_call_out', message, target));
            return { message, removed: false, staffName: staff.name };
        }
        const draftAssignments = assignmentsOf(draft);
        const own = (_a = (0, rules_js_1.customTimes)(postedAssignments, target.date, target.shift, target.staffId)) !== null && _a !== void 0 ? _a : null;
        const remove = (all) => {
            var _a, _b;
            return shiftFields(target.date, target.shift, idsOn(all, target.date, target.shift).filter((id) => id !== target.staffId), (_b = (_a = all[target.date]) === null || _a === void 0 ? void 0 : _a.times) === null || _b === void 0 ? void 0 : _b[target.shift]);
        };
        const message = `${staff.name} is off that shift. The open spot is on the posted schedule.`;
        tx.update('schedules', scheduleKey, [
            ...remove(draftAssignments),
            { path: ['callOuts', target.id], value: { date: target.date, shift: target.shift, staffId: target.staffId, times: own, recordedAt: clock.now().toISOString() } },
            { path: ['updatedAt'], value: store_1.SERVER_TIMESTAMP },
        ]);
        tx.update('published', scheduleKey, [...remove(postedAssignments), { path: ['publishedAt'], value: store_1.SERVER_TIMESTAMP }]);
        // Tells the employee they're off, whether or not they sent it from their page.
        tx.set('callOutRequests', target.id, Object.assign(Object.assign({ createdAt: store_1.SERVER_TIMESTAMP }, (request !== null && request !== void 0 ? request : {})), { month, date: target.date, shift: target.shift, staffId: target.staffId, status: 'confirmed', decidedAt: store_1.SERVER_TIMESTAMP }));
        tx.add('auditLog', audit('record_call_out', message, target));
        return { message, removed: true, staffName: staff.name };
    });
    let openSpot = null;
    if (outcome.removed) {
        const posted = await store.get('published', scheduleKey);
        const spot = spotFor(month, assignmentsOf(posted), target);
        if (spot)
            openSpot = Object.assign({ partial: spot.partial }, hoursOf(spot.from, spot.to));
    }
    return {
        message: outcome.message,
        requestId: target.id,
        staffId: target.staffId,
        staffName: outcome.staffName,
        date: target.date,
        shift: target.shift,
        shiftName: shiftName(target.shift),
        removedFromPosted: outcome.removed,
        openSpot,
        audited: true,
    };
}
async function keepOnShift(store, input) {
    const target = targetFrom(input);
    const month = target.date.slice(0, 7);
    const scheduleKey = (0, rules_js_1.scheduleId)(month);
    return store.runTransaction(async (tx) => {
        const request = await tx.get('callOutRequests', target.id);
        const staffDoc = await tx.get('staff', target.staffId);
        const postedDoc = await tx.get('published', scheduleKey);
        if (!request)
            throw new errors_1.ActionError('No call-out request with that id.');
        const staff = personOf(staffDoc);
        const posted = requireSchedule(postedDoc, 'posted');
        assertCallOutShape(request, target);
        if (request.status !== 'pending')
            throw new errors_1.ActionError('That call-out is not waiting for a decision.');
        if (!idsOn(assignmentsOf(posted), target.date, target.shift).includes(target.staffId)) {
            throw new errors_1.ActionError('They are already off this shift.');
        }
        const message = `${staff.name} stays on that shift. Their page asks them to call.`;
        tx.update('callOutRequests', target.id, [
            { path: ['status'], value: 'kept' },
            { path: ['decidedAt'], value: store_1.SERVER_TIMESTAMP },
        ]);
        tx.add('auditLog', audit('keep_on_shift', message, target));
        return {
            message,
            requestId: target.id,
            staffId: target.staffId,
            staffName: staff.name,
            date: target.date,
            shift: target.shift,
            shiftName: shiftName(target.shift),
            audited: true,
        };
    });
}
async function undoCallOut(store, input) {
    const target = targetFrom(input);
    const month = target.date.slice(0, 7);
    const scheduleKey = (0, rules_js_1.scheduleId)(month);
    return store.runTransaction(async (tx) => {
        var _a;
        // Read before delete, matching the schedule page transaction.
        await tx.get('callOutRequests', target.id);
        const staffDoc = await tx.get('staff', target.staffId);
        const draftDoc = await tx.get('schedules', scheduleKey);
        const postedDoc = await tx.get('published', scheduleKey);
        const staff = personOf(staffDoc);
        const draft = requireSchedule(draftDoc, 'draft');
        const posted = requireSchedule(postedDoc, 'posted');
        const callOuts = draft.callOuts;
        if (!callOuts || typeof callOuts !== 'object' || Array.isArray(callOuts) || !(target.id in callOuts)) {
            throw new errors_1.ActionError('There is no recorded call-out for that shift.');
        }
        const callOut = callOuts[target.id];
        if (!callOut || callOut.date !== target.date || callOut.shift !== target.shift || callOut.staffId !== target.staffId) {
            throw new errors_1.ActionError('That call-out does not match the shift.');
        }
        const own = customHours(callOut.times);
        const restore = (all) => {
            var _a, _b;
            return shiftFields(target.date, target.shift, [...idsOn(all, target.date, target.shift).filter((id) => id !== target.staffId), target.staffId], Object.assign(Object.assign({}, withoutId((_b = (_a = all[target.date]) === null || _a === void 0 ? void 0 : _a.times) === null || _b === void 0 ? void 0 : _b[target.shift], target.staffId)), (own ? { [target.staffId]: own } : {})));
        };
        const message = `${staff.name} is back on that shift. If someone was covering, remove them and post the change.`;
        tx.update('schedules', scheduleKey, [
            ...restore(assignmentsOf(draft)),
            { path: ['callOuts', target.id], value: store_1.DELETE_FIELD },
            { path: ['updatedAt'], value: store_1.SERVER_TIMESTAMP },
        ]);
        tx.update('published', scheduleKey, [
            ...restore(assignmentsOf(posted)),
            { path: ['people', target.staffId], value: { name: staff.name, job: (_a = staff.job) !== null && _a !== void 0 ? _a : null } },
            { path: ['publishedAt'], value: store_1.SERVER_TIMESTAMP },
        ]);
        tx.delete('callOutRequests', target.id);
        tx.add('auditLog', audit('undo_call_out', message, target));
        return {
            message,
            requestId: target.id,
            staffId: target.staffId,
            staffName: staff.name,
            date: target.date,
            shift: target.shift,
            shiftName: shiftName(target.shift),
            audited: true,
        };
    });
}
//# sourceMappingURL=actions.js.map