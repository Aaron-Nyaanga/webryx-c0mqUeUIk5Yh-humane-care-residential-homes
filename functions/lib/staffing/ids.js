"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isRealDate = isRealDate;
exports.parseMonth = parseMonth;
exports.parseDate = parseDate;
exports.parseShift = parseShift;
exports.parseStaffId = parseStaffId;
exports.optionalBoolean = optionalBoolean;
exports.resolveShiftTarget = resolveShiftTarget;
const errors_1 = require("./errors");
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const SHIFT = /^(s1|s2|s3)$/;
const STAFF = /^[A-Za-z0-9]+$/;
const REQUEST = /^(\d{4}-\d{2}-\d{2})_(s[123])_([A-Za-z0-9]+)$/;
function isRealDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
        return false;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
function parseMonth(value, fallback) {
    if (value === undefined)
        return fallback;
    if (typeof value !== 'string' || !MONTH.test(value))
        throw new errors_1.ActionError('month must be YYYY-MM.');
    return value;
}
function parseDate(value, field = 'date') {
    if (typeof value !== 'string' || !isRealDate(value))
        throw new errors_1.ActionError(`${field} must be a real date, YYYY-MM-DD.`);
    return value;
}
function parseShift(value) {
    if (typeof value !== 'string' || !SHIFT.test(value)) {
        throw new errors_1.ActionError('shift must be s1 (9am–9pm), s2 (5pm–9pm), or s3 (9pm–9am).');
    }
    return value;
}
function parseStaffId(value) {
    if (typeof value !== 'string' || !STAFF.test(value))
        throw new errors_1.ActionError('staffId must be the staff record id.');
    return value;
}
function optionalBoolean(value, field) {
    if (value === undefined)
        return undefined;
    if (typeof value !== 'boolean')
        throw new errors_1.ActionError(`${field} must be true or false.`);
    return value;
}
/** requestId, or the same id built from date + shift + staffId. Both may be sent if they agree. */
function resolveShiftTarget(input) {
    const hasParts = input.date !== undefined || input.shift !== undefined || input.staffId !== undefined;
    let fromId = null;
    if (input.requestId !== undefined) {
        if (typeof input.requestId !== 'string')
            throw new errors_1.ActionError('requestId must be a string.');
        const match = REQUEST.exec(input.requestId);
        if (!match || !isRealDate(match[1]))
            throw new errors_1.ActionError('requestId must look like 2026-04-03_s1_staffId.');
        fromId = { id: input.requestId, date: match[1], shift: match[2], staffId: match[3] };
    }
    if (!fromId && !hasParts)
        throw new errors_1.ActionError('Pass requestId, or date, shift, and staffId.');
    if (fromId && !hasParts)
        return fromId;
    const parts = {
        date: parseDate(input.date),
        shift: parseShift(input.shift),
        staffId: parseStaffId(input.staffId),
        id: '',
    };
    parts.id = `${parts.date}_${parts.shift}_${parts.staffId}`;
    if (fromId && fromId.id !== parts.id)
        throw new errors_1.ActionError('requestId does not match date, shift, and staffId.');
    return fromId !== null && fromId !== void 0 ? fromId : parts;
}
//# sourceMappingURL=ids.js.map