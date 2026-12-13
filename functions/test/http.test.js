const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { handleMcpHttp, resetMcpRateLimit } = require('../lib/mcp/http')
const { createMemoryStore } = require('../lib/staffing/store')
const { createStaffingService } = require('../lib/staffing/service')

const TOKEN = 'test-token-value'
const baseEnv = {
  token: TOKEN,
  allowWrites: false,
  clientId: undefined,
  appId: undefined,
  allowedOrigins: ['https://humanecareresidentialhomes.com'],
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    headersSent: false,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
      return this
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      this.headersSent = true
      return this
    },
    end(body) {
      this.body = body
      this.headersSent = true
      return this
    },
  }
}

function failingService() {
  const boom = async () => {
    throw new Error('should not run')
  }
  return {
    listStaff: boom,
    getSchedule: boom,
    listShiftRequests: boom,
    listCallOuts: boom,
    getAvailability: boom,
    suggestCoverage: boom,
    listAudit: boom,
    approveShiftRequest: boom,
    declineShiftRequest: boom,
    recordCallOut: boom,
    keepOnShift: boom,
    undoCallOut: boom,
  }
}

async function post(body, extra = {}) {
  const res = mockRes()
  const headers = {
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json',
    authorization: `Bearer ${TOKEN}`,
    'mcp-protocol-version': '2026-07-28',
    ...(body && body.method ? { 'mcp-method': body.method } : {}),
    ...(body && body.method === 'tools/call' ? { 'mcp-name': body.params.name } : {}),
    ...extra.headers,
  }
  await handleMcpHttp(
    { method: extra.method ?? 'POST', headers, body },
    res,
    {
      env: extra.env ?? baseEnv,
      service: extra.service,
      rateLimit: extra.rateLimit ?? false,
      rateLimitPerMinute: extra.rateLimitPerMinute,
    }
  )
  return res
}

