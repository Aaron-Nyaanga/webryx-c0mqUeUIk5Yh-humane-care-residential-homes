const { describe, it } = require('node:test')
const assert = require('node:assert/strict')

const enabled = Boolean(process.env.FIRESTORE_EMULATOR_HOST)

describe('Firestore transaction path', { skip: enabled ? false : 'FIRESTORE_EMULATOR_HOST is not set' }, () => {
  it('assigns and records a call-out with the real transaction client', async () => {
    const admin = require('firebase-admin')
    if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-humane' })
    const { createAdminStore } = require('../lib/staffing/adminStore')
    const { assignToShift } = require('../lib/staffing/fill')
    const { recordCallOut } = require('../lib/staffing/actions')
    const db = admin.firestore()
    const clientId = 'CGE0MOVxp3Vbdemo'
    const appId = 'Wry9mKq4xPn2demo'
    const root = db.collection('clients').doc(clientId).collection('apps').doc(appId)
    const cynthia = 'R7rON15D6fD0J8ljKXky'
    const nurse = 'nurse1'
    const date = '2027-01-01'
    const key = 'home1_2027-01'
    const day = { s1: [cynthia], s2: [], s3: [] }
    const batch = db.batch()
    batch.set(root.collection('staff').doc(cynthia), { name: 'Cynthia Osoro', job: 'dsp', active: true, maxHours: 40 })
    batch.set(root.collection('staff').doc(nurse), { name: 'Nia Nurse', job: 'nurse', active: true, maxHours: 40 })
    batch.set(root.collection('availability').doc(nurse), {
      weekly: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => [String(dayOfWeek), ['s1', 's2', 's3']])),
    })
    batch.set(root.collection('schedules').doc(key), { homeId: 'home1', month: '2027-01', assignments: { [date]: day } })
    batch.set(root.collection('published').doc(key), {
      homeId: 'home1', month: '2027-01', assignments: { [date]: day },
      people: { [cynthia]: { name: 'Cynthia Osoro', job: 'dsp' } },
    })
    await batch.commit()

    const store = createAdminStore(clientId, appId, db)
    const assigned = await assignToShift(store, { date, shift: 's1', staffId: nurse })
    assert.equal(assigned.staffName, 'Nia Nurse')
    const posted = await root.collection('published').doc(key).get()
    assert.deepEqual(posted.get('assignments')[date].s1, [cynthia, nurse])

    const calledOut = await recordCallOut(store, { date, shift: 's1', staffId: nurse }, { now: () => new Date('2027-01-01T15:00:00.000Z') })
    assert.equal(calledOut.removedFromPosted, true)
    const draft = await root.collection('schedules').doc(key).get()
    const postedAfter = await root.collection('published').doc(key).get()
    assert.deepEqual(draft.get('assignments')[date].s1, [cynthia])
    assert.deepEqual(postedAfter.get('assignments')[date].s1, [cynthia])
    assert.equal(draft.get('callOuts')[`${date}_s1_${nurse}`].staffId, nurse)
    assert.equal(postedAfter.get('callOuts'), undefined)
    const request = await root.collection('callOutRequests').doc(`${date}_s1_${nurse}`).get()
    assert.equal(request.get('status'), 'confirmed')
  })
})
