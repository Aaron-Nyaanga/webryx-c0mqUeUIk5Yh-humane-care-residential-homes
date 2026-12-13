// Gives an existing login the manager or employee role. Dry run unless --apply.
// node scripts/set-user-role.js --client ID --app ID [--tenant VITE_TENANT_ID] --email a@b.com --role manager [--apply]
const { setup } = require('./common')

async function main() {
  const { admin, values, appPath } = setup({
    tenant: { type: 'string' }, email: { type: 'string' }, role: { type: 'string' },
  })
  if (!values.email || !['manager', 'employee'].includes(values.role)) {
    throw new Error('--email and --role manager|employee are required')
  }
  const auth = values.tenant ? admin.auth().tenantManager().authForTenant(values.tenant) : admin.auth()
  const user = await auth.getUserByEmail(values.email)
  const path = `${appPath}/users/${user.uid}`
  console.log(`${values.apply ? 'Setting' : 'DRY RUN - would set'} ${values.email} to ${values.role} (${path})`)
  if (values.apply) {
    await admin.firestore().doc(path).set({
      email: user.email, role: values.role, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true })
  }
}

main().catch((err) => { console.error(err.message); process.exitCode = 1 })
