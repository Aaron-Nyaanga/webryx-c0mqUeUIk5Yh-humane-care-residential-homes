"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.EMULATOR_OUTBOX = void 0;
exports.resetNotifyRateLimit = resetNotifyRateLimit;
exports.createMailProvider = createMailProvider;
exports.notifyOpenShift = notifyOpenShift;
exports.notifyStaff = notifyStaff;
const nodemailer = __importStar(require("nodemailer"));
const rules_js_1 = require("../scheduling/rules.js");
const errors_1 = require("./errors");
const ids_1 = require("./ids");
const queries_1 = require("./queries");
const store_1 = require("./store");
// The website already sends mail with Nodemailer and Gmail (SMTP_USER / SMTP_PASS).
// There is no SMS provider in this project. Notifications are email only, and they
// stay off until those two variables are set. Nothing here reads or writes a secret.
const MAX_RECIPIENTS = 10;
const MAX_PER_WINDOW = 20;
const WINDOW_MS = 10 * 60 * 1000;
const sentAt = [];
function resetNotifyRateLimit() {
    sentAt.length = 0;
}
/** Where test email goes on the local emulator, which must never reach a real inbox. */
exports.EMULATOR_OUTBOX = 'emulatorOutbox';
function createMailProvider(env = process.env) {
    if (env.FUNCTIONS_EMULATOR === 'true') {
        return {
            name: 'emulator outbox',
            configured: true,
            async send(message) {
                // Loaded only here, so unit tests don't need Firestore
                const { getFirestore, FieldValue } = await Promise.resolve().then(() => __importStar(require('firebase-admin/firestore')));
                await getFirestore().collection(exports.EMULATOR_OUTBOX).add(Object.assign(Object.assign({}, message), { at: FieldValue.serverTimestamp() }));
            },
        };
    }
    const user = (env.SMTP_USER || '').trim();
    const pass = (env.SMTP_PASS || '').replace(/\s/g, '');
    if (!user || !pass) {
        return {
            name: 'smtp',
            configured: false,
            async send() {
                throw new errors_1.ActionError('Email is not configured. Set SMTP_USER and SMTP_PASS on the function. Nothing was sent.');
            },
        };
    }
    const transport = nodemailer.createTransport({ service: 'gmail', auth: { user, pass } });
    return {
        name: 'smtp',
        configured: true,
        async send(message) {
            await transport.sendMail({
                from: `"Humane Care Residential Homes" <${user}>`,
                to: message.to,
                subject: message.subject,
                text: message.text,
            });
        },
    };
}
function reserveSends(count) {
    const now = Date.now();
    while (sentAt.length && now - sentAt[0] > WINDOW_MS)
        sentAt.shift();
    if (sentAt.length + count > MAX_PER_WINDOW) {
        throw new errors_1.ActionError(`Email limit reached (${MAX_PER_WINDOW} in 10 minutes). Nothing was sent.`);
    }
    for (let i = 0; i < count; i++)
        sentAt.push(now);
}
function wantsSend(input) {
    return (0, ids_1.optionalBoolean)(input.confirm, 'confirm') === true;
}
function staffIdList(value) {
    if (value === undefined)
        return null;
    if (!Array.isArray(value) || value.some((id) => typeof id !== 'string'))
        throw new errors_1.ActionError('staffIds must be a list of staff ids.');
    return [...new Set(value.map((id) => (0, ids_1.parseStaffId)(id)))];
}
function messageText(value, fallback) {
    if (value === undefined)
        return fallback;
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 2000) {
        throw new errors_1.ActionError('message must be 1 to 2000 characters.');
    }
    return value.trim();
}
async function resolveRecipients(store, ids) {
    if (ids.length > MAX_RECIPIENTS)
        throw new errors_1.ActionError(`Choose at most ${MAX_RECIPIENTS} people per email.`);
    const recipients = [];
    const skipped = [];
    for (const id of ids) {
        const doc = await store.get('staff', id);
        const name = typeof (doc === null || doc === void 0 ? void 0 : doc.name) === 'string' && doc.name.trim() ? doc.name : 'Unknown';
        if (!doc) {
            skipped.push({ staffId: id, name, reason: 'no staff record' });
            continue;
        }
        const email = typeof doc.email === 'string' ? doc.email.trim() : '';
        if (!email)
            skipped.push({ staffId: id, name, reason: 'no email address' });
        else
            recipients.push({ staffId: id, name, email });
    }
    return { recipients, skipped };
}
async function deliver(store, mail, action, subject, text, recipients, skipped, confirm) {
    const preview = {
        preview: !confirm,
        sent: false,
        provider: mail.name,
        configured: mail.configured,
        subject,
        text,
        recipients,
        skipped,
    };
    if (!confirm)
        return preview;
    if (!mail.configured)
        throw new errors_1.ActionError('Email is not configured. Set SMTP_USER and SMTP_PASS on the function. Nothing was sent.');
    if (!recipients.length)
        throw new errors_1.ActionError('Nobody in that list has an email address. Nothing was sent.');
    reserveSends(recipients.length);
    const sent = [];
    try {
        for (const person of recipients) {
            await mail.send({ to: person.email, subject, text });
            sent.push(person);
        }
    }
    catch (err) {
        if (sent.length) {
            await recordSend(store, action, subject, text, sent);
        }
        const reason = err instanceof Error ? err.message : 'Email failed.';
        throw new errors_1.ActionError(sent.length
            ? `Sent to ${sent.map((person) => person.name).join(', ')}, then stopped: ${reason}`
            : `Nothing was sent. ${reason}`);
    }
    await recordSend(store, action, subject, text, sent);
    return Object.assign(Object.assign({}, preview), { preview: false, sent: true, audited: true });
}
async function recordSend(store, action, subject, text, recipients) {
    await store.runTransaction(async (tx) => {
        tx.add('auditLog', {
            actor: 'mcp',
            action,
            at: store_1.SERVER_TIMESTAMP,
            summary: `Emailed ${recipients.map((person) => person.name).join(', ')}`,
            subject,
            text,
            recipients: recipients.map((person) => ({ staffId: person.staffId, email: person.email })),
        });
    });
}
async function notifyOpenShift(store, input, clock, mail) {
    var _a, _b, _c;
    const date = (0, ids_1.parseDate)(input.date);
    const shift = (0, ids_1.parseShift)(input.shift);
    const chosen = staffIdList(input.staffIds);
    const suggestion = await (0, queries_1.suggestCoverage)(store, { date, shift }, clock);
    const ids = chosen !== null && chosen !== void 0 ? chosen : ((_a = suggestion.best) !== null && _a !== void 0 ? _a : []).map((person) => person.staffId);
    if (!ids.length)
        throw new errors_1.ActionError('Nobody is eligible without a warning. Pass staffIds to choose who should get the email.');
    const span = (_c = (_b = suggestion.best) === null || _b === void 0 ? void 0 : _b[0]) !== null && _c !== void 0 ? _c : (0, rules_js_1.usualTimes)(shift);
    const settings = await store.get('settings', 'scheduling');
    const phone = typeof (settings === null || settings === void 0 ? void 0 : settings.callOutPhone) === 'string' ? settings.callOutPhone : '';
    const fallback = [
        'Humane Care Residential Homes has an open shift.',
        '',
        `${(0, rules_js_1.formatDate)(date)}, ${rules_js_1.SHIFTS[shift].name} (${rules_js_1.SHIFTS[shift].time}), ${(0, rules_js_1.formatTimes)(span)}.`,
        phone ? `Call ${phone} if you can take it.` : 'Reply to this email if you can take it.',
    ].join('\n');
    const text = messageText(input.message, fallback);
    const { recipients, skipped } = await resolveRecipients(store, ids);
    return deliver(store, mail, 'notify_open_shift', 'Open shift at Humane Care', text, recipients, skipped, wantsSend(input));
}
async function notifyStaff(store, input, mail) {
    const ids = staffIdList(input.staffIds);
    if (!(ids === null || ids === void 0 ? void 0 : ids.length))
        throw new errors_1.ActionError('staffIds must list at least one person.');
    const text = messageText(input.message, '');
    if (!input.message)
        throw new errors_1.ActionError('message is required.');
    const { recipients, skipped } = await resolveRecipients(store, ids);
    return deliver(store, mail, 'notify_staff', 'Message from Humane Care', text, recipients, skipped, wantsSend(input));
}
//# sourceMappingURL=notify.js.map