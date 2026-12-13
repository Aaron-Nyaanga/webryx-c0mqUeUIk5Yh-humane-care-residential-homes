"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOOLS = void 0;
exports.visibleTools = visibleTools;
exports.findTool = findTool;
exports.toolDescriptor = toolDescriptor;
const month = { type: 'string', description: 'Month, YYYY-MM. Defaults to the current month in America/New_York.' };
const date = { type: 'string', description: 'Calendar date, YYYY-MM-DD.' };
const shift = {
    type: 'string',
    enum: ['s1', 's2', 's3'],
    description: 's1 is Shift 1 (9am–9pm), s2 is Shift 2 (5pm–9pm), s3 is Shift 3 (9pm–9am).',
};
const staffId = { type: 'string', description: 'Staff record id.' };
const requestId = { type: 'string', description: 'Document id date_shift_staffId, for example 2026-04-03_s1_abc123.' };
function objectSchema(properties, required = []) {
    return Object.assign({ type: 'object', additionalProperties: false, properties }, (required.length ? { required } : {}));
}
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const changesSchedule = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };
const changesStatus = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const targetProps = { requestId, date, shift, staffId };
exports.TOOLS = [
    {
        name: 'list_staff',
        title: 'List staff',
        description: 'List staff for the home: name, job, phone, email, weekly hour limit, guaranteed shifts, whether they are active, and whether they can sign in. Active false means new drafts leave them out. Login user ids are not included.',
        inputSchema: objectSchema({
            activeOnly: { type: 'boolean', description: 'When true, only people included in new schedules.' },
        }),
        annotations: readOnly,
        write: false,
        call: 'listStaff',
    },
    {
        name: 'get_schedule',
        title: 'Get schedule',
        description: 'Read one month of the live schedule: who is on each shift in the posted copy and the draft, open spots, coverage problems, recorded call-outs, and how many shift requests and call-outs are still pending. Open spots are how coverage is flagged. The posted copy is what staff see.',
        inputSchema: objectSchema({
            month,
            date: Object.assign(Object.assign({}, date), { description: 'When set, only this day is included. It must be in the month.' }),
        }),
        annotations: readOnly,
        write: false,
        call: 'getSchedule',
    },
    {
        name: 'list_shift_requests',
        title: 'List shift requests',
        description: 'List shift requests and their status (pending, approved, or declined). Pending rows include the same warnings the schedule page shows before Approve, except "not available", which that page hides. No email is sent when a request is decided; staff see the status in the portal.',
        inputSchema: objectSchema({
            month,
            status: { type: 'string', enum: ['pending', 'approved', 'declined'], description: 'Filter by status. Omit for every status in the month.' },
        }),
        annotations: readOnly,
        write: false,
        call: 'listShiftRequests',
    },
    {
        name: 'list_call_outs',
        title: 'List call-outs',
        description: 'List call-out requests (pending, confirmed, or kept) and, for a month, call-outs already recorded on the draft. stillAssigned is false when that person is already off the posted shift. Set allPending true for every pending call-out, which is what the red banner on the admin pages counts. Recording a call-out does not email anyone.',
        inputSchema: objectSchema({
            month,
            status: { type: 'string', enum: ['pending', 'confirmed', 'kept'], description: 'Filter requests by status.' },
            allPending: { type: 'boolean', description: 'When true, return every pending call-out request and skip the month filter.' },
        }),
        annotations: readOnly,
        write: false,
        call: 'listCallOuts',
    },
    {
        name: 'get_availability',
        title: 'Get availability',
        description: 'Read each person\'s usual weekly availability and the dates they marked off for a month, plus whether they confirmed that month.',
        inputSchema: objectSchema({ month }),
        annotations: readOnly,
        write: false,
        call: 'getAvailability',
    },
    {
        name: 'suggest_coverage',
        title: 'Suggest coverage',
        description: 'Suggest who could cover one shift, best fits first, using the same ranking as the schedule page. Reasons explain who is a poor fit. Uses the draft when one exists, otherwise the posted schedule. Phone numbers are included so a manager can call.',
        inputSchema: objectSchema({ date, shift }, ['date', 'shift']),
        annotations: readOnly,
        write: false,
        call: 'suggestCoverage',
    },
    {
        name: 'list_audit',
        title: 'List MCP audit log',
        description: 'Recent writes made through this MCP server. actor is mcp, and at is when the write was saved. The admin website does not show this log.',
        inputSchema: objectSchema({
            limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many entries to return. Defaults to 20.' },
        }),
        annotations: readOnly,
        write: false,
        call: 'listAudit',
    },
    {
        name: 'approve_shift_request',
        title: 'Approve shift request',
        description: 'Approve a pending shift request and add that person to the draft and the posted schedule, the same way the schedule page\'s Approve button does. Fails if the request is not pending, the person is already on the shift, or the open hours on the draft and the posted copy do not match. If the spot is only part of the shift, call again with confirmPartial true. No email is sent. Staff see the shift in the portal.',
        inputSchema: objectSchema(Object.assign(Object.assign({}, targetProps), { confirmPartial: { type: 'boolean', description: 'Required when the open spot is not the whole shift.' } })),
        annotations: changesSchedule,
        write: true,
        call: 'approveShiftRequest',
    },
    {
        name: 'decline_shift_request',
        title: 'Decline shift request',
        description: 'Decline a pending shift request. The schedule is left unchanged. No email is sent. The staff portal shows the request as declined.',
        inputSchema: objectSchema(targetProps),
        annotations: changesStatus,
        write: true,
        call: 'declineShiftRequest',
    },
    {
        name: 'record_call_out',
        title: 'Record call-out',
        description: 'Record that a staff member called out of a posted shift, the same way the schedule page does. They are removed from that shift on the draft and the posted schedule, the call-out is stored on the draft only, and the call-out request is marked confirmed. The open spot is the coverage flag; nothing else is set. No email is sent. Pass confirmRequest true when answering a request the employee sent: it fails if they cancelled it or it was already answered, and if they are already off the shift it only clears the request.',
        inputSchema: objectSchema(Object.assign(Object.assign({}, targetProps), { confirmRequest: { type: 'boolean', description: 'True when confirming a call-out the employee already sent.' } })),
        annotations: changesSchedule,
        write: true,
        call: 'recordCallOut',
    },
    {
        name: 'keep_on_shift',
        title: 'Keep on shift',
        description: 'Answer a pending call-out by keeping the person on the shift, the same way the schedule page\'s Keep on shift button does. Their portal tells them to call. No email is sent, and the schedule is not changed. Fails if they are already off the shift or the request is not pending.',
        inputSchema: objectSchema(targetProps),
        annotations: changesStatus,
        write: true,
        call: 'keepOnShift',
    },
    {
        name: 'undo_call_out',
        title: 'Undo call-out',
        description: 'Put someone back on the draft and the posted schedule and remove the recorded call-out, the same way the schedule page\'s Undo button does. If someone else was added to cover, they stay until a manager removes them. No email is sent.',
        inputSchema: objectSchema(targetProps),
        annotations: changesSchedule,
        write: true,
        call: 'undoCallOut',
    },
];
function visibleTools(allowWrites) {
    return exports.TOOLS.filter((tool) => allowWrites || !tool.write);
}
function findTool(name) {
    return exports.TOOLS.find((tool) => tool.name === name);
}
function toolDescriptor(tool) {
    return {
        name: tool.name,
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
    };
}
//# sourceMappingURL=tools.js.map