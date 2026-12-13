// Turns off résumé links already sent by email by replacing each file's token.
// Files are kept, and managers can still open them. Dry run unless --apply.
// node scripts/revoke-resume-links.js --client ID --app ID --bucket VITE_FIREBASE_STORAGE_BUCKET [--apply]
const { randomUUID } = require('node:crypto')
const { setup } = require('./common')

async function main() {
  const { admin, values, appPath } = setup({ bucket: { type: 'string' } })
  if (!values.bucket) throw new Error('--bucket is required')
  const [files] = await admin.storage().bucket(values.bucket).getFiles({ prefix: `${appPath}/resumes/` })
  console.log(`${values.apply ? 'Revoking' : 'DRY RUN - would revoke'} links for ${files.length} résumé(s)`)
  if (!values.apply) return
  for (const file of files) {
    await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: randomUUID() } })
  }
  console.log('Done')
}

main().catch((err) => { console.error(err.message); process.exitCode = 1 })
