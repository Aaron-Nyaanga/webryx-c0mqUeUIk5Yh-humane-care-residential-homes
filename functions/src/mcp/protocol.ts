export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2025-06-18', '2025-11-25', '2026-07-28']
export const LATEST_PROTOCOL_VERSION = '2026-07-28'

export type RpcId = string | number | null

export type ParsedRpc =
  | { kind: 'notification', method: string }
  | { kind: 'request', id: RpcId, method: string, params: Record<string, unknown> }
  | { kind: 'ack' }
  | { kind: 'invalid', code: number, message: string, id: RpcId }

function validId(id: unknown): id is RpcId {
  return id === null || typeof id === 'string' || typeof id === 'number'
}

/** One JSON-RPC message. Batches are rejected; Streamable HTTP clients send one message per POST. */
export function parseRpc(body: unknown): ParsedRpc {
  if (Array.isArray(body)) return { kind: 'invalid', code: -32600, message: 'Batch requests are not supported.', id: null }
  if (!body || typeof body !== 'object') return { kind: 'invalid', code: -32600, message: 'Invalid request.', id: null }
  const message = body as Record<string, unknown>
  const id = validId(message.id) ? message.id : null
  if (message.jsonrpc !== '2.0') return { kind: 'invalid', code: -32600, message: 'Invalid request.', id }
  if (typeof message.method === 'string') {
    if (message.id === undefined) return { kind: 'notification', method: message.method }
    if (!validId(message.id)) return { kind: 'invalid', code: -32600, message: 'Invalid request id.', id: null }
    if (message.params !== undefined && (!message.params || typeof message.params !== 'object' || Array.isArray(message.params))) {
      return { kind: 'invalid', code: -32602, message: 'Invalid params.', id: message.id }
    }
    return {
      kind: 'request',
      id: message.id,
      method: message.method,
      params: (message.params ?? {}) as Record<string, unknown>,
    }
  }
  if ('result' in message || 'error' in message) return { kind: 'ack' }
  return { kind: 'invalid', code: -32600, message: 'Invalid request.', id }
}

export function negotiatedVersion(requested: unknown): string {
  return typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
    ? requested
    : LATEST_PROTOCOL_VERSION
}

/**
 * 2026-07-28 requires MCP-Protocol-Version, Mcp-Method, and Mcp-Name on tool calls.
 * Older versions may omit them. A header that is present must match the body.
 */
export function headerMismatch(options: {
  protocolHeader: string | undefined
  method: string
  params: Record<string, unknown>
  mcpMethod: string | undefined
  mcpName: string | undefined
}): string | null {
  const version = options.protocolHeader ?? '2025-03-26'
  const meta = options.params._meta
  if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
    const metaVersion = (meta as Record<string, unknown>)['io.modelcontextprotocol/protocolVersion']
    if (typeof metaVersion === 'string' && options.protocolHeader && metaVersion !== options.protocolHeader) {
      return `Header mismatch: MCP-Protocol-Version '${options.protocolHeader}' does not match _meta '${metaVersion}'.`
    }
  }
  if (options.method === 'initialize' && options.protocolHeader && typeof options.params.protocolVersion === 'string' && options.params.protocolVersion !== options.protocolHeader) {
    return `Header mismatch: MCP-Protocol-Version '${options.protocolHeader}' does not match protocolVersion '${options.params.protocolVersion}'.`
  }
  const modern = version === '2026-07-28'
  if (modern && !options.mcpMethod) return 'Header mismatch: Mcp-Method is required.'
  if (options.mcpMethod && options.mcpMethod !== options.method) {
    return `Header mismatch: Mcp-Method '${options.mcpMethod}' does not match body method '${options.method}'.`
  }
  if (options.method === 'tools/call') {
    const name = typeof options.params.name === 'string' ? options.params.name : ''
    if (modern && !options.mcpName) return 'Header mismatch: Mcp-Name is required.'
    if (options.mcpName && name && options.mcpName !== name) {
      return `Header mismatch: Mcp-Name '${options.mcpName}' does not match body name '${name}'.`
    }
  }
  return null
}
