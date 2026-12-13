"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveHours = resolveHours;
exports.reviewPlacement = reviewPlacement;
exports.assignToShift = assignToShift;
exports.removeFromShift = removeFromShift;
exports.swapShifts = swapShifts;
const rules_js_1 = require("../scheduling/rules.js");
const suggest_js_1 = require("../scheduling/suggest.js");
const errors_1 = require("./errors");
const ids_1 = require("./ids");
const store_1 = require("./store");
function shiftTitle(shift) {
    return rules_js_1.SHIFTS[shift].name;
}
function rosterFrom(id, data) {
    var _a;
    return {
        id,
        name: typeof data.name === 'string' ? data.name : '',
        job: typeof data.job === 'string' ? data.job : '',
        employment: typeof data.employment === 'string' ? data.employment : '',
        maxHours: typeof data.maxHours === 'number' ? data.maxHours : null,
        guaranteed: (_a = data.guaranteed) !== null && _a !== void 0 ? _a : {},
        active: data.active !== false,
        email: typeof data.email === 'string' ? data.email : '',
    };
}
function idsOn(all, date, shift) {
    var _a;
    const value = (_a = all === null || all === void 0 ? void 0 : all[date]) === null || _a === void 0 ? void 0 : _a[shift];
    if (value == null)
        return [];
    if (!Array.isArray(value))
        throw new errors_1.ActionError('The schedule data for that shift is not a list of people.');
    return value.filter((id) => typeof id === 'string');
}
function shiftFields(date, shift, ids, times) {
    const kept = Object.fromEntries(Object.entries(times !== null && times !== void 0 ? times : {}).filter(([id]) => ids.includes(id)));
    return [
        { path: ['assignments', date, shift], value: ids },
        { path: ['assignments', date, 'times', shift], value: kept },
    ];
}
function assignmentsOf(doc) {
    const value = doc === null || doc === void 0 ? void 0 : doc.assignments;
    if (value == null)
        return {};
    if (typeof value !== 'object' || Array.isArray(value))
        throw new errors_1.ActionError('That schedule could not be read.');
    return value;
}
function requireBoth(draft, posted) {
    if (!draft)
        throw new errors_1.ActionError('There is no draft schedule for that month.');
    if (!posted)
        throw new errors_1.ActionError('That month is not posted yet, so staff would not see the change. Post the schedule on the admin page first.');
    return { draft, posted };
}
/** Schedule hour numbers, the same from/to suggest_coverage returns. Omit both for the usual shift. */
function resolveHours(shift, from, to) {
    if (from === undefined && to === undefined)
        return { hours: (0, rules_js_1.usualTimes)(shift), custom: false };
    if (typeof from !== 'number' || typeof to !== 'number' || Number.isNaN(from) || Number.isNaN(to)) {
        throw new errors_1.ActionError('from and to must both be numbers. Use the schedule hours suggest_coverage returns, such as 9 and 21, or 21 and 33 for a night shift.');
    }
    if (from >= to)
        throw new errors_1.ActionError('from must be earlier than to.');
    const usual = (0, rules_js_1.usualTimes)(shift);
    if (from >= usual.to || to <= usual.from) {
        throw new errors_1.ActionError(`Those hours are outside ${shiftTitle(shift)}. Add them to the shift closest to those hours.`);
    }
    return { hours: { from, to }, custom: from !== usual.from || to !== usual.to };
}
function offDatesOf(doc) {
    return Array.isArray(doc === null || doc === void 0 ? void 0 : doc.offDates) ? doc.offDates.filter((date) => typeof date === 'string') : [];
}
function weeklyOf(person, usual, monthly) {
    const weekly = (0, rules_js_1.shiftsFor)(person, usual, monthly);
    if (!weekly || typeof weekly !== 'object' || Array.isArray(weekly))
        return {};
    return weekly;
}
function callOutsOf(draft) {
    const raw = draft === null || draft === void 0 ? void 0 : draft.callOuts;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return [];
    return Object.values(raw).map((value) => ({
        staffId: typeof (value === null || value === void 0 ? void 0 : value.staffId) === 'string' ? value.staffId : '',
        date: typeof (value === null || value === void 0 ? void 0 : value.date) === 'string' ? value.date : '',
    })).filter((value) => value.staffId && value.date);
}
function withPerson(all, date, shift, staffId, custom) {
    var _a, _b, _c;
    const next = structuredClone(all);
    const day = Object.assign({}, ((_a = next[date]) !== null && _a !== void 0 ? _a : {}));
    const ids = [...(Array.isArray(day[shift]) ? day[shift] : []).filter((id) => id !== staffId), staffId];
    day[shift] = ids;
    const times = Object.assign({}, ((_b = day.times) !== null && _b !== void 0 ? _b : {}));
    const shiftTimes = Object.assign({}, ((_c = times[shift]) !== null && _c !== void 0 ? _c : {}));
    if (custom)
        shiftTimes[staffId] = custom;
    else
        delete shiftTimes[staffId];
    times[shift] = shiftTimes;
    day.times = times;
    next[date] = day;
    return next;
}
function withoutPerson(all, date, shift, staffId) {
    var _a, _b;
    const next = structuredClone(all);
    const day = Object.assign({}, ((_a = next[date]) !== null && _a !== void 0 ? _a : {}));
    day[shift] = [...(Array.isArray(day[shift]) ? day[shift] : [])].filter((id) => id !== staffId);
    if ((_b = day.times) === null || _b === void 0 ? void 0 : _b[shift]) {
        const shiftTimes = Object.assign({}, day.times[shift]);
        delete shiftTimes[staffId];
        day.times = Object.assign(Object.assign({}, day.times), { [shift]: shiftTimes });
    }
    next[date] = day;
    return next;
}
function reviewPlacement(input) {
    var _a;
    const { person, date, shift, hours, assignments, weekly, offDates, callOuts, staff, adding } = input;
    const hard = [];
    const warnings = [];
    if (!person.name)
        hard.push('No staff member with that id.');
    else if (!person.active)
        hard.push(`${person.name} is not active, so the schedule page will not add them.`);
    if (adding && idsOn(assignments, date, shift).includes(person.id))
        hard.push(`${person.name} is already on that shift.`);
    const others = rules_js_1.SHIFT_IDS.filter((other) => other !== shift && (0, rules_js_1.assignedTo)(assignments, date, other).includes(person.id));
    if (others.length)
        hard.push(`${person.name} is already working ${others.map((other) => shiftTitle(other)).join(' and ')} that day.`);
    if ((0, rules_js_1.breaksRest)(assignments, person.id, date, shift, hours))
        hard.push(`${person.name} would have less than 10 hours of rest around that shift.`);
    // 12am hours are worked the day after the schedule date
    const dayOff = ((_a = offDates[person.id]) !== null && _a !== void 0 ? _a : []).includes((0, rules_js_1.startDate)(date, hours));
    if (dayOff)
        hard.push(`${person.name} has that date off.`);
    if (callOuts.some((callOut) => callOut.staffId === person.id && callOut.date === date)) {
        hard.push(`${person.name} has a recorded call-out that day.`);
    }
    const week = (0, rules_js_1.weekHours)(assignments, person.id, date) + (adding ? hours.to - hours.from : 0);
    if (adding && week > (0, rules_js_1.maxHoursOf)(person))
        hard.push(`${person.name} would be at ${week} hours that week, over their ${(0, rules_js_1.maxHoursOf)(person)}-hour limit.`);
    if (adding && week > rules_js_1.OVERTIME_AFTER)
        warnings.push(`overtime: ${week} hours`);
    if (adding && !dayOff && !(0, rules_js_1.isAvailable)(person, date, shift, weekly, offDates, hours)) {
        warnings.push('not on their usual availability');
    }
    if (adding) {
        const mix = (0, suggest_js_1.reasonsAgainst)({ assignments, staff, weekly, offDates, callOuts }, person, date, shift, hours)
            .filter((reason) => reason === 'would make 3 DSPs, no nurse');
        warnings.push(...mix);
    }
    return { hard: [...new Set(hard)], warnings: [...new Set(warnings)], hours, custom: false };
}
function nurseWarnings(assignments, date, staff, weekly, offDates) {
    const problems = (0, rules_js_1.findProblems)({ month: date.slice(0, 7), assignments, staff, weekly, offDates });
    return problems.filter((problem) => problem.date === date && problem.type === 'nurse' && problem.message).map((problem) => problem.message);
}
function refusal(name, review, override) {
    const blocked = review.hard.filter((item) => override ? /already on that shift|not active|No staff member/.test(item) : true);
    if (!blocked.length)
        return;
    const overridable = review.hard.filter((item) => !/already on that shift|not active|No staff member/.test(item));
    const lines = [`Cannot assign ${name}.`, ...blocked.map((item) => `- ${item}`)];
    if (!override && overridable.length) {
        lines.push('The schedule page would still let a manager add them. Pass override true to do that.');
    }
    throw new errors_1.ActionError(lines.join(' '));
}
function fieldsFrom(all, slots) {
    return slots.flatMap((slot) => { var _a, _b; return shiftFields(slot.date, slot.shift, idsOn(all, slot.date, slot.shift), (_b = (_a = all[slot.date]) === null || _a === void 0 ? void 0 : _a.times) === null || _b === void 0 ? void 0 : _b[slot.shift]); });
}
async function readPersonContext(tx, personId, month) {
    const staffDoc = await tx.get('staff', personId);
    if (!staffDoc || typeof staffDoc.name !== 'string' || !staffDoc.name.trim())
        throw new errors_1.ActionError('No staff member with that id.');
    const person = rosterFrom(personId, staffDoc);
    const monthly = await tx.get('monthAvailability', `${month}_${personId}`);
    const availability = weeklyOf(person, await tx.get('availability', personId), monthly);
    const offDates = offDatesOf(monthly);
    return { person, availability, offDates };
}
async function readMonth(tx, month) {
    const key = (0, rules_js_1.scheduleId)(month);
    const draft = await tx.get('schedules', key);
    const posted = await tx.get('published', key);
    const previous = (0, rules_js_1.scheduleId)((0, rules_js_1.addMonths)(month, -1));
    const next = (0, rules_js_1.scheduleId)((0, rules_js_1.addMonths)(month, 1));
    return Object.assign(Object.assign({ month,
        key }, requireBoth(draft, posted)), { before: assignmentsOf(await tx.get('schedules', previous)), after: assignmentsOf(await tx.get('schedules', next)) });
}
function mergedDraft(monthDoc, draftAssignments) {
    return Object.assign(Object.assign(Object.assign({}, monthDoc.before), monthDoc.after), draftAssignments);
}
function writePair(tx, key, draftAssignments, postedAssignments, slots, people) {
    tx.update('schedules', key, [...fieldsFrom(draftAssignments, slots), { path: ['updatedAt'], value: store_1.SERVER_TIMESTAMP }]);
    tx.update('published', key, [
        ...fieldsFrom(postedAssignments, slots),
        ...people.map((person) => ({ path: ['people', person.id], value: { name: person.name, job: person.job || null } })),
        { path: ['publishedAt'], value: store_1.SERVER_TIMESTAMP },
    ]);
}
async function assignToShift(store, input) {
    const date = (0, ids_1.parseDate)(input.date);
    const shift = (0, ids_1.parseShift)(input.shift);
    const staffId = (0, ids_1.parseStaffId)(input.staffId);
    const override = (0, ids_1.optionalBoolean)(input.override, 'override') === true;
    const dryRun = (0, ids_1.optionalBoolean)(input.dryRun, 'dryRun') === true;
    const requested = resolveHours(shift, input.from, input.to);
    const month = date.slice(0, 7);
    const roster = (await store.list('staff')).map((doc) => rosterFrom(doc.id, doc.data));
    return store.runTransaction(async (tx) => {
        const monthDoc = await readMonth(tx, month);
        const { person, availability, offDates } = await readPersonContext(tx, staffId, month);
        const draftAssignments = assignmentsOf(monthDoc.draft);
        const postedAssignments = assignmentsOf(monthDoc.posted);
        const callOuts = callOutsOf(monthDoc.draft);
        const gap = (0, rules_js_1.openGaps)(postedAssignments, date, ((id) => { var _a; return (_a = roster.find((member) => member.id === id)) === null || _a === void 0 ? void 0 : _a.job; }))
            .find((item) => item.shift === shift);
        const hours = requested.custom || input.from !== undefined ? requested.hours : (gap === null || gap === void 0 ? void 0 : gap.partial) ? { from: gap.from, to: gap.to } : requested.hours;
        const custom = input.from !== undefined ? requested.custom : Boolean(gap === null || gap === void 0 ? void 0 : gap.partial);
        const base = mergedDraft(monthDoc, draftAssignments);
        const staff = roster.map((member) => member.id === staffId ? person : member);
        const weekly = { [staffId]: availability };
        const off = { [staffId]: offDates };
        const review = reviewPlacement({
            person, date, shift, hours, assignments: base, weekly, offDates: off, callOuts, staff, adding: true,
        });
        review.custom = custom;
        review.warnings.push(...nurseWarnings(withPerson(base, date, shift, staffId, custom ? hours : null), date, staff, weekly, off));
        refusal(person.name, review, override);
        const result = Object.assign(Object.assign({ message: dryRun ? 'Dry run only. Nothing was written.' : `${person.name} is on the posted schedule.`, dryRun,
            staffId, staffName: person.name, date,
            shift, shiftName: shiftTitle(shift) }, hours), { hoursAdded: hours.to - hours.from, custom, warnings: review.warnings, overridden: override ? review.hard.filter((item) => !/already on that shift|not active|No staff member/.test(item)) : [] });
        if (dryRun)
            return result;
        const nextDraft = withPerson(draftAssignments, date, shift, staffId, custom ? hours : null);
        const nextPosted = withPerson(postedAssignments, date, shift, staffId, custom ? hours : null);
        writePair(tx, monthDoc.key, nextDraft, nextPosted, [{ date, shift }], [person]);
        tx.add('auditLog', {
            actor: 'mcp',
            action: 'assign_to_shift',
            at: store_1.SERVER_TIMESTAMP,
            staffId,
            date,
            shift,
            summary: result.message,
            warnings: review.warnings,
            overridden: result.overridden,
        });
        return Object.assign(Object.assign({}, result), { audited: true });
    });
}
async function removeFromShift(store, input) {
    const date = (0, ids_1.parseDate)(input.date);
    const shift = (0, ids_1.parseShift)(input.shift);
    const staffId = (0, ids_1.parseStaffId)(input.staffId);
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (!reason || reason.length > 500)
        throw new errors_1.ActionError('reason is required and must be 500 characters or fewer.');
    const month = date.slice(0, 7);
    return store.runTransaction(async (tx) => {
        const monthDoc = await readMonth(tx, month);
        const staffDoc = await tx.get('staff', staffId);
        const name = typeof (staffDoc === null || staffDoc === void 0 ? void 0 : staffDoc.name) === 'string' && staffDoc.name.trim() ? staffDoc.name : 'This person';
        const draftAssignments = assignmentsOf(monthDoc.draft);
        const postedAssignments = assignmentsOf(monthDoc.posted);
        const onDraft = idsOn(draftAssignments, date, shift).includes(staffId);
        const onPosted = idsOn(postedAssignments, date, shift).includes(staffId);
        if (!onDraft && !onPosted)
            throw new errors_1.ActionError(`${name} is not on that shift.`);
        const nextDraft = withoutPerson(draftAssignments, date, shift, staffId);
        const nextPosted = withoutPerson(postedAssignments, date, shift, staffId);
        writePair(tx, monthDoc.key, nextDraft, nextPosted, [{ date, shift }], []);
        const message = `${name} was removed from the posted schedule. This was not recorded as a call-out.`;
        tx.add('auditLog', {
            actor: 'mcp', action: 'remove_from_shift', at: store_1.SERVER_TIMESTAMP, staffId, date, shift, reason, summary: message,
        });
        return {
            message,
            staffId,
            staffName: name,
            date,
            shift,
            shiftName: shiftTitle(shift),
            reason,
            audited: true,
        };
    });
}
async function swapShifts(store, input) {
    const left = { date: (0, ids_1.parseDate)(input.dateA, 'dateA'), shift: (0, ids_1.parseShift)(input.shiftA), staffId: (0, ids_1.parseStaffId)(input.staffA) };
    const right = { date: (0, ids_1.parseDate)(input.dateB, 'dateB'), shift: (0, ids_1.parseShift)(input.shiftB), staffId: (0, ids_1.parseStaffId)(input.staffB) };
    if (left.staffId === right.staffId)
        throw new errors_1.ActionError('Choose two different people.');
    if (left.date === right.date && left.shift === right.shift)
        throw new errors_1.ActionError('Choose two different shifts.');
    const override = (0, ids_1.optionalBoolean)(input.override, 'override') === true;
    const roster = (await store.list('staff')).map((doc) => rosterFrom(doc.id, doc.data));
    return store.runTransaction(async (tx) => {
        var _a, _b, _c, _d, _e, _f;
        const months = [...new Set([left.date.slice(0, 7), right.date.slice(0, 7)])];
        const monthDocs = new Map();
        for (const month of months)
            monthDocs.set(month, await readMonth(tx, month));
        const contexts = [
            await readPersonContext(tx, left.staffId, left.date.slice(0, 7)),
            await readPersonContext(tx, right.staffId, right.date.slice(0, 7)),
        ];
        const byStaff = new Map(contexts.map((item) => [item.person.id, item]));
        const drafts = new Map();
        const posteds = new Map();
        for (const [month, doc] of monthDocs) {
            drafts.set(month, assignmentsOf(doc.draft));
            posteds.set(month, assignmentsOf(doc.posted));
        }
        const taken = (all, slot, staffId) => { var _a; return idsOn((_a = all.get(slot.date.slice(0, 7))) !== null && _a !== void 0 ? _a : {}, slot.date, slot.shift).includes(staffId); };
        if (!taken(drafts, left, left.staffId) && !taken(posteds, left, left.staffId)) {
            throw new errors_1.ActionError(`${(_b = (_a = byStaff.get(left.staffId)) === null || _a === void 0 ? void 0 : _a.person.name) !== null && _b !== void 0 ? _b : 'The first person'} is not on the first shift.`);
        }
        if (!taken(drafts, right, right.staffId) && !taken(posteds, right, right.staffId)) {
            throw new errors_1.ActionError(`${(_d = (_c = byStaff.get(right.staffId)) === null || _c === void 0 ? void 0 : _c.person.name) !== null && _d !== void 0 ? _d : 'The second person'} is not on the second shift.`);
        }
        const customOn = (all, slot, staffId) => {
            var _a, _b, _c, _d;
            const month = slot.date.slice(0, 7);
            const value = (_d = (_c = (_b = (_a = all.get(month)) === null || _a === void 0 ? void 0 : _a[slot.date]) === null || _b === void 0 ? void 0 : _b.times) === null || _c === void 0 ? void 0 : _c[slot.shift]) === null || _d === void 0 ? void 0 : _d[staffId];
            return value && typeof value.from === 'number' && typeof value.to === 'number' ? { from: value.from, to: value.to } : null;
        };
        const apply = (all) => {
            const leftHours = customOn(all, left, left.staffId);
            const rightHours = customOn(all, right, right.staffId);
            const next = new Map();
            for (const [month, assignments] of all)
                next.set(month, structuredClone(assignments));
            const drop = (slot, staffId) => {
                var _a;
                const month = slot.date.slice(0, 7);
                next.set(month, withoutPerson((_a = next.get(month)) !== null && _a !== void 0 ? _a : {}, slot.date, slot.shift, staffId));
            };
            const add = (slot, staffId, hours) => {
                var _a;
                const month = slot.date.slice(0, 7);
                next.set(month, withPerson((_a = next.get(month)) !== null && _a !== void 0 ? _a : {}, slot.date, slot.shift, staffId, hours));
            };
            drop(left, left.staffId);
            drop(right, right.staffId);
            add(right, left.staffId, rightHours);
            add(left, right.staffId, leftHours);
            return next;
        };
        const nextDrafts = apply(drafts);
        const nextPosteds = apply(posteds);
        const reviews = [left, right].map((_, index) => {
            var _a, _b, _c, _d, _e;
            const destination = index === 0 ? right : left;
            const incoming = index === 0 ? left.staffId : right.staffId;
            const person = byStaff.get(incoming).person;
            const month = destination.date.slice(0, 7);
            const monthDoc = monthDocs.get(month);
            const after = Object.assign(Object.assign(Object.assign({}, monthDoc.before), monthDoc.after), nextDrafts.get(month));
            const hours = (_e = (_d = (_c = (_b = (_a = nextDrafts.get(month)) === null || _a === void 0 ? void 0 : _a[destination.date]) === null || _b === void 0 ? void 0 : _b.times) === null || _c === void 0 ? void 0 : _c[destination.shift]) === null || _d === void 0 ? void 0 : _d[incoming]) !== null && _e !== void 0 ? _e : (0, rules_js_1.usualTimes)(destination.shift);
            const context = byStaff.get(incoming);
            const staff = roster.map((member) => member.id === incoming ? person : member);
            const weekly = { [incoming]: context.availability };
            const offDates = { [incoming]: context.offDates };
            const review = reviewPlacement({
                person,
                date: destination.date,
                shift: destination.shift,
                hours,
                assignments: withoutPerson(after, destination.date, destination.shift, incoming),
                weekly,
                offDates,
                callOuts: callOutsOf(monthDoc.draft),
                staff,
                adding: true,
            });
            review.warnings.push(...nurseWarnings(after, destination.date, staff, weekly, offDates));
            return review;
        });
        reviews.forEach((review, index) => refusal(byStaff.get(index === 0 ? left.staffId : right.staffId).person.name, review, override));
        const slotsFor = (month) => [left, right].filter((slot) => slot.date.slice(0, 7) === month);
        for (const [month, doc] of monthDocs) {
            writePair(tx, doc.key, (_e = nextDrafts.get(month)) !== null && _e !== void 0 ? _e : {}, (_f = nextPosteds.get(month)) !== null && _f !== void 0 ? _f : {}, slotsFor(month), [byStaff.get(left.staffId).person, byStaff.get(right.staffId).person]);
        }
        const message = `${byStaff.get(left.staffId).person.name} and ${byStaff.get(right.staffId).person.name} swapped shifts. The posted schedule is updated.`;
        tx.add('auditLog', {
            actor: 'mcp',
            action: 'swap_shifts',
            at: store_1.SERVER_TIMESTAMP,
            summary: message,
            date: left.date,
            shift: left.shift,
            staffId: left.staffId,
            warnings: reviews.flatMap((review) => review.warnings),
        });
        return {
            message,
            warnings: reviews.flatMap((review) => review.warnings),
            overridden: override ? reviews.flatMap((review) => review.hard.filter((item) => !/already on that shift|not active|No staff member/.test(item))) : [],
            audited: true,
        };
    });
}
//# sourceMappingURL=fill.js.map