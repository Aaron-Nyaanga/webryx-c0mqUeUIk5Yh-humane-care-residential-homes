"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.monthInNewYork = monthInNewYork;
exports.dateInNewYork = dateInNewYork;
exports.systemClock = systemClock;
/** The home is in Virginia. "This month" follows that clock, not the function's UTC date. */
function monthInNewYork(now) {
    return dateInNewYork(now).slice(0, 7);
}
/** "2026-12-17" on that same clock. */
function dateInNewYork(now) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
}
function systemClock() {
    return { now: () => new Date() };
}
//# sourceMappingURL=clock.js.map