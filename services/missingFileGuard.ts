/**
 * Runs in the page's <head>, before any other script. If a file the page starts from cannot be
 * loaded, nothing would appear at all. That happens when the page was fetched just before a
 * release finished spreading, so fetch it again: at most three times, a little later each time.
 */
export const MISSING_FILE_GUARD = `(function () {
  var key = 'app_start_attempts'
  var failed = false
  addEventListener('error', function (event) {
    var element = event.target
    var url = element && (element.src || element.href)
    var root = document.getElementById('root')
    if (failed || typeof url !== 'string' || url.indexOf('/assets/') < 0) return
    if (root && root.firstChild) return
    failed = true
    try {
      var attempts = Number(sessionStorage.getItem(key))
      if (attempts >= 3) return
      sessionStorage.setItem(key, String(attempts + 1))
      setTimeout(function () { location.reload() }, [1000, 4000, 10000][attempts])
    } catch (error) {}
  }, true)
  addEventListener('load', function () {
    try { if (!failed) sessionStorage.removeItem(key) } catch (error) {}
  })
})()`
