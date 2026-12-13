const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('the function copy of the scheduling rules matches the website', () => {
  const root = path.join(__dirname, '..', '..')
  for (const name of ['rules.js', 'suggest.js']) {
    const site = fs.readFileSync(path.join(root, 'client/src/scheduling', name))
    const copy = fs.readFileSync(path.join(root, 'functions/src/scheduling', name))
    assert.deepEqual(copy, site)
  }
})
