import { createHash } from 'crypto'
import { createAdminStore } from '../staffing/adminStore'
import { createStaffingService, unconfiguredStaffingService, type StaffingService } from '../staffing/service'
import { APP_RE, CLIENT_RE, bearerTokenMatches, originAllowed, readMcpEnv, type McpEnv } from './auth'
import { headerMismatch, LATEST_PROTOCOL_VERSION, negotiatedVersion, parseRpc, SUPPORTED_PROTOCOL_VERSIONS, type RpcId } from './protocol'
import { findTool, toolDescriptor, visibleTools } from './tools'

const MAX_BODY = 65536
const DEFAULT_RATE_LIMIT = 120

export interface HttpRequest {
  method?: string
  headers: Record<string, string | string[] | undefined>
  body?: unknown
  rawBody?: Buffer
}

export interface HttpResponse {
  status(code: number): HttpResponse
  setHeader(name: string, value: string): void
  json(body: unknown): void
  end(body?: string): void
  headersSent?: boolean
}

export interface McpDeps {
  env?: McpEnv
  service?: StaffingService
  rateLimit?: boolean
  rateLimitPerMinute?: number
}

class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly code = -32000) {
    super(message)
    this.name = 'HttpError'
  }
}

const buckets = new Map<string, number[]>()
let missingTokenLogged = false

export function resetMcpRateLimit() {
  buckets.clear()
  missingTokenLogged = false
}

function header(req: HttpRequest, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()] ?? req.headers[name]
  if (Array.isArray(value)) return value[0]
  return value
}

function limited(key: string, max: number): boolean {
  const now = Date.now()
  const recent = (buckets.get(key) ?? []).filter((time) => now - time < 60_000)
  recent.push(now)
  buckets.set(key, recent)
  if (buckets.size > 1000) buckets.clear()
  return recent.length > max
}

function sendJson(res: HttpResponse, status: number, body: unknown) {
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.status(status).json(body)
}

function rpcError(id: RpcId, code: number, message: string) {
  return { jsonrpc: '2.0' as const, id, error: { code, message } }
}

function readBody(req: HttpRequest): unknown {
  const type = (header(req, 'content-type') ?? '').toLowerCase()
  if (!type.includes('application/json')) throw new HttpError(415, 'Content-Type must be application/json.')
  if (req.rawBody && req.rawBody.length > MAX_BODY) throw new HttpError(413, 'Payload too large.')
  if (typeof req.body === 'string') {
    if (req.body.length > MAX_BODY) throw new HttpError(413, 'Payload too large.')
    if (!req.body) throw new HttpError(400, 'Empty body.', -32600)
    try {
      return JSON.parse(req.body)
    } catch {
      throw new HttpError(400, 'Parse error.', -32700)
    }
  }
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > MAX_BODY) throw new HttpError(413, 'Payload too large.')
    try {
      return JSON.parse(req.body.toString('utf8'))
    } catch {
      throw new HttpError(400, 'Parse error.', -32700)
    }
  }
  if (req.body !== undefined && req.body !== null) return req.body
  if (req.rawBody && req.rawBody.length) {
    try {
      return JSON.parse(req.rawBody.toString('utf8'))
    } catch {
      throw new HttpError(400, 'Parse error.', -32700)
    }
  }
  throw new HttpError(400, 'Empty body.', -32600)
}

function serviceFor(env: McpEnv, injected?: StaffingService): StaffingService {
  if (injected) return injected
  if (!env.clientId || !env.appId) {
    return unconfiguredStaffingService('MCP_CLIENT_ID and MCP_APP_ID are not set on the server.')
  }
  if (!CLIENT_RE.test(env.clientId) || !APP_RE.test(env.appId)) {
    return unconfiguredStaffingService('MCP_CLIENT_ID or MCP_APP_ID is not the Humane Care app.')
  }
  return createStaffingService(createAdminStore(env.clientId, env.appId))
}

function instructions(allowWrites: boolean, allowNotify: boolean): string {
  const writes = allowWrites
    ? 'Write tools are on: assign, remove, and swap shifts, and decide shift requests and call-outs.'
    : 'Write tools are off. Set MCP_ALLOW_WRITES=true on the server to change the schedule.'
  const notify = allowNotify
    ? 'Email tools are on. They preview unless confirm is true, and they send only when SMTP_USER and SMTP_PASS are set.'
    : 'Email tools are off. Set MCP_ALLOW_NOTIFY=true to preview or send staff email.'
  return `Humane Care staffing for one home. ${writes} ${notify} Reads cover staff, the draft and posted schedule, shift requests, call-outs, availability, and coverage suggestions. Schedule writes update the draft and the posted copy together. A call-out opens a spot; there is no separate coverage flag.`
}

function toolResult(ok: boolean, text: string, data?: unknown) {
  return {
    content: [{ type: 'text' as const, text }],
    ...(ok && data && typeof data === 'object' ? { structuredContent: data } : {}),
    isError: !ok,
  }
}

/**
 * Streamable HTTP MCP endpoint. Stateless: each POST is its own JSON-RPC message,
 * which is what a Cloud Function can serve. GET does not open an SSE stream.
 */
