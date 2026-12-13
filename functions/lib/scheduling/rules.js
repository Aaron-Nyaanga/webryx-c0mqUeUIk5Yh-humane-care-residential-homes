"use strict";
// Scheduling rules shared by the draft generator, the manager screens and the staff portal.
// Dates are 'YYYY-MM-DD' strings and months 'YYYY-MM', so time zones can't shift a day.
Object.defineProperty(exports, "__esModule", { value: true });
exports.openSpots = exports.shiftsThrough = exports.picksDates = exports.isGuaranteed = exports.maxHoursOf = exports.workingAround = exports.startDate = exports.formatTimes = exports.formatHour = exports.hoursFor = exports.timesFor = exports.customTimes = exports.usualTimes = exports.assignedTo = exports.scheduleId = exports.formatDate = exports.formatMonth = exports.currentMonth = exports.datesIn = exports.addMonths = exports.weekStart = exports.weekday = exports.addDays = exports.teamOf = exports.TEAMS = exports.MIN_REST_HOURS = exports.OVERTIME_AFTER = exports.FULL_TIME_HOURS = exports.TEAM_SIZE = exports.JOBS = exports.DAYS = exports.CHOICE_IDS = exports.CHOICES = exports.SHIFT_IDS = exports.SHIFTS = exports.HOME_ID = void 0;
exports.pickTimes = pickTimes;
exports.shiftsOf = shiftsOf;
exports.weekHours = weekHours;
exports.breaksRest = breaksRest;
exports.openGaps = openGaps;
exports.shiftsFor = shiftsFor;
exports.hasPicked = hasPicked;
exports.isAvailable = isAvailable;
exports.pickedTimes = pickedTimes;
exports.findProblems = findProblems;
exports.HOME_ID = 'home1'; // One home for now; every schedule record already carries its home.
exports.SHIFTS = {
    s1: { id: 's1', name: 'Shift 1', time: '9am–9pm', start: 9, hours: 12 },
    s2: { id: 's2', name: 'Shift 2', time: '5pm–9pm', start: 17, hours: 4 },
    s3: { id: 's3', name: 'Shift 3', time: '9pm–9am', start: 21, hours: 12 },
};
exports.SHIFT_IDS = Object.keys(exports.SHIFTS);
/**
 * The shifts people can say they're able to work. The schedule itself only has s1 to s3, so s4 to s6
 * are placed on one of those with their own hours. `from` and `to` count from midnight of the
 * schedule's date. s6 is picked on the morning it happens but belongs to the night that began the
 * day before, so its picked date is `offset` days after its schedule date.
 */
