"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createStaffingService = createStaffingService;
exports.unconfiguredStaffingService = unconfiguredStaffingService;
const actions_1 = require("./actions");
const clock_1 = require("./clock");
const errors_1 = require("./errors");
const fill_1 = require("./fill");
const notify_1 = require("./notify");
const queries_1 = require("./queries");
function wrap(fn) {
    return async (args) => {
        try {
            return { ok: true, data: await fn(args !== null && args !== void 0 ? args : {}) };
        }
        catch (err) {
            if (err instanceof errors_1.ActionError)
                return { ok: false, message: err.message };
            throw err;
        }
    };
}
function createStaffingService(store, clock = (0, clock_1.systemClock)(), mail = (0, notify_1.createMailProvider)()) {
    return {
        listStaff: wrap((args) => (0, queries_1.listStaff)(store, args)),
        getSchedule: wrap((args) => (0, queries_1.getSchedule)(store, args, clock)),
        listShiftRequests: wrap((args) => (0, queries_1.listShiftRequests)(store, args, clock)),
        listCallOuts: wrap((args) => (0, queries_1.listCallOuts)(store, args, clock)),
        getAvailability: wrap((args) => (0, queries_1.getAvailability)(store, args, clock)),
        suggestCoverage: wrap((args) => (0, queries_1.suggestCoverage)(store, args, clock)),
        listAudit: wrap((args) => (0, queries_1.listAudit)(store, args)),
        approveShiftRequest: wrap((args) => (0, actions_1.approveShiftRequest)(store, args)),
        declineShiftRequest: wrap((args) => (0, actions_1.declineShiftRequest)(store, args)),
        recordCallOut: wrap((args) => (0, actions_1.recordCallOut)(store, args, clock)),
        keepOnShift: wrap((args) => (0, actions_1.keepOnShift)(store, args)),
        undoCallOut: wrap((args) => (0, actions_1.undoCallOut)(store, args)),
        assignToShift: wrap((args) => (0, fill_1.assignToShift)(store, args)),
        removeFromShift: wrap((args) => (0, fill_1.removeFromShift)(store, args)),
        swapShifts: wrap((args) => (0, fill_1.swapShifts)(store, args)),
        notifyOpenShift: wrap((args) => (0, notify_1.notifyOpenShift)(store, args, clock, mail)),
        notifyStaff: wrap((args) => (0, notify_1.notifyStaff)(store, args, mail)),
    };
}
function unconfiguredStaffingService(message) {
    const fail = async () => ({ ok: false, message });
    return {
        listStaff: fail,
        getSchedule: fail,
        listShiftRequests: fail,
        listCallOuts: fail,
        getAvailability: fail,
        suggestCoverage: fail,
        listAudit: fail,
        approveShiftRequest: fail,
        declineShiftRequest: fail,
        recordCallOut: fail,
        keepOnShift: fail,
        undoCallOut: fail,
        assignToShift: fail,
        removeFromShift: fail,
        swapShifts: fail,
        notifyOpenShift: fail,
        notifyStaff: fail,
    };
}
//# sourceMappingURL=service.js.map