describe('MCP HTTP', () => {
  beforeEach(() => resetMcpRateLimit())

  it('rejects missing, wrong, and non-bearer credentials', async () => {
    const missing = await post(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2026-07-28' } },
      { headers: { authorization: undefined } }
    )
    assert.equal(missing.statusCode, 401)
    assert.equal(missing.body.error, 'unauthorized')
    assert.match(missing.headers['www-authenticate'], /Bearer/)

    const wrong = await post(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2026-07-28' } },
      { headers: { authorization: 'Bearer not-the-token' } }
    )
    assert.equal(wrong.statusCode, 401)

    const unset = await post(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2026-07-28' } },
      { env: { ...baseEnv, token: undefined }, headers: { authorization: 'Bearer test-token-value' } }
    )
    assert.equal(unset.statusCode, 401)
  })

  it('negotiates the current protocol and hides write tools until writes are enabled', async () => {
    const init = await post({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
    })
    assert.equal(init.statusCode, 200)
    assert.equal(init.body.result.protocolVersion, '2026-07-28')
    assert.equal(init.body.result.capabilities.tools.listChanged, false)
    assert.match(init.body.result.instructions, /Write tools are off/)

    const listed = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    const names = listed.body.result.tools.map((tool) => tool.name)
    assert.ok(names.includes('list_staff'))
    assert.ok(names.includes('suggest_coverage'))
    assert.equal(names.includes('approve_shift_request'), false)
    assert.ok(listed.body.result.tools.every((tool) => tool.inputSchema && tool.description))

    const blocked = await post(
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'record_call_out', arguments: {} } },
      { service: failingService() }
    )
    assert.equal(blocked.statusCode, 200)
    assert.equal(blocked.body.result.isError, true)
    assert.match(blocked.body.result.content[0].text, /MCP_ALLOW_WRITES/)

    const enabled = await post(
      { jsonrpc: '2.0', id: 4, method: 'tools/list' },
      { env: { ...baseEnv, allowWrites: true } }
    )
    assert.ok(enabled.body.result.tools.some((tool) => tool.name === 'approve_shift_request'))
    assert.match(enabled.body.result.tools.find((tool) => tool.name === 'record_call_out').description, /open spot/)
  })

  it('accepts an older client that does not send the 2026 headers', async () => {
    const res = await post(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
      { headers: { 'mcp-protocol-version': '2025-11-25', 'mcp-method': undefined, 'mcp-name': undefined } }
    )
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.result.protocolVersion, '2025-11-25')
  })

  it('requires Mcp-Method and Mcp-Name on the 2026 protocol', async () => {
    const missing = await post(
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { headers: { 'mcp-method': undefined } }
    )
    assert.equal(missing.statusCode, 400)
    assert.equal(missing.body.error.code, -32020)

    const mismatch = await post(
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_staff', arguments: {} } },
      { headers: { 'mcp-name': 'other_tool' }, service: failingService() }
    )
    assert.equal(mismatch.statusCode, 400)
    assert.match(mismatch.body.error.message, /Mcp-Name/)
  })

  it('answers a read and a write through the protocol', async () => {
    const store = createMemoryStore({
      staff: { g: { name: 'Gina', job: 'dsp', active: true, uid: 'secret-uid' } },
    })
    const staffing = createStaffingService(store, { now: () => new Date('2027-02-05T16:00:00.000Z') })
    const read = await post(
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_staff', arguments: {} } },
      { service: staffing }
    )
    assert.equal(read.statusCode, 200)
    assert.equal(read.body.result.isError, false)
    assert.equal(read.body.result.structuredContent.staff[0].name, 'Gina')
    assert.equal(JSON.stringify(read.body.result.structuredContent).includes('secret-uid'), false)

    const write = await post(
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'decline_shift_request', arguments: { requestId: '2027-02-05_s2_g' } } },
      { env: { ...baseEnv, allowWrites: true }, service: staffing }
    )
    assert.equal(write.body.result.isError, true)
    assert.match(write.body.result.content[0].text, /No shift request/)
  })

  it('rejects a bad origin, a bad accept header, and an unknown method', async () => {
    const origin = await post(
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { headers: { origin: 'https://evil.example' } }
    )
    assert.equal(origin.statusCode, 403)

    const accept = await post(
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { headers: { accept: 'application/json' } }
    )
    assert.equal(accept.statusCode, 406)

    const noted = await post({ jsonrpc: '2.0', method: 'notifications/initialized' })
    assert.equal(noted.statusCode, 202)

    const missing = await post({ jsonrpc: '2.0', id: 9, method: 'resources/list' })
    assert.equal(missing.statusCode, 404)
    assert.equal(missing.body.error.code, -32601)

    const broken = await post('{', { headers: { 'mcp-method': undefined } })
    assert.equal(broken.statusCode, 400)
    assert.equal(broken.body.error.code, -32700)

    const get = await post(null, { method: 'GET' })
    assert.equal(get.statusCode, 405)
  })

  it('limits repeated calls', async () => {
    const body = { jsonrpc: '2.0', id: 1, method: 'ping' }
    const first = await post(body, { rateLimit: true, rateLimitPerMinute: 2 })
    const second = await post(body, { rateLimit: true, rateLimitPerMinute: 2 })
    const third = await post(body, { rateLimit: true, rateLimitPerMinute: 2 })
    assert.equal(first.statusCode, 200)
    assert.equal(second.statusCode, 200)
    assert.equal(third.statusCode, 429)
  })

  it('returns the exception message and keeps the stack off the client', async () => {
    const broken = failingService()
    broken.recordCallOut = async () => {
      throw new TypeError("Cannot read properties of undefined (reading '_writeBatch')")
    }
    const res = await post(
      { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'record_call_out', arguments: { date: '2027-01-01', shift: 's1', staffId: 'R7rON15D6fD0J8ljKXky' } } },
      { env: { ...baseEnv, allowWrites: true }, service: broken }
    )
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.result.isError, true)
    assert.match(res.body.result.content[0].text, /_writeBatch/)
    assert.equal(JSON.stringify(res.body).includes('stack'), false)

    broken.approveShiftRequest = async () => {
      throw new Error('bad MCP_API_TOKEN leaked')
    }
    const hidden = await post(
      { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'approve_shift_request', arguments: {} } },
      { env: { ...baseEnv, allowWrites: true }, service: broken }
    )
    assert.match(hidden.body.result.content[0].text, /Please try again/)
    assert.equal(JSON.stringify(hidden.body).includes('MCP_API_TOKEN'), false)
  })

  it('tells an authenticated caller when the app ids are not configured', async () => {
    const res = await post({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_schedule', arguments: {} },
    })
    assert.equal(res.body.result.isError, true)
    assert.match(res.body.result.content[0].text, /MCP_CLIENT_ID/)
  })
})
