const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { transactionUpdate } = require('../lib/staffing/adminStore')
const { SERVER_TIMESTAMP } = require('../lib/staffing/store')

// Mirrors Firestore's Transaction.update: it reads this._writeBatch, so a bare call throws.
class FirestoreLikeTransaction {
  constructor() {
    this._writeBatch = { ops: [] }
  }
  update(ref, ...args) {
    if (!this._writeBatch) throw new TypeError("Cannot read properties of undefined (reading '_writeBatch')")
    this._writeBatch.ops.push({ path: ref.path, args })
  }
}

describe('Firestore transaction updates', () => {
  it('keeps the transaction as this while writing a production-shaped call-out', () => {
    const tx = new FirestoreLikeTransaction()
    const ref = { path: 'clients/c/apps/a/schedules/home1_2027-01' }
    const staffId = 'R7rON15D6fD0J8ljKXky'
    transactionUpdate(tx, ref, [
      { path: ['assignments', '2027-01-01', 's1'], value: [] },
      { path: ['assignments', '2027-01-01', 'times', 's1'], value: {} },
      {
        path: ['callOuts', `2027-01-01_s1_${staffId}`],
        value: { date: '2027-01-01', shift: 's1', staffId, times: null, recordedAt: '2027-01-01T15:00:00.000Z' },
      },
      { path: ['updatedAt'], value: SERVER_TIMESTAMP },
    ])
    assert.equal(tx._writeBatch.ops.length, 1)
    assert.equal(tx._writeBatch.ops[0].args.length, 8)
    const callOut = tx._writeBatch.ops[0].args[5]
    assert.equal(callOut.times, null)
    assert.equal(callOut.staffId, staffId)
    assert.equal(typeof tx._writeBatch.ops[0].args[7].isEqual, 'function')
  })

  it('throws the production error if update is detached from the transaction', () => {
    const tx = new FirestoreLikeTransaction()
    const detached = tx.update
    assert.throws(
      () => detached({ path: 'schedules/home1_2027-01' }, 'updatedAt', 'x'),
      (err) => err instanceof TypeError && /_writeBatch/.test(err.message)
    )
  })
})
