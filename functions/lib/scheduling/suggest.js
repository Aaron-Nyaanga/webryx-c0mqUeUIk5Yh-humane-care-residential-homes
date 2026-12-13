"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reasonsAgainst = reasonsAgainst;
exports.candidatesFor = candidatesFor;
const rules_1 = require("./rules");
/** Why someone is a poor fit for a shift, or for only the hours in `times`. Managers can still choose them. */
function reasonsAgainst({ assignments, staff, weekly, offDates, callOuts = [] }, person, date, shift, times = (0, rules_1.usualTimes)(shift)) {
    const reasons = [];
    if (callOuts.some((c) => c.staffId === person.id && c.date === date))
        reasons.push('called out that day');
    if (rules_1.SHIFT_IDS.some((s) => s !== shift && (0, rules_1.assignedTo)(assignments, date, s).includes(person.id))) {
        reasons.push('already working that day');
    }
    else if ((0, rules_1.breaksRest)(assignments, person.id, date, shift, times)) {
        reasons.push('not enough rest');
    }
    if (!(0, rules_1.isAvailable)(person, date, shift, weekly, offDates, times))
        reasons.push('not available');
    const hours = (0, rules_1.weekHours)(assignments, person.id, date) + times.to - times.from;
    if (hours > rules_1.OVERTIME_AFTER)
        reasons.push(`overtime: ${hours} hours`);
    else if (hours > (0, rules_1.maxHoursOf)(person))
        reasons.push(`over their limit: ${hours} hours`);
    const dsps = (0, rules_1.workingAround)(assignments, date).filter((w) => { var _a; return w.from < times.to && w.to > times.from && ((_a = staff.find((p) => p.id === w.id)) === null || _a === void 0 ? void 0 : _a.job) === 'dsp'; });
    // The most DSPs there at once is always reached when one of them starts
    const together = [times.from, ...dsps.map((w) => w.from)]
        .map((t) => (t < times.from ? 0 : dsps.filter((w) => w.from <= t && w.to > t).length));
    if (person.job === 'dsp' && Math.max(...together) >= rules_1.TEAM_SIZE - 1)
        reasons.push('would make 3 DSPs, no nurse');
    return reasons;
}
/**
 * Everyone who could be added to a shift: good fits ranked best first, then the rest with reasons.
 * `gap` is what they would fill, when only part of the shift is open. Each person's `times` are the
 * hours to add them for: the gap, or only the hours they picked when those cover part of it.
 */
function candidatesFor(context, date, shift) {
    const { assignments, staff, weekly, offDates } = context;
    const current = (0, rules_1.assignedTo)(assignments, date, shift);
    const jobOf = (id) => { var _a; return (_a = staff.find((p) => p.id === id)) === null || _a === void 0 ? void 0 : _a.job; };
    const gap = (0, rules_1.openGaps)(assignments, date, jobOf).find((g) => g.shift === shift);
    const needsNurse = (gap === null || gap === void 0 ? void 0 : gap.job) === 'nurse';
    const list = staff
        .filter((p) => p.active !== false && !current.includes(p.id))
        .map((person) => {
        const open = gap !== null && gap !== void 0 ? gap : (0, rules_1.usualTimes)(shift);
        const own = (0, rules_1.isAvailable)(person, date, shift, weekly, offDates, open) ? undefined : (0, rules_1.pickedTimes)(person, date, shift, weekly, offDates);
        const times = own && own.from < open.to && own.to > open.from ? own : open;
        return {
            person,
            times,
            hours: (0, rules_1.weekHours)(assignments, person.id, date),
            reasons: reasonsAgainst(context, person, date, shift, times),
        };
    });
    const score = ({ person, hours }) => [
        needsNurse && person.job !== 'nurse' ? 1 : 0,
        person.employment === 'full' && hours < rules_1.FULL_TIME_HOURS ? 0 : 1,
        hours / (0, rules_1.maxHoursOf)(person),
    ];
    const byScore = (a, b) => {
        const x = score(a);
        const y = score(b);
        return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.person.name.localeCompare(b.person.name);
    };
    return {
        gap,
        best: list.filter((c) => !c.reasons.length).sort(byScore),
        others: list
            .filter((c) => c.reasons.length)
            .sort((a, b) => a.reasons.length - b.reasons.length || a.person.name.localeCompare(b.person.name)),
    };
}
//# sourceMappingURL=suggest.js.map