exports.CHOICES = {
    s1: { id: 's1', name: 'Day', time: '9am–9pm', shift: 's1', from: 9, to: 21, offset: 0 },
    s2: { id: 's2', name: 'Short Evening', time: '5pm–9pm', shift: 's2', from: 17, to: 21, offset: 0 },
    s3: { id: 's3', name: 'Overnight', time: '9pm–9am', shift: 's3', from: 21, to: 33, offset: 0 },
    s4: { id: 's4', name: 'Short Day', time: '9am–5pm', shift: 's1', from: 9, to: 17, offset: 0 },
    s5: { id: 's5', name: 'Evening', time: '5pm–12am', shift: 's2', from: 17, to: 24, offset: 0 },
    s6: { id: 's6', name: 'Early Morning', time: '12am–9am', shift: 's3', from: 24, to: 33, offset: 1 },
};
exports.CHOICE_IDS = Object.keys(exports.CHOICES);
exports.DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
exports.JOBS = { nurse: 'Nurse', dsp: 'DSP' };
exports.TEAM_SIZE = 3; // Shifts 1 + 2 together, and Shift 3
exports.FULL_TIME_HOURS = 40;
exports.OVERTIME_AFTER = 40;
exports.MIN_REST_HOURS = 10;
// Shifts 1 and 2 share one team of three; Shift 3 has its own.
exports.TEAMS = {
    day: { id: 'day', name: 'Day', shifts: ['s1', 's2'], from: 9, to: 21 },
    night: { id: 'night', name: 'Overnight', shifts: ['s3'], from: 21, to: 33 },
};
const teamOf = (shift) => (shift === 's3' ? exports.TEAMS.night : exports.TEAMS.day);
exports.teamOf = teamOf;
const toUtc = (date) => new Date(`${date}T00:00:00Z`);
const addDays = (date, n) => {
    const d = toUtc(date);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
};
exports.addDays = addDays;
const weekday = (date) => toUtc(date).getUTCDay();
exports.weekday = weekday;
const weekStart = (date) => (0, exports.addDays)(date, -(0, exports.weekday)(date));
exports.weekStart = weekStart;
const addMonths = (month, n) => {
    const [y, m] = month.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
exports.addMonths = addMonths;
const datesIn = (month) => {
    const dates = [];
    for (let d = `${month}-01`; d.startsWith(month); d = (0, exports.addDays)(d, 1))
        dates.push(d);
    return dates;
};
exports.datesIn = datesIn;
const currentMonth = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
exports.currentMonth = currentMonth;
const formatMonth = (month) => toUtc(`${month}-01`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
exports.formatMonth = formatMonth;
const formatDate = (date) => toUtc(date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
exports.formatDate = formatDate;
const scheduleId = (month) => `${exports.HOME_ID}_${month}`;
exports.scheduleId = scheduleId;
/**
 * assignments: { [date]: { s1: [staffId], s2: [...], s3: [...], times: { s3: { [staffId]: { from, to } } } } }
 * `times` holds only people working different hours than the shift. Hours count from midnight at the
 * start of `date`, so 12am to 9am on that date's night shift is { from: 24, to: 33 }.
 */
const assignedTo = (assignments, date, shift) => { var _a, _b; return (_b = (_a = assignments[date]) === null || _a === void 0 ? void 0 : _a[shift]) !== null && _b !== void 0 ? _b : []; };
exports.assignedTo = assignedTo;
const usualTimes = (shift) => ({ from: exports.SHIFTS[shift].start, to: exports.SHIFTS[shift].start + exports.SHIFTS[shift].hours });
exports.usualTimes = usualTimes;
const customTimes = (assignments, date, shift, staffId) => { var _a, _b, _c; return (_c = (_b = (_a = assignments[date]) === null || _a === void 0 ? void 0 : _a.times) === null || _b === void 0 ? void 0 : _b[shift]) === null || _c === void 0 ? void 0 : _c[staffId]; };
exports.customTimes = customTimes;
const timesFor = (assignments, date, shift, staffId) => { var _a; return (_a = (0, exports.customTimes)(assignments, date, shift, staffId)) !== null && _a !== void 0 ? _a : (0, exports.usualTimes)(shift); };
exports.timesFor = timesFor;
const hoursFor = (assignments, date, shift, staffId) => {
    const { from, to } = (0, exports.timesFor)(assignments, date, shift, staffId);
    return to - from;
};
exports.hoursFor = hoursFor;
const formatHour = (hour) => {
    const h = Math.floor(hour) % 24;
    return `${h % 12 || 12}${hour % 1 ? `:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
};
exports.formatHour = formatHour;
const formatTimes = ({ from, to }) => `${(0, exports.formatHour)(from)}–${(0, exports.formatHour)(to)}`;
exports.formatTimes = formatTimes;
/** The day someone actually arrives: the next one when a night shift starts after midnight. */
const startDate = (date, { from }) => (from >= 24 ? (0, exports.addDays)(date, 1) : date);
exports.startDate = startDate;
/** Turns clock hours picked for a shift into { from, to }, or an { error } to show. */
function pickTimes(shift, start, end) {
    if (start === end)
        return { error: 'Choose different start and end times.' };
    const from = shift === 's3' && start < 12 ? start + 24 : start;
    let to = end;
    while (to <= from)
        to += 24;
    const usual = (0, exports.usualTimes)(shift);
    if (from >= usual.to || to <= usual.from) {
        return { error: `Those hours are outside ${exports.SHIFTS[shift].name}. Add them to the shift closest to those hours.` };
    }
    return { from, to };
}
function shiftsOf(assignments, staffId) {
    const list = [];
    for (const date of Object.keys(assignments).sort()) {
        for (const shift of exports.SHIFT_IDS) {
            if ((0, exports.assignedTo)(assignments, date, shift).includes(staffId))
                list.push({ date, shift });
        }
    }
    return list;
}
function weekHours(assignments, staffId, date) {
    const start = (0, exports.weekStart)(date);
    let hours = 0;
    for (let i = 0; i < 7; i++) {
        for (const shift of exports.SHIFT_IDS) {
            if ((0, exports.assignedTo)(assignments, (0, exports.addDays)(start, i), shift).includes(staffId))
                hours += (0, exports.hoursFor)(assignments, (0, exports.addDays)(start, i), shift, staffId);
        }
    }
    return hours;
}
/** Hours between two shifts; negative when they overlap. */
function restBetween(a, b) {
    const startOf = ({ date, from }) => toUtc(date).getTime() / 3600000 + from;
    const [first, second] = startOf(a) <= startOf(b) ? [a, b] : [b, a];
    return startOf(second) - (startOf(first) + first.to - first.from);
}
/** True when taking this shift would leave less than `minimum` hours of rest before or after another one; 0 checks only for overlaps. */
function breaksRest(assignments, staffId, date, shift, times = (0, exports.timesFor)(assignments, date, shift, staffId), minimum = exports.MIN_REST_HOURS) {
    for (const near of [(0, exports.addDays)(date, -1), date, (0, exports.addDays)(date, 1)]) {
        for (const other of exports.SHIFT_IDS) {
            if (near === date && other === shift)
                continue;
            if (!(0, exports.assignedTo)(assignments, near, other).includes(staffId))
                continue;
            if (restBetween(Object.assign({ date }, times), Object.assign({ date: near }, (0, exports.timesFor)(assignments, near, other, staffId))) < minimum)
                return true;
        }
    }
    return false;
}
/** Everyone whose hours touch a day, with times counted from its midnight. */
const workingAround = (assignments, date) => [-1, 0, 1].flatMap((offset) => {
    const day = (0, exports.addDays)(date, offset);
    return exports.SHIFT_IDS.flatMap((shift) => (0, exports.assignedTo)(assignments, day, shift).map((id) => {
        const { from, to } = (0, exports.timesFor)(assignments, day, shift, id);
        return { id, from: from + offset * 24, to: to + offset * 24, custom: Boolean((0, exports.customTimes)(assignments, day, shift, id)) };
    }));
});
exports.workingAround = workingAround;
/** A team's hours cut wherever someone starts or leaves, with who is there and how many are needed. */
function coverage(assignments, date, team, jobOf) {
    const people = (0, exports.workingAround)(assignments, date).filter((p) => p.from < team.to && p.to > team.from);
    const cuts = [team.from, team.to, ...(team.id === 'day' ? [exports.SHIFTS.s2.start] : []), ...people.flatMap((p) => [p.from, p.to])];
    const edges = [...new Set(cuts)].filter((t) => t >= team.from && t <= team.to).sort((a, b) => a - b);
    const parts = edges.slice(1).map((to, i) => {
        const from = edges[i];
        const ids = [...new Set(people.filter((p) => p.from <= from && p.to >= to).map((p) => p.id))];
        // Two people are enough from 9am to 5pm
        const need = team.id === 'day' && from < exports.SHIFTS.s2.start ? exports.TEAM_SIZE - 1 : exports.TEAM_SIZE;
        return { from, to, count: ids.length, short: need - ids.length, noNurse: !ids.some((id) => jobOf(id) === 'nurse') };
    });
    return { parts, custom: people.some((p) => p.custom) };
}
/**
 * The gaps to fill on one day: [{ shift, from, to, job, partial }]. Each is one person's worth of
 * hours; `partial` means it isn't the whole shift. A gap asks for a nurse while none is there.
 */
function openGaps(assignments, date, jobOf = () => undefined) {
    return Object.values(exports.TEAMS).flatMap((team) => {
        var _a;
        const parts = coverage(assignments, date, team, jobOf).parts.map((p) => (Object.assign({}, p)));
        const gaps = [];
        for (;;) {
            const first = parts.findIndex((p) => p.short > 0);
            if (first < 0)
                return gaps;
            let last = first;
            while (((_a = parts[last + 1]) === null || _a === void 0 ? void 0 : _a.short) > 0)
                last++;
            const run = parts.slice(first, last + 1);
            const job = run.some((p) => p.noNurse) ? 'nurse' : 'dsp';
            for (const part of run) {
                part.short--;
                if (job === 'nurse')
                    part.noNurse = false;
            }
            const { from } = run[0];
            const { to } = run.at(-1);
            const shift = team.id === 'night' ? 's3' : from >= exports.SHIFTS.s2.start ? 's2' : 's1';
            const usual = (0, exports.usualTimes)(shift);
            gaps.push({ shift, from, to, job, partial: from !== usual.from || to !== usual.to });
        }
    });
}
/** Joins neighbouring hours: "9pm–12am", or nothing when it is the team's whole shift. */
function describeHours(list, team) {
    var _a;
    const spans = [];
    for (const { from, to } of list) {
        if (((_a = spans.at(-1)) === null || _a === void 0 ? void 0 : _a.to) === from)
            spans.at(-1).to = to;
        else
            spans.push({ from, to });
    }
    if (spans.length === 1 && spans[0].from === team.from && spans[0].to === team.to)
        return '';
    return ` ${spans.map(exports.formatTimes).join(' and ')}`;
}
/** A blank limit means no personal limit, so 40 hours; drafts go past that only when nobody else can work. */
const maxHoursOf = (person) => Number(person.maxHours) || exports.FULL_TIME_HOURS;
exports.maxHoursOf = maxHoursOf;
const pickedOn = (picks, date) => { var _a, _b; return (_b = (_a = picks === null || picks === void 0 ? void 0 : picks[date]) !== null && _a !== void 0 ? _a : picks === null || picks === void 0 ? void 0 : picks[(0, exports.weekday)(date)]) !== null && _b !== void 0 ? _b : []; };
/** True when one of CHOICES is guaranteed to someone on a schedule date. */
const isGuaranteed = (person, date, choice) => pickedOn(person.guaranteed, (0, exports.addDays)(date, exports.CHOICES[choice].offset)).includes(choice);
exports.isGuaranteed = isGuaranteed;
/** True when someone picks their dates for that month. A month confirmed on a usual week keeps it. */
const picksDates = (usual, monthly) => Boolean(monthly ? monthly.dates : usual === null || usual === void 0 ? void 0 : usual.varies);
exports.picksDates = picksDates;
/**
 * The shifts someone can work in a month: by weekday ({ '0': ['s1'] }) for a usual week, or by date
 * ({ '2027-02-05': ['s1'] }) when their weeks vary. What they picked replaces their guaranteed
 * shifts, which then only decide who is placed first. Until they pick, guaranteed shifts count.
 */
function shiftsFor(person, usual, monthly) {
    var _a, _b, _c;
    const guaranteed = (_a = person.guaranteed) !== null && _a !== void 0 ? _a : {};
    if ((0, exports.picksDates)(usual, monthly))
        return (_b = monthly === null || monthly === void 0 ? void 0 : monthly.dates) !== null && _b !== void 0 ? _b : guaranteed;
    const weekly = (_c = usual === null || usual === void 0 ? void 0 : usual.weekly) !== null && _c !== void 0 ? _c : {};
    if ((usual === null || usual === void 0 ? void 0 : usual.varies) === false)
        return weekly;
    // Weeks saved before `varies` existed left guaranteed shifts out, so add them
    return Object.fromEntries(exports.DAYS.map((_, day) => { var _a, _b; return [day, [...new Set([...((_a = weekly[day]) !== null && _a !== void 0 ? _a : []), ...((_b = guaranteed[day]) !== null && _b !== void 0 ? _b : [])])].sort()]; }));
}
/** `shiftsFor`, plus the next month's first day, whose 12am shift is on this month's last night. */
const shiftsThrough = (person, usual, monthly, month, nextMonthly) => {
    const first = `${(0, exports.addMonths)(month, 1)}-01`;
    return Object.assign(Object.assign({}, shiftsFor(person, usual, monthly)), { [first]: pickedOn(shiftsFor(person, usual, nextMonthly), first) });
};
exports.shiftsThrough = shiftsThrough;
/** True when someone said they can work one of CHOICES on a schedule date. A date marked off always wins. */
function hasPicked(person, date, choice, weekly, offDates) {
    var _a;
    const day = (0, exports.addDays)(date, exports.CHOICES[choice].offset);
    return !((_a = offDates[person.id]) !== null && _a !== void 0 ? _a : []).includes(day) && pickedOn(weekly[person.id], day).includes(choice);
}
/**
 * True when someone can work these hours of a shift: they picked that shift, or one of the choices
 * with its own hours that covers them. `weekly` holds each person's `shiftsFor`.
 */
function isAvailable(person, date, shift, weekly, offDates, times = (0, exports.usualTimes)(shift)) {
    var _a;
    if (((_a = offDates[person.id]) !== null && _a !== void 0 ? _a : []).includes((0, exports.startDate)(date, times)))
        return false;
    return exports.CHOICE_IDS.some((id) => (id === shift || (!exports.SHIFTS[id] && exports.CHOICES[id].from <= times.from && exports.CHOICES[id].to >= times.to))
        && hasPicked(person, date, id, weekly, offDates));
}
/** The hours someone picked for a shift when they aren't free for all of it, if any. */
function pickedTimes(person, date, shift, weekly, offDates) {
    if (hasPicked(person, date, shift, weekly, offDates))
        return undefined;
    const id = exports.CHOICE_IDS.find((c) => !exports.SHIFTS[c] && exports.CHOICES[c].shift === shift && hasPicked(person, date, c, weekly, offDates));
    return id && { from: exports.CHOICES[id].from, to: exports.CHOICES[id].to };
}
/**
 * Everything a manager should look at before approving.
 * `assignments` may include neighbouring months so weeks and rest are counted across them.
 */
function findProblems({ month, assignments, staff, weekly, offDates }) {
    var _a;
    const problems = [];
    const byId = Object.fromEntries(staff.map((p) => [p.id, p]));
    const add = (type, date, message, extra = {}) => problems.push(Object.assign({ type, date, message }, extra));
    for (const date of (0, exports.datesIn)(month)) {
        for (const team of Object.values(exports.TEAMS)) {
            const ids = team.shifts.flatMap((s) => (0, exports.assignedTo)(assignments, date, s));
            const nurses = ids.filter((id) => { var _a; return ((_a = byId[id]) === null || _a === void 0 ? void 0 : _a.job) === 'nurse'; }).length;
            // A Shift 2 nurse isn't there from 9am to 5pm, so the nurse must be on the long shift.
            const longShift = (0, exports.assignedTo)(assignments, date, team.shifts[0]);
            const open = exports.TEAM_SIZE - ids.length;
            const extra = { team: team.id };
            const { parts, custom } = coverage(assignments, date, team, (id) => { var _a; return (_a = byId[id]) === null || _a === void 0 ? void 0 : _a.job; });
            // Several people on Shift 2 can be right when Shift 1 is short
            const extraEvening = team.id === 'day' && longShift.length < exports.TEAM_SIZE - 1 && ids.length - longShift.length > 1;
            if (custom || extraEvening) {
                // Counting people isn't enough once someone works different hours, so look at each hour
                const noNurse = parts.filter((p) => p.noNurse);
                const others = openGaps(assignments, date, (id) => { var _a; return (_a = byId[id]) === null || _a === void 0 ? void 0 : _a.job; })
                    .filter((gap) => (0, exports.teamOf)(gap.shift) === team && gap.job !== 'nurse');
                const needs = [
                    ...(noNurse.length ? [`a nurse${describeHours(noNurse, team)}`] : []),
                    ...others.map((gap) => `1 more person${describeHours([gap], team)}`),
                ];
                if (needs.length)
                    add(noNurse.length ? 'nurse' : 'open', date, `${team.name}: needs ${needs.join(' and ')}`, extra);
                if (parts.every((p) => p.count > exports.TEAM_SIZE))
                    add('extra', date, `${team.name}: more people than needed`, extra);
                if (ids.length >= exports.TEAM_SIZE && nurses === ids.length)
                    add('allNurses', date, `${team.name}: all nurses (last resort)`, extra);
                continue;
            }
            // One message per team, so a single gap isn't reported three ways
            if (!longShift.some((id) => { var _a; return ((_a = byId[id]) === null || _a === void 0 ? void 0 : _a.job) === 'nurse'; })) {
                let message = 'no nurse';
                if (open > 0)
                    message = open > 1 ? `needs a nurse and ${open - 1} more` : 'needs a nurse';
                else if (nurses)
                    message = 'no nurse from 9am to 5pm';
                add('nurse', date, `${team.name}: ${message}`, extra);
            }
            else if (open > 0) {
                add('open', date, `${team.name}: ${open} open ${open === 1 ? 'spot' : 'spots'}`, extra);
            }
            else if (team.id === 'day' && longShift.length < 2) {
                add('cover', date, 'Day: only 1 person from 9am to 5pm', extra);
            }
            if (open < 0)
                add('extra', date, `${team.name}: ${-open} more than needed`, extra);
            if (ids.length >= exports.TEAM_SIZE && nurses === ids.length)
                add('allNurses', date, `${team.name}: all nurses (last resort)`, extra);
        }
        for (const shift of exports.SHIFT_IDS) {
            for (const id of (0, exports.assignedTo)(assignments, date, shift)) {
                const person = byId[id];
                const label = exports.SHIFTS[shift].name;
                if (!person || person.active === false) {
                    add('inactive', date, `${label}: ${(_a = person === null || person === void 0 ? void 0 : person.name) !== null && _a !== void 0 ? _a : 'Someone'} is no longer active`, { staffId: id, team: (0, exports.teamOf)(shift).id });
                    continue;
                }
                if (!isAvailable(person, date, shift, weekly, offDates, (0, exports.timesFor)(assignments, date, shift, id))) {
                    add('unavailable', date, `${person.name} isn't available for ${label}`, { staffId: id, team: (0, exports.teamOf)(shift).id });
                }
                if (breaksRest(assignments, id, date, shift)) {
                    add('rest', date, `${person.name}: less than ${exports.MIN_REST_HOURS} hours of rest around ${label}`, { staffId: id, team: (0, exports.teamOf)(shift).id });
                }
            }
        }
    }
    const weeks = [...new Set((0, exports.datesIn)(month).map(exports.weekStart))];
    for (const week of weeks) {
        for (const person of staff) {
            const hours = weekHours(assignments, person.id, week);
            if (hours > exports.OVERTIME_AFTER) {
                add('overtime', week, `${person.name}: ${hours} hours, ${hours - exports.OVERTIME_AFTER} overtime (week of ${(0, exports.formatDate)(week)})`, { staffId: person.id });
            }
            else if (hours > (0, exports.maxHoursOf)(person)) {
                add('limit', week, `${person.name}: ${hours} hours, over their ${(0, exports.maxHoursOf)(person)}-hour limit (week of ${(0, exports.formatDate)(week)})`, { staffId: person.id });
            }
        }
    }
    return problems;
}
/** Spots staff can ask for in a month, one per shift: [{ date, shift, from, to, partial }]. */
const openSpots = (month, assignments) => (0, exports.datesIn)(month).flatMap((date) => {
    const gaps = openGaps(assignments, date);
    return exports.SHIFT_IDS.flatMap((shift) => {
        const gap = gaps.find((g) => g.shift === shift);
        return gap ? [{ date, shift, from: gap.from, to: gap.to, partial: gap.partial }] : [];
    });
});
exports.openSpots = openSpots;
//# sourceMappingURL=rules.js.map