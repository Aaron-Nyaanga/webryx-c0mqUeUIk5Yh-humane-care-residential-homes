// Shared setup for the one-off admin scripts. Needs GOOGLE_APPLICATION_CREDENTIALS
// to point at a service account key stored OUTSIDE this repo.
const { parseArgs } = require('node:util')
const admin = require('firebase-admin')

const PROJECT_ID = 'webmint-83535'

function setup(options) {
  const { values } = parseArgs({
    options: { client: { type: 'string' }, app: { type: 'string' }, apply: { type: 'boolean', default: false }, ...options },
  })
  // Shared project: refuse to touch any app other than Humane Care's.
  if (!/^CGE0MOVxp3Vb[A-Za-z0-9_-]*$/.test(values.client || '') || !/^Wry9mKq4xPn2[A-Za-z0-9_-]*$/.test(values.app || '')) {
    throw new Error('--client and --app must be the Humane Care VITE_CLIENT_ID and VITE_APP_ID')
  }
  admin.initializeApp({ projectId: PROJECT_ID })
  return { admin, values, appPath: `clients/${values.client}/apps/${values.app}` }
}

module.exports = { setup }
