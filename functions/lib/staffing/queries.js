"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.jsonSafe = jsonSafe;
exports.listStaff = listStaff;
exports.getSchedule = getSchedule;
exports.listShiftRequests = listShiftRequests;
exports.listCallOuts = listCallOuts;
exports.getAvailability = getAvailability;
exports.suggestCoverage = suggestCoverage;
exports.listAudit = listAudit;
const rules_js_1 = require("../scheduling/rules.js");
const suggest_js_1 = require("../scheduling/suggest.js");
const clock_1 = require("./clock");
const errors_1 = require("./errors");
const ids_1 = require("./ids");
const LIST_CAP = 500;
function jsonSafe(value) {
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
        return value;
    if (value instanceof Date)
        return value.toISOString();
    if (typeof value === 'object') {
        const stamp = value;
        if (typeof stamp.toDate === 'function') {
            const date = stamp.toDate();
            if (date instanceof Date && !Number.isNaN(date.getTime()))
                return date.toISOString();
        }
        if (Array.isArray(value))
            return value.map((item) => jsonSafe(item));
        const out = {};
        for (const [key, child] of Object.entries(value)) {
            const next = jsonSafe(child);
            if (next !== undefined)
                out[key] = next;
        }
        return out;
    }
    return undefined;
}
function asStaff(id, data) {
    var _a;
    return {
        id,
        name: typeof data.name === 'string' ? data.name : '',
        email: typeof data.email === 'string' ? data.email : '',
        phone: typeof data.phone === 'string' ? data.phone : '',
        job: typeof data.job === 'string' ? data.job : '',
        employment: typeof data.employment === 'string' ? data.employment : '',
        maxHours: typeof data.maxHours === 'number' ? data.maxHours : null,
        guaranteed: (_a = jsonSafe(data.guaranteed)) !== null && _a !== void 0 ? _a : {},
        active: data.active !== false,
        hasAccess: data.hasAccess === true,
    };
}
function byName(a, b) {
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}
function shiftInfo(shift) {
    var _a, _b;
    const known = rules_js_1.SHIFTS[shift];
    return { shift, shiftName: (_a = known === null || known === void 0 ? void 0 : known.name) !== null && _a !== void 0 ? _a : shift, shiftTime: (_b = known === null || known === void 0 ? void 0 : known.time) !== null && _b !== void 0 ? _b : '' };
}
function describePeople(assignments, date, shift, staffById, people) {
    return (0, rules_js_1.assignedTo)(assignments, date, shift).map((id) => {
        const times = (0, rules_js_1.timesFor)(assignments, date, shift, id);
        const person = staffById.get(id);
        const posted = people[id];
        return {
            staffId: id,
            name: (person === null || person === void 0 ? void 0 : person.name) || (posted === null || posted === void 0 ? void 0 : posted.name) || null,
            job: (person === null || person === void 0 ? void 0 : person.job) || (posted === null || posted === void 0 ? void 0 : posted.job) || null,
            from: times.from,
            to: times.to,
            hoursLabel: (0, rules_js_1.formatTimes)(times),
            customHours: Boolean((0, rules_js_1.customTimes)(assignments, date, shift, id)),
        };
    });
}
function assignmentKey(all, date, shift) {
    return (0, rules_js_1.assignedTo)(all, date, shift).map((id) => {
        const own = (0, rules_js_1.customTimes)(all, date, shift, id);
        return own ? `${id} ${own.from}-${own.to}` : id;
    }).sort().join();
}
function sameAssignments(month, a, b) {
    return (0, rules_js_1.datesIn)(month).every((date) => rules_js_1.SHIFT_IDS.every((shift) => assignmentKey(a, date, shift) === assignmentKey(b, date, shift)));
}
async function loadStaff(store) {
    const docs = await store.list('staff');
    return docs.map((doc) => asStaff(doc.id, doc.data)).sort(byName);
}
async function loadContext(store, month) {
    var _a, _b, _c, _d;
    const previous = (0, rules_js_1.addMonths)(month, -1);
    const next = (0, rules_js_1.addMonths)(month, 1);
    const [staff, availability, monthly, nextMonthly, before, draft, after, posted, settings] = await Promise.all([
        loadStaff(store),
        store.list('availability'),
        store.list('monthAvailability', { whereField: 'month', whereValue: month }),
        store.list('monthAvailability', { whereField: 'month', whereValue: next }),
        store.get('schedules', (0, rules_js_1.scheduleId)(previous)),
        store.get('schedules', (0, rules_js_1.scheduleId)(month)),
        store.get('schedules', (0, rules_js_1.scheduleId)(next)),
        store.get('published', (0, rules_js_1.scheduleId)(month)),
        store.get('settings', 'scheduling'),
    ]);
    const usualOf = new Map(availability.map((doc) => [doc.id, doc.data]));
    const monthlyOf = new Map();
    const offDates = {};
    for (const doc of monthly) {
        const staffId = typeof doc.data.staffId === 'string' ? doc.data.staffId : doc.id.slice(month.length + 1);
        monthlyOf.set(staffId, doc.data);
        offDates[staffId] = Array.isArray(doc.data.offDates) ? doc.data.offDates : [];
    }
    // By weekday, or by date for people who pick dates each month
    const weekly = {};
    const workable = {}; // `weekly` plus the 12am shift on this month's last night
    const pickers = new Set();
    const nextOf = new Map(nextMonthly.map((doc) => [doc.id.slice(month.length + 1), doc.data]));
    for (const person of staff) {
        const { id } = person;
        weekly[id] = (0, rules_js_1.shiftsFor)(person, usualOf.get(id), monthlyOf.get(id));
        workable[id] = (0, rules_js_1.shiftsThrough)(person, usualOf.get(id), monthlyOf.get(id), month, nextOf.get(id));
        if ((0, rules_js_1.picksDates)(usualOf.get(id), monthlyOf.get(id)))
            pickers.add(id);
    }
    const draftAssignments = ((_a = draft === null || draft === void 0 ? void 0 : draft.assignments) !== null && _a !== void 0 ? _a : {});
    const postedAssignments = ((_b = posted === null || posted === void 0 ? void 0 : posted.assignments) !== null && _b !== void 0 ? _b : {});
    const merged = Object.assign(Object.assign(Object.assign({}, ((_c = before === null || before === void 0 ? void 0 : before.assignments) !== null && _c !== void 0 ? _c : {})), ((_d = after === null || after === void 0 ? void 0 : after.assignments) !== null && _d !== void 0 ? _d : {})), draftAssignments);
    const callOuts = callOutList(draft);
    return {
        staff,
        staffById: new Map(staff.map((person) => [person.id, person])),
        weekly,
        workable,
        pickers,
        monthlyOf,
        offDates,
        monthly,
        draft,
        posted,
        draftAssignments,
        postedAssignments,
        merged,
        callOuts,
        callOutPhone: typeof (settings === null || settings === void 0 ? void 0 : settings.callOutPhone) === 'string' ? settings.callOutPhone : null,
        confirmedStaff: new Set(monthly.map((doc) => (typeof doc.data.staffId === 'string' ? doc.data.staffId : doc.id.slice(month.length + 1)))),
    };
}
function callOutList(draft) {
    const raw = draft === null || draft === void 0 ? void 0 : draft.callOuts;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return [];
    return Object.entries(raw).map(([id, value]) => (Object.assign({ id }, (value && typeof value === 'object' ? value : {}))));
}
function contextForRules(loaded, assignments) {
    return {
        assignments,
        staff: loaded.staff,
        weekly: loaded.workable,
        offDates: loaded.offDates,
        callOuts: loaded.callOuts,
    };
}
async function listStaff(store, input) {
    const activeOnly = (0, ids_1.optionalBoolean)(input.activeOnly, 'activeOnly') === true;
    const staff = (await loadStaff(store)).filter((person) => !activeOnly || person.active);
    return {
        staff: staff.map((person) => {
            var _a;
            return (Object.assign(Object.assign({}, person), { jobLabel: (_a = rules_js_1.JOBS[person.job]) !== null && _a !== void 0 ? _a : person.job }));
        }),
    };
}
async function getSchedule(store, input, clock) {
    var _a, _b;
    const month = (0, ids_1.parseMonth)(input.month, (0, clock_1.monthInNewYork)(clock.now()));
    const dateFilter = input.date === undefined ? null : (0, ids_1.parseDate)(input.date);
    if (dateFilter && !dateFilter.startsWith(`${month}-`))
        throw new errors_1.ActionError('date is not in that month.');
    const loaded = await loadContext(store, month);
    const hasDraft = Boolean(loaded.draft);
    const hasPosted = Boolean(loaded.posted);
    const draftDiffersFromPosted = hasDraft && hasPosted && !sameAssignments(month, loaded.draftAssignments, loaded.postedAssignments);
    const view = hasPosted ? loaded.postedAssignments : loaded.draftAssignments;
    const people = ((_b = (_a = loaded.posted) === null || _a === void 0 ? void 0 : _a.people) !== null && _b !== void 0 ? _b : {});
    const problemSource = hasDraft ? loaded.merged : view;
    const problems = (hasDraft || hasPosted)
        ? (0, rules_js_1.findProblems)({ month, assignments: problemSource, staff: loaded.staff, weekly: loaded.workable, offDates: loaded.offDates })
        : [];
    const spots = (0, rules_js_1.openSpots)(month, view);
    const days = (0, rules_js_1.datesIn)(month).filter((date) => !dateFilter || date === dateFilter).map((date) => ({
        date,
        dateLabel: (0, rules_js_1.formatDate)(date),
        shifts: Object.fromEntries(rules_js_1.SHIFT_IDS.map((shift) => [shift, Object.assign(Object.assign({}, shiftInfo(shift)), { posted: hasPosted ? describePeople(loaded.postedAssignments, date, shift, loaded.staffById, people) : null, draft: hasDraft ? describePeople(loaded.draftAssignments, date, shift, loaded.staffById, people) : null })])),
        openSpots: spots.filter((spot) => spot.date === date).map(describeSpot),
        problems: problems.filter((problem) => problem.date === date).map(describeProblem),
    }));
    const [pendingRequests, pendingCallOuts] = await Promise.all([
        store.list('shiftRequests', { whereField: 'month', whereValue: month }),
        store.list('callOutRequests', { whereField: 'month', whereValue: month }),
    ]);
    return {
        month,
        timeZone: 'America/New_York',
        homeId: 'home1',
        hasDraft,
        hasPosted,
        draftDiffersFromPosted,
        scheduleSource: hasPosted ? 'posted' : hasDraft ? 'draft' : 'none',
        note: !hasDraft && !hasPosted
            ? 'No schedule for this month yet.'
            : !hasPosted
                ? 'This month is only a draft. Staff cannot see it until it is posted.'
                : draftDiffersFromPosted
                    ? 'The draft has changes that are not posted. Approving a shift request fails when the draft hours and the posted hours disagree.'
                    : null,
        callOutPhone: loaded.callOutPhone,
        pendingShiftRequests: pendingRequests.filter((doc) => doc.data.status === 'pending').length,
        pendingCallOuts: pendingCallOuts.filter((doc) => doc.data.status === 'pending').length,
        recordedCallOuts: loaded.callOuts
            .filter((callOut) => !dateFilter || callOut.date === dateFilter)
            .map((callOut) => describeRecorded(callOut, loaded.staffById)),
        days,
    };
}
function describeSpot(spot) {
    var _a;
    return Object.assign(Object.assign({}, shiftInfo(spot.shift)), { date: spot.date, dateLabel: (0, rules_js_1.formatDate)(spot.date), partial: spot.partial, from: spot.from, to: spot.to, hoursLabel: (0, rules_js_1.formatTimes)(spot), job: (_a = spot.job) !== null && _a !== void 0 ? _a : null });
}
function describeProblem(problem) {
    var _a, _b, _c, _d, _e;
    return {
        type: (_a = problem.type) !== null && _a !== void 0 ? _a : null,
        date: (_b = problem.date) !== null && _b !== void 0 ? _b : null,
        message: (_c = problem.message) !== null && _c !== void 0 ? _c : null,
        staffId: (_d = problem.staffId) !== null && _d !== void 0 ? _d : null,
        team: (_e = problem.team) !== null && _e !== void 0 ? _e : null,
    };
}
function describeRecorded(callOut, staffById) {
    var _a, _b, _c, _d, _e;
    const shift = typeof callOut.shift === 'string' ? callOut.shift : '';
    const times = callOut.times && typeof callOut.times === 'object' ? callOut.times : null;
    return Object.assign(Object.assign({ id: callOut.id, date: (_a = callOut.date) !== null && _a !== void 0 ? _a : null, dateLabel: typeof callOut.date === 'string' ? (0, rules_js_1.formatDate)(callOut.date) : null }, shiftInfo(shift)), { staffId: (_b = callOut.staffId) !== null && _b !== void 0 ? _b : null, staffName: typeof callOut.staffId === 'string' ? (_d = (_c = staffById.get(callOut.staffId)) === null || _c === void 0 ? void 0 : _c.name) !== null && _d !== void 0 ? _d : null : null, recordedAt: (_e = jsonSafe(callOut.recordedAt)) !== null && _e !== void 0 ? _e : null, hoursLabel: times && typeof times.from === 'number' ? (0, rules_js_1.formatTimes)(times) : null });
}
function warningsFor(loaded, person, date, shift, hours) {
    const reasons = (0, suggest_js_1.reasonsAgainst)(contextForRules(loaded, loaded.merged), person, date, shift, hours);
    return reasons.filter((reason) => reason !== 'not available');
}
async function listShiftRequests(store, input, clock) {
    const month = (0, ids_1.parseMonth)(input.month, (0, clock_1.monthInNewYork)(clock.now()));
    const status = parseStatus(input.status, ['pending', 'approved', 'declined']);
    const loaded = await loadContext(store, month);
    let docs = await store.list('shiftRequests', { whereField: 'month', whereValue: month });
    if (status)
        docs = docs.filter((doc) => doc.data.status === status);
    docs.sort((a, b) => a.id.localeCompare(b.id));
    const truncated = docs.length > LIST_CAP;
    return {
        month,
        truncated,
        requests: docs.slice(0, LIST_CAP).map((doc) => describeShiftRequest(doc, loaded)),
    };
}
function describeShiftRequest(doc, loaded) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const data = doc.data;
    const date = typeof data.date === 'string' ? data.date : '';
    const shift = typeof data.shift === 'string' ? data.shift : '';
    const staffId = typeof data.staffId === 'string' ? data.staffId : '';
    const person = loaded.staffById.get(staffId);
    const spot = loaded.posted
        ? (0, rules_js_1.openSpots)(String((_a = data.month) !== null && _a !== void 0 ? _a : date.slice(0, 7)), loaded.postedAssignments)
            .find((item) => item.date === date && item.shift === shift)
        : undefined;
    const hours = spot !== null && spot !== void 0 ? spot : (rules_js_1.SHIFTS[shift] ? (0, rules_js_1.usualTimes)(shift) : { from: 0, to: 0 });
    return Object.assign(Object.assign({ id: doc.id, month: (_b = data.month) !== null && _b !== void 0 ? _b : null, date, dateLabel: date ? (0, rules_js_1.formatDate)(date) : null }, shiftInfo(shift)), { staffId, staffName: (_c = person === null || person === void 0 ? void 0 : person.name) !== null && _c !== void 0 ? _c : null, job: (_d = person === null || person === void 0 ? void 0 : person.job) !== null && _d !== void 0 ? _d : null, status: (_e = data.status) !== null && _e !== void 0 ? _e : null, partial: (_f = spot === null || spot === void 0 ? void 0 : spot.partial) !== null && _f !== void 0 ? _f : false, hoursLabel: (0, rules_js_1.formatTimes)(hours), warnings: person && data.status === 'pending' ? warningsFor(loaded, person, date, shift, hours) : [], createdAt: (_g = jsonSafe(data.createdAt)) !== null && _g !== void 0 ? _g : null, decidedAt: (_h = jsonSafe(data.decidedAt)) !== null && _h !== void 0 ? _h : null });
}
async function listCallOuts(store, input, clock) {
    var _a, _b, _c, _d, _e, _f, _g;
    const allPending = (0, ids_1.optionalBoolean)(input.allPending, 'allPending') === true;
    const month = allPending ? null : (0, ids_1.parseMonth)(input.month, (0, clock_1.monthInNewYork)(clock.now()));
    const status = allPending ? 'pending' : parseStatus(input.status, ['pending', 'confirmed', 'kept']);
    let docs = month
        ? await store.list('callOutRequests', { whereField: 'month', whereValue: month })
        : await store.list('callOutRequests', { whereField: 'status', whereValue: 'pending' });
    if (status)
        docs = docs.filter((doc) => doc.data.status === status);
    docs.sort((a, b) => a.id.localeCompare(b.id));
    const postedByMonth = new Map();
    const staff = await loadStaff(store);
    const staffById = new Map(staff.map((person) => [person.id, person]));
    const requests = [];
    for (const doc of docs.slice(0, LIST_CAP)) {
        const data = doc.data;
        const docMonth = typeof data.month === 'string' ? data.month : '';
        if (!postedByMonth.has(docMonth) && docMonth)
            postedByMonth.set(docMonth, await store.get('published', (0, rules_js_1.scheduleId)(docMonth)));
        const posted = postedByMonth.get(docMonth);
        const assignments = ((_a = posted === null || posted === void 0 ? void 0 : posted.assignments) !== null && _a !== void 0 ? _a : {});
        const date = typeof data.date === 'string' ? data.date : '';
        const shift = typeof data.shift === 'string' ? data.shift : '';
        const staffId = typeof data.staffId === 'string' ? data.staffId : '';
        requests.push(Object.assign(Object.assign({ id: doc.id, month: (_b = data.month) !== null && _b !== void 0 ? _b : null, date, dateLabel: date ? (0, rules_js_1.formatDate)(date) : null }, shiftInfo(shift)), { staffId, staffName: (_d = (_c = staffById.get(staffId)) === null || _c === void 0 ? void 0 : _c.name) !== null && _d !== void 0 ? _d : null, status: (_e = data.status) !== null && _e !== void 0 ? _e : null, stillAssigned: Boolean(date && shift && staffId && (0, rules_js_1.assignedTo)(assignments, date, shift).includes(staffId)), createdAt: (_f = jsonSafe(data.createdAt)) !== null && _f !== void 0 ? _f : null, decidedAt: (_g = jsonSafe(data.decidedAt)) !== null && _g !== void 0 ? _g : null }));
    }
    let recorded = [];
    if (month) {
        const draft = await store.get('schedules', (0, rules_js_1.scheduleId)(month));
        recorded = callOutList(draft).map((callOut) => describeRecorded(callOut, staffById));
    }
    return {
        month,
        allPending,
        truncated: docs.length > LIST_CAP,
        requests,
        recordedCallOuts: recorded,
    };
}
async function getAvailability(store, input, clock) {
    const month = (0, ids_1.parseMonth)(input.month, (0, clock_1.monthInNewYork)(clock.now()));
    const loaded = await loadContext(store, month);
    const offById = new Map();
    for (const doc of loaded.monthly) {
        const staffId = typeof doc.data.staffId === 'string' ? doc.data.staffId : '';
        offById.set(staffId, Array.isArray(doc.data.offDates) ? doc.data.offDates : []);
    }
    return {
        month,
        people: loaded.staff.map((person) => {
            var _a, _b, _c, _d;
            return ({
                staffId: person.id,
                name: person.name,
                job: person.job,
                active: person.active,
                picksDates: loaded.pickers.has(person.id),
                weekly: loaded.pickers.has(person.id) ? {} : (_a = jsonSafe(loaded.weekly[person.id])) !== null && _a !== void 0 ? _a : {},
                dates: loaded.pickers.has(person.id)
                    ? (_c = jsonSafe((_b = loaded.monthlyOf.get(person.id)) === null || _b === void 0 ? void 0 : _b.dates)) !== null && _c !== void 0 ? _c : {}
                    : {},
                offDates: (_d = offById.get(person.id)) !== null && _d !== void 0 ? _d : [],
                confirmedForMonth: loaded.confirmedStaff.has(person.id),
            });
        }),
    };
}
async function suggestCoverage(store, input, clock) {
    var _a, _b;
    const date = (0, ids_1.parseDate)(input.date);
    const shift = (0, ids_1.parseShift)(input.shift);
    const month = date.slice(0, 7);
    if (input.month !== undefined && (0, ids_1.parseMonth)(input.month, month) !== month)
        throw new errors_1.ActionError('month does not match date.');
    const loaded = await loadContext(store, month);
    const basis = loaded.draft ? 'draft' : loaded.posted ? 'posted' : 'none';
    const assignments = loaded.draft ? loaded.merged : loaded.postedAssignments;
    const result = (0, suggest_js_1.candidatesFor)(contextForRules(loaded, assignments), date, shift);
    const mapFit = (fit, eligible) => ({
        staffId: fit.person.id,
        name: fit.person.name,
        job: fit.person.job,
        phone: fit.person.phone,
        shift,
        from: fit.times.from,
        to: fit.times.to,
        hoursAdded: fit.times.to - fit.times.from,
        hoursThisWeek: fit.hours,
        eligible,
        reasons: fit.reasons,
    });
    return Object.assign(Object.assign({ date, dateLabel: (0, rules_js_1.formatDate)(date) }, shiftInfo(shift)), { basis, note: basis === 'none'
            ? 'There is no schedule for this month yet.'
            : result.gap
                ? null
                : 'That shift has no open spot on the schedule used here.', gap: result.gap ? describeSpot(Object.assign(Object.assign({}, result.gap), { date, shift })) : null, best: ((_a = result.best) !== null && _a !== void 0 ? _a : []).map((fit) => mapFit(fit, true)), others: ((_b = result.others) !== null && _b !== void 0 ? _b : []).map((fit) => mapFit(fit, false)) });
}
async function listAudit(store, input) {
    const limit = input.limit === undefined ? 20 : input.limit;
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 50) {
        throw new errors_1.ActionError('limit must be an integer from 1 to 50.');
    }
    const docs = await store.list('auditLog', { orderBy: 'at', direction: 'desc', limit });
    return {
        entries: docs.map((doc) => {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
            return ({
                id: doc.id,
                actor: (_a = doc.data.actor) !== null && _a !== void 0 ? _a : null,
                action: (_b = doc.data.action) !== null && _b !== void 0 ? _b : null,
                at: (_c = jsonSafe(doc.data.at)) !== null && _c !== void 0 ? _c : null,
                staffId: (_d = doc.data.staffId) !== null && _d !== void 0 ? _d : null,
                date: (_e = doc.data.date) !== null && _e !== void 0 ? _e : null,
                shift: (_f = doc.data.shift) !== null && _f !== void 0 ? _f : null,
                requestId: (_g = doc.data.requestId) !== null && _g !== void 0 ? _g : null,
                summary: (_h = doc.data.summary) !== null && _h !== void 0 ? _h : null,
                reason: (_j = doc.data.reason) !== null && _j !== void 0 ? _j : null,
                recipients: (_k = jsonSafe(doc.data.recipients)) !== null && _k !== void 0 ? _k : null,
                text: (_l = doc.data.text) !== null && _l !== void 0 ? _l : null,
            });
        }),
    };
}
function parseStatus(value, allowed) {
    if (value === undefined)
        return null;
    if (typeof value !== 'string' || !allowed.includes(value)) {
        throw new errors_1.ActionError(`status must be one of: ${allowed.join(', ')}.`);
    }
    return value;
}
//# sourceMappingURL=queries.js.map