export async function handleMcpHttp(req: HttpRequest, res: HttpResponse, deps: McpDeps = {}): Promise<void> {
  const env = deps.env ?? readMcpEnv()
  try {
    if ((req.method ?? 'GET').toUpperCase() === 'OPTIONS') {
      res.setHeader('Allow', 'POST')
      res.status(204).end()
      return
    }
    if ((req.method ?? 'GET').toUpperCase() !== 'POST') {
      res.setHeader('Allow', 'POST')
      sendJson(res, 405, rpcError(null, -32000, 'Method not allowed. This server accepts POST only and does not open an SSE stream.'))
      return
    }
    if (!originAllowed(header(req, 'origin'), env.allowedOrigins)) {
      sendJson(res, 403, rpcError(null, -32000, 'Origin is not allowed.'))
      return
    }
    const auth = header(req, 'authorization')
    if (deps.rateLimit !== false) {
      const key = createHash('sha256').update(auth ?? 'none').digest('hex')
      if (limited(key, deps.rateLimitPerMinute ?? DEFAULT_RATE_LIMIT)) {
        sendJson(res, 429, rpcError(null, -32000, 'Too many requests.'))
        return
      }
    }
    if (!env.token) {
      if (!missingTokenLogged) {
        console.error('MCP_API_TOKEN is not set. Refusing every request.')
        missingTokenLogged = true
      }
      unauthorized(res)
      return
    }
    if (!bearerTokenMatches(auth, env.token)) {
      unauthorized(res)
      return
    }
    const protocolHeader = header(req, 'mcp-protocol-version')
    if (protocolHeader && !SUPPORTED_PROTOCOL_VERSIONS.includes(protocolHeader)) {
      sendJson(res, 400, rpcError(null, -32000, `Unsupported MCP-Protocol-Version. Supported: ${SUPPORTED_PROTOCOL_VERSIONS.join(', ')}.`))
      return
    }
    const accept = (header(req, 'accept') ?? '').toLowerCase()
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
      sendJson(res, 406, rpcError(null, -32000, 'Accept must include application/json and text/event-stream.'))
      return
    }

    const parsed = parseRpc(readBody(req))
    if (parsed.kind === 'invalid') {
      sendJson(res, 400, rpcError(parsed.id, parsed.code, parsed.message))
      return
    }
    if (parsed.kind === 'ack' || parsed.kind === 'notification') {
      res.status(202).end()
      return
    }
    const mismatch = headerMismatch({
      protocolHeader,
      method: parsed.method,
      params: parsed.params,
      mcpMethod: header(req, 'mcp-method'),
      mcpName: header(req, 'mcp-name'),
    })
    if (mismatch) {
      sendJson(res, 400, rpcError(parsed.id, -32020, mismatch))
      return
    }

    const result = await dispatch(parsed.method, parsed.params, parsed.id, env, serviceFor(env, deps.service))
    sendJson(res, result.status, result.body)
  } catch (err) {
    if (err instanceof HttpError) {
      sendJson(res, err.status, rpcError(null, err.code, err.message))
      return
    }
    console.error('MCP request failed:', err instanceof Error ? err.message : err)
    if (!res.headersSent) sendJson(res, 500, rpcError(null, -32603, 'Internal error.'))
  }
}

/** A short client-visible reason. The stack stays in the server log and secrets are not echoed. */
function safeClientReason(err: unknown): string {
  if (!(err instanceof Error) || !err.message) return 'Please try again.'
  const message = err.message.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').replace(/\s+/g, ' ').trim()
  if (/token|password|secret|credential|api[_-]?key/i.test(message)) return 'Please try again.'
  return message.slice(0, 240)
}

function unauthorized(res: HttpResponse) {
  res.setHeader('WWW-Authenticate', 'Bearer realm="humane-care-mcp"')
  sendJson(res, 401, { error: 'unauthorized' })
}

async function dispatch(method: string, params: Record<string, unknown>, id: RpcId, env: McpEnv, service: StaffingService) {
  const ok = (result: unknown) => ({ status: 200, body: { jsonrpc: '2.0' as const, id, result } })
  if (method === 'initialize') {
    if (typeof params.protocolVersion !== 'string' || !params.protocolVersion) {
      return { status: 200, body: rpcError(id, -32602, 'protocolVersion is required.') }
    }
    return ok({
      protocolVersion: negotiatedVersion(params.protocolVersion),
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'humane-care-staffing', title: 'Humane Care staffing', version: '1.0.0' },
      instructions: instructions(env.allowWrites, env.allowNotify),
    })
  }
  if (method === 'ping' || method === 'logging/setLevel') return ok({})
  if (method === 'tools/list') return ok({ tools: visibleTools(env.allowWrites, env.allowNotify).map(toolDescriptor) })
  if (method === 'tools/call') {
    if (typeof params.name !== 'string' || !params.name) return { status: 200, body: rpcError(id, -32602, 'Tool name is required.') }
    const args = params.arguments === undefined ? {} : params.arguments
    if (args === null || typeof args !== 'object' || Array.isArray(args)) {
      return { status: 200, body: rpcError(id, -32602, 'Tool arguments must be an object.') }
    }
    const tool = findTool(params.name)
    if (!tool) return { status: 200, body: rpcError(id, -32602, `Unknown tool: ${params.name}`) }
    if (tool.write && !env.allowWrites) return ok(toolResult(false, 'Writes are turned off. Set MCP_ALLOW_WRITES=true on the server to allow this.'))
    if (tool.notify && !env.allowNotify) return ok(toolResult(false, 'Email is turned off. Set MCP_ALLOW_NOTIFY=true on the server to preview or send.'))
    try {
      const outcome = await service[tool.call](args as Record<string, unknown>)
      if (!outcome.ok) return ok(toolResult(false, outcome.message))
      return ok(toolResult(true, JSON.stringify(outcome.data), outcome.data))
    } catch (err) {
      console.error(`MCP tool ${params.name} failed:`, err instanceof Error ? err.stack ?? err.message : err)
      return ok(toolResult(false, `That could not be completed. ${safeClientReason(err)}`))
    }
  }
  return { status: 404, body: rpcError(id, -32601, `Method not found: ${method}`) }
}

export { LATEST_PROTOCOL_VERSION }
