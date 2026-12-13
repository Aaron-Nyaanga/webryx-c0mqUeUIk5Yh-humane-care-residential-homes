"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LATEST_PROTOCOL_VERSION = exports.SUPPORTED_PROTOCOL_VERSIONS = void 0;
exports.parseRpc = parseRpc;
exports.negotiatedVersion = negotiatedVersion;
exports.headerMismatch = headerMismatch;
exports.SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2025-06-18', '2025-11-25', '2026-07-28'];
exports.LATEST_PROTOCOL_VERSION = '2026-07-28';
function validId(id) {
    return id === null || typeof id === 'string' || typeof id === 'number';
}
/** One JSON-RPC message. Batches are rejected; Streamable HTTP clients send one message per POST. */
function parseRpc(body) {
    var _a;
    if (Array.isArray(body))
        return { kind: 'invalid', code: -32600, message: 'Batch requests are not supported.', id: null };
    if (!body || typeof body !== 'object')
        return { kind: 'invalid', code: -32600, message: 'Invalid request.', id: null };
    const message = body;
    const id = validId(message.id) ? message.id : null;
    if (message.jsonrpc !== '2.0')
        return { kind: 'invalid', code: -32600, message: 'Invalid request.', id };
    if (typeof message.method === 'string') {
        if (message.id === undefined)
            return { kind: 'notification', method: message.method };
        if (!validId(message.id))
            return { kind: 'invalid', code: -32600, message: 'Invalid request id.', id: null };
        if (message.params !== undefined && (!message.params || typeof message.params !== 'object' || Array.isArray(message.params))) {
            return { kind: 'invalid', code: -32602, message: 'Invalid params.', id: message.id };
        }
        return {
            kind: 'request',
            id: message.id,
            method: message.method,
            params: ((_a = message.params) !== null && _a !== void 0 ? _a : {}),
        };
    }
    if ('result' in message || 'error' in message)
        return { kind: 'ack' };
    return { kind: 'invalid', code: -32600, message: 'Invalid request.', id };
}
function negotiatedVersion(requested) {
    return typeof requested === 'string' && exports.SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : exports.LATEST_PROTOCOL_VERSION;
}
/**
 * 2026-07-28 requires MCP-Protocol-Version, Mcp-Method, and Mcp-Name on tool calls.
 * Older versions may omit them. A header that is present must match the body.
 */
function headerMismatch(options) {
    var _a;
    const version = (_a = options.protocolHeader) !== null && _a !== void 0 ? _a : '2025-03-26';
    const meta = options.params._meta;
    if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
        const metaVersion = meta['io.modelcontextprotocol/protocolVersion'];
        if (typeof metaVersion === 'string' && options.protocolHeader && metaVersion !== options.protocolHeader) {
            return `Header mismatch: MCP-Protocol-Version '${options.protocolHeader}' does not match _meta '${metaVersion}'.`;
        }
    }
    if (options.method === 'initialize' && options.protocolHeader && typeof options.params.protocolVersion === 'string' && options.params.protocolVersion !== options.protocolHeader) {
        return `Header mismatch: MCP-Protocol-Version '${options.protocolHeader}' does not match protocolVersion '${options.params.protocolVersion}'.`;
    }
    const modern = version === '2026-07-28';
    if (modern && !options.mcpMethod)
        return 'Header mismatch: Mcp-Method is required.';
    if (options.mcpMethod && options.mcpMethod !== options.method) {
        return `Header mismatch: Mcp-Method '${options.mcpMethod}' does not match body method '${options.method}'.`;
    }
    if (options.method === 'tools/call') {
        const name = typeof options.params.name === 'string' ? options.params.name : '';
        if (modern && !options.mcpName)
            return 'Header mismatch: Mcp-Name is required.';
        if (options.mcpName && name && options.mcpName !== name) {
            return `Header mismatch: Mcp-Name '${options.mcpName}' does not match body name '${name}'.`;
        }
    }
    return null;
}
//# sourceMappingURL=protocol.js.map