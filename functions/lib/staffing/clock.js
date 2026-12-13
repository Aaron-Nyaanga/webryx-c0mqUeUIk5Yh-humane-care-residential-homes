"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.monthInNewYork = monthInNewYork;
exports.systemClock = systemClock;
/** The home is in Virginia. "This month" follows that clock, not the function's UTC date. */
function monthInNewYork(now) {
    const formatted = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
    }).format(now);
    return formatted.slice(0, 7);
}
function systemClock() {
    return { now: () => new Date() };
}
//# sourceMappingURL=clock.js.map