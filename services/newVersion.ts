/**
 * A release replaces the files under /assets/. A page opened before it still asks for the old
 * ones, which are gone, so whatever it loads on demand fails until the page is reloaded.
 */

/** What the visitor had asked for when the page turned out to be old; done again after the reload. */
export type ResumeTask =
  | { task: 'monte-carlo'; years: number; target: number }
  | { task: 'pdf'; growthMode: 'equity' | 'nav' }

const RESUME_KEY = 'app_resume_task'
const RELOADED_AT_KEY = 'app_reloaded_at'
/** While a release spreads, servers can disagree about the version: do not reload back and forth. */
const RELOAD_AGAIN_MS = 60_000

const ENTRY_SCRIPT = /\/assets\/[^"'\s]+\.js/

/** Whether the server now sends a page that starts from another script than this one. */
export const isOtherVersion = (html: string, entryScript: string): boolean =>
  ENTRY_SCRIPT.test(entryScript) && ENTRY_SCRIPT.test(html) && !html.includes(entryScript)

const currentEntryScript = (): string => {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]')
  return script ? new URL(script.src).pathname : ''
}

/**
 * Call when a file failed to load. Reloads if a newer version is out and resolves to true;
 * otherwise the failure has another cause, and the caller reports it.
 */
export const reloadIfOutdated = async (resume?: ResumeTask): Promise<boolean> => {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT_KEY)) < RELOAD_AGAIN_MS) return false
    const response = await fetch(window.location.pathname, { cache: 'no-store' })
    if (!response.ok || !isOtherVersion(await response.text(), currentEntryScript())) return false
    sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()))
    if (resume) sessionStorage.setItem(RESUME_KEY, JSON.stringify(resume))
    window.location.reload()
    return true
  } catch {
    return false // Offline, or the browser blocks storage
  }
}

/** The task left by the reload, once, for the part of the page that can carry it on. */
export const takeResumeTask = <T extends ResumeTask['task']>(
  task: T,
): Extract<ResumeTask, { task: T }> | null => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(RESUME_KEY) ?? 'null') as ResumeTask | null
    if (saved?.task !== task) return null
    sessionStorage.removeItem(RESUME_KEY)
    return saved as Extract<ResumeTask, { task: T }>
  } catch {
    return null
  }
}
