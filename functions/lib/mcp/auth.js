"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.APP_RE = exports.CLIENT_RE = void 0;
exports.readMcpEnv = readMcpEnv;
exports.bearerTokenMatches = bearerTokenMatches;
exports.originAllowed = originAllowed;
const crypto_1 = require("crypto");
const DEFAULT_ORIGINS = [
    'https://humanecareresidentialhomes.com',
    'https://www.humanecareresidentialhomes.com',
    'https://webmint-83535.web.app',
    'https://webmint-83535.firebaseapp.com',
];
/** Same app-id check the other Cloud Functions use. This Firebase project is shared. */
exports.CLIENT_RE = /^CGE0MOVxp3Vb[A-Za-z0-9_-]*$/;
exports.APP_RE = /^Wry9mKq4xPn2[A-Za-z0-9_-]*$/;
function readVar(source, name) {
    const value = source[name];
    if (typeof value !== 'string')
        return undefined;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
}
function readMcpEnv(source = process.env) {
    var _a, _b, _c;
    const extra = ((_a = readVar(source, 'MCP_ALLOWED_ORIGINS')) !== null && _a !== void 0 ? _a : '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    return {
        token: readVar(source, 'MCP_API_TOKEN'),
        allowWrites: ((_b = readVar(source, 'MCP_ALLOW_WRITES')) === null || _b === void 0 ? void 0 : _b.toLowerCase()) === 'true',
        allowNotify: ((_c = readVar(source, 'MCP_ALLOW_NOTIFY')) === null || _c === void 0 ? void 0 : _c.toLowerCase()) === 'true',
        clientId: readVar(source, 'MCP_CLIENT_ID'),
        appId: readVar(source, 'MCP_APP_ID'),
        allowedOrigins: [...DEFAULT_ORIGINS, ...extra],
    };
}
/**
 * Compares the bearer token to the server secret in constant time.
 * An empty or missing server secret never matches.
 */
function bearerTokenMatches(authorization, expected) {
    var _a;
    const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization !== null && authorization !== void 0 ? authorization : '');
    const provided = (_a = match === null || match === void 0 ? void 0 : match[1]) !== null && _a !== void 0 ? _a : '';
    const left = (0, crypto_1.createHash)('sha256').update(provided).digest();
    const right = (0, crypto_1.createHash)('sha256').update(expected !== null && expected !== void 0 ? expected : '').digest();
    return Boolean(expected) && provided.length > 0 && (0, crypto_1.timingSafeEqual)(left, right);
}
/** Missing Origin is allowed (server-side MCP clients). A present Origin must be on the list. */
function originAllowed(origin, allowed) {
    if (!origin)
        return true;
    const value = origin.toLowerCase();
    return allowed.some((item) => item.toLowerCase() === value);
}
//# sourceMappingURL=auth.js.map