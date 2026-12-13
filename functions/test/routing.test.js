const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..', '..')
const FUNCTION_URL = 'https://us-central1-webmint-83535.cloudfunctions.net/CGE0MOVxp3Vb_Wry9mKq4xPn2_mcp'

describe('where /mcp is hosted', () => {
  it('does not add an /mcp rewrite to Firebase Hosting', () => {
    const firebase = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8'))
    const rewrites = firebase.hosting.rewrites
    assert.deepEqual(rewrites, [{ source: '**', destination: '/index.html' }])
    assert.equal(JSON.stringify(firebase).includes('/mcp'), false)
  })

  it('proxies /mcp on Vercel before the SPA fallback and does not cache it', () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(root, 'client/vercel.json'), 'utf8'))
    assert.deepEqual(vercel.rewrites.slice(0, 2), [
      { source: '/mcp', destination: FUNCTION_URL },
      { source: '/mcp/', destination: FUNCTION_URL },
    ])
    assert.deepEqual(vercel.rewrites.at(-1), { source: '/(.*)', destination: '/index.html' })
    const caching = vercel.headers.filter((rule) => rule.source === '/mcp' || rule.source === '/mcp/')
    assert.equal(caching.length, 2)
    for (const rule of caching) {
      assert.deepEqual(rule.headers, [{ key: 'x-vercel-enable-rewrite-caching', value: '0' }])
    }
  })
})
