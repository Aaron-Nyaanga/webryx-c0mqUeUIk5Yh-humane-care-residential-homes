import { ref, getDownloadURL } from 'firebase/storage'
import { storage, appStoragePath } from '../firebase/config'

/** True when an application has a résumé (new records store a path, older ones a URL). */
export function hasResume(app) {
  return Boolean(app.resumePath || app.resumeUrl)
}

/**
 * Opens an applicant's résumé in a new tab. Storage rules only let managers
 * do this, so the link is looked up on click instead of being stored.
 */
export async function openResume(app) {
  // Open the tab right away: browsers block popups opened after an await.
  const tab = window.open('', '_blank')
  if (tab) tab.opener = null
  try {
    const fileRef = ref(storage, app.resumePath || app.resumeUrl)
    // Applications are submitted by the public, so never follow a link elsewhere.
    if (!fileRef.fullPath.startsWith(appStoragePath('resumes/'))) {
      throw new Error('Résumé is outside the résumés folder')
    }
    const url = await getDownloadURL(fileRef)
    if (tab) tab.location.replace(url)
    else window.location.assign(url)
  } catch (err) {
    tab?.close()
    console.error('Failed to open résumé:', err)
    window.alert('This résumé could not be opened. Please try again.')
  }
}
