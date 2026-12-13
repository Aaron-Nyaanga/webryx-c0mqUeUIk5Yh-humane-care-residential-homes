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
        notify: false,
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
        notify: false,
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
        notify: false,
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
        notify: false,
        call: 'listCallOuts',
    },
    {
        name: 'get_availability',
        title: 'Get availability',
        description: 'Read each person\'s availability for a month, the dates they marked off, and whether they confirmed that month. weekly is their usual week. People whose weeks vary have picksDates true and their shifts by date in dates; while confirmedForMonth is false they have not sent dates yet. Availability uses s1 9am-9pm, s2 5pm-9pm, s3 9pm-9am, s4 9am-5pm, s5 5pm-12am, and s6 12am-9am on the morning of that date. On the schedule, s4 is s1 with from 9 to 17, s5 is s2 with from 17 to 24, and s6 is s3 on the day before with from 24 to 33.',
        inputSchema: objectSchema({ month }),
        annotations: readOnly,
        write: false,
        notify: false,
        call: 'getAvailability',
    },
    {
        name: 'suggest_coverage',
        title: 'Suggest coverage',
        description: 'Suggest who could cover one shift, best fits first, using the same ranking as the schedule page. Each person includes staffId, shift, from, to, and hoursAdded so those values can be passed to assign_to_shift. eligible is true only for people with no warnings. Uses the draft when one exists, otherwise the posted schedule.',
        inputSchema: objectSchema({ date, shift }, ['date', 'shift']),
        annotations: readOnly,
        write: false,
        notify: false,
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
        notify: false,
        call: 'listAudit',
    },
    {
        name: 'approve_shift_request',
        title: 'Approve shift request',
        description: 'Approve a pending shift request and add that person to the draft and the posted schedule, the same way the schedule page\'s Approve button does. Fails if the request is not pending, the person is already on the shift, or the open hours on the draft and the posted copy do not match. If the spot is only part of the shift, call again with confirmPartial true. No email is sent. Staff see the shift in the portal.',
        inputSchema: objectSchema(Object.assign(Object.assign({}, targetProps), { confirmPartial: { type: 'boolean', description: 'Required when the open spot is not the whole shift.' } })),
        annotations: changesSchedule,
        write: true,
        notify: false,
        call: 'approveShiftRequest',
    },
    {
        name: 'decline_shift_request',
        title: 'Decline shift request',
        description: 'Decline a pending shift request. The schedule is left unchanged. No email is sent. The staff portal shows the request as declined.',
        inputSchema: objectSchema(targetProps),
        annotations: changesStatus,
        write: true,
        notify: false,
        call: 'declineShiftRequest',
    },
    {
        name: 'record_call_out',
        title: 'Record call-out',
        description: 'Record that a staff member called out of a posted shift, the same way the schedule page does. They are removed from that shift on the draft and the posted schedule, the call-out is stored on the draft only, and the call-out request is marked confirmed. The open spot is the coverage flag; nothing else is set. No email is sent. Pass confirmRequest true when answering a request the employee sent: it fails if they cancelled it or it was already answered, and if they are already off the shift it only clears the request.',
        inputSchema: objectSchema(Object.assign(Object.assign({}, targetProps), { confirmRequest: { type: 'boolean', description: 'True when confirming a call-out the employee already sent.' } })),
        annotations: changesSchedule,
        write: true,
        notify: false,
        call: 'recordCallOut',
    },
    {
        name: 'keep_on_shift',
        title: 'Keep on shift',
        description: 'Answer a pending call-out by keeping the person on the shift, the same way the schedule page\'s Keep on shift button does. Their portal tells them to call. No email is sent, and the schedule is not changed. Fails if they are already off the shift or the request is not pending.',
        inputSchema: objectSchema(targetProps),
        annotations: changesStatus,
        write: true,
        notify: false,
        call: 'keepOnShift',
    },
    {
        name: 'undo_call_out',
        title: 'Undo call-out',
        description: 'Put someone back on the draft and the posted schedule and remove the recorded call-out, the same way the schedule page\'s Undo button does. If someone else was added to cover, they stay until a manager removes them. No email is sent.',
        inputSchema: objectSchema(targetProps),
        annotations: changesSchedule,
        write: true,
        notify: false,
        call: 'undoCallOut',
    },
    {
        name: 'assign_to_shift',
        title: 'Assign to shift',
        description: 'Add a person to a shift on the draft and the posted schedule, the same hours the schedule page would save. from and to are optional schedule hours (the from, to, and hoursAdded on suggest_coverage). Omit them for the usual shift, or for the open gap when that gap is only part of the shift. Refuses an inactive person, someone already on the shift, another shift that day, too little rest, a date off, a recorded call-out, or a week over their own hour limit. Pass override true to assign anyway, which is what Add on the schedule page does. Overtime, usual-availability, and staffing-mix notes come back as warnings. dryRun defaults to false; true returns the result and writes nothing.',
        inputSchema: objectSchema({
            date, shift, staffId,
            from: { type: 'number', description: 'Schedule hour the shift starts, such as 9 or 21. Pair with to.' },
            to: { type: 'number', description: 'Schedule hour the shift ends, such as 21 or 33. A night shift past midnight uses 24 to 33.' },
            override: { type: 'boolean', description: 'Assign despite time off, a call-out, another shift that day, rest, or their weekly limit.' },
            dryRun: { type: 'boolean', description: 'When true, check the assignment and write nothing. Defaults to false.' },
        }, ['date', 'shift', 'staffId']),
        annotations: changesSchedule,
        write: true,
        notify: false,
        call: 'assignToShift',
    },
    {
        name: 'remove_from_shift',
        title: 'Remove from shift',
        description: 'Remove a person from a shift on the draft and the posted schedule. Does not record a call-out. reason is stored only on the audit log.',
        inputSchema: objectSchema({ date, shift, staffId, reason: { type: 'string', description: 'Why they are being removed. Required. Not a call-out.' } }, ['date', 'shift', 'staffId', 'reason']),
        annotations: changesSchedule,
        write: true,
        notify: false,
        call: 'removeFromShift',
    },
    {
        name: 'swap_shifts',
        title: 'Swap shifts',
        description: 'Atomically move staffA onto shiftB and staffB onto shiftA, on the draft and the posted schedule. Each person keeps the custom hours of the shift they are taking, or the usual hours when that shift had none. The same hard conflicts as assign_to_shift apply unless override is true.',
        inputSchema: objectSchema({
            dateA: date, shiftA: shift, staffA: staffId,
            dateB: Object.assign(Object.assign({}, date), { description: 'Calendar date of the second shift, YYYY-MM-DD.' }),
            shiftB: shift,
            staffB: Object.assign(Object.assign({}, staffId), { description: 'Staff record id of the second person.' }),
            override: { type: 'boolean', description: 'Swap despite time off, a call-out, another shift that day, rest, or a weekly limit.' },
        }, ['dateA', 'shiftA', 'staffA', 'dateB', 'shiftB', 'staffB']),
        annotations: changesSchedule,
        write: true,
        notify: false,
        call: 'swapShifts',
    },
    {
        name: 'notify_open_shift',
        title: 'Email staff about an open shift',
        description: 'Email people about one open shift using the same Gmail SMTP account as the website. There is no SMS. Recipients default to suggest_coverage best fits (eligible true). Pass staffIds to choose others. Returns the exact recipients and text without sending unless confirm is true. Requires MCP_ALLOW_NOTIFY=true. Nothing is sent when SMTP_USER and SMTP_PASS are unset.',
        inputSchema: objectSchema({
            date, shift,
            staffIds: { type: 'array', items: { type: 'string' }, description: 'Who to email. Omit to use the eligible people from suggest_coverage.' },
            message: { type: 'string', description: 'Replaces the default open-shift text. 2000 characters at most.' },
            confirm: { type: 'boolean', description: 'Send the email. Omit or false to preview only.' },
        }, ['date', 'shift']),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
        write: false,
        notify: true,
        call: 'notifyOpenShift',
    },
    {
        name: 'notify_staff',
        title: 'Email specific staff',
        description: 'Email specific people, for example to confirm an assignment or a call-out. Uses the website Gmail SMTP account. There is no SMS. Returns the exact recipients and text without sending unless confirm is true. Requires MCP_ALLOW_NOTIFY=true.',
        inputSchema: objectSchema({
            staffIds: { type: 'array', items: { type: 'string' }, description: 'Who to email.' },
            message: { type: 'string', description: 'The email body. Required. 2000 characters at most.' },
            confirm: { type: 'boolean', description: 'Send the email. Omit or false to preview only.' },
        }, ['staffIds', 'message']),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
        write: false,
        notify: true,
        call: 'notifyStaff',
    },
];
function visibleTools(allowWrites, allowNotify = false) {
    return exports.TOOLS.filter((tool) => (allowWrites || !tool.write) && (allowNotify || !tool.notify));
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