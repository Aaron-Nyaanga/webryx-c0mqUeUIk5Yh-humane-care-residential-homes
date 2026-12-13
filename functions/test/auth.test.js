const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { Timestamp, FieldValue } = require('firebase-admin/firestore')
const { bearerTokenMatches, originAllowed, readMcpEnv } = require('../lib/mcp/auth')
const { toFirestoreValue } = require('../lib/staffing/adminStore')
const { SERVER_TIMESTAMP } = require('../lib/staffing/store')

describe('bearer token', () => {
  it('matches only the configured bearer token', () => {
    assert.equal(bearerTokenMatches('Bearer secret-value', 'secret-value'), true)
    assert.equal(bearerTokenMatches('bearer secret-value', 'secret-value'), true)
    assert.equal(bearerTokenMatches('Bearer other-value', 'secret-value'), false)
    assert.equal(bearerTokenMatches('Bearer secret-value-longer', 'secret-value'), false)
    assert.equal(bearerTokenMatches('Bearer x', 'secret-value'), false)
    assert.equal(bearerTokenMatches('Basic secret-value', 'secret-value'), false)
    assert.equal(bearerTokenMatches(undefined, 'secret-value'), false)
    assert.equal(bearerTokenMatches('Bearer secret-value', undefined), false)
    assert.equal(bearerTokenMatches('Bearer secret-value', ''), false)
  })

  it('reads writes as off unless the value is true', () => {
    assert.equal(readMcpEnv({}).allowWrites, false)
    assert.equal(readMcpEnv({ MCP_ALLOW_WRITES: 'false' }).allowWrites, false)
    assert.equal(readMcpEnv({ MCP_ALLOW_WRITES: ' TRUE ' }).allowWrites, true)
    assert.equal(readMcpEnv({ MCP_API_TOKEN: '  abc  ' }).token, 'abc')
    assert.equal(readMcpEnv({ MCP_CLIENT_ID: '   ' }).clientId, undefined)
  })

  it('allows a missing Origin and rejects one that is not listed', () => {
    const allowed = ['https://humanecareresidentialhomes.com']
    assert.equal(originAllowed(undefined, allowed), true)
    assert.equal(originAllowed('https://humanecareresidentialhomes.com', allowed), true)
    assert.equal(originAllowed('https://evil.example', allowed), false)
  })

  it('keeps an existing Firestore timestamp when a call-out request is rewritten', () => {
    const createdAt = Timestamp.fromDate(new Date('2027-02-05T12:00:00.000Z'))
    const saved = toFirestoreValue({
      createdAt,
      status: 'confirmed',
      decidedAt: SERVER_TIMESTAMP,
      nested: { hours: 4 },
    })
    assert.equal(saved.createdAt, createdAt)
    assert.equal(saved.nested.hours, 4)
    assert.equal(saved.decidedAt.isEqual(FieldValue.serverTimestamp()), true)
  })
})
