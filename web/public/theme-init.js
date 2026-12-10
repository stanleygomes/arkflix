(function () {
  var key = 'arkflix-theme'
  var root = document.documentElement
  var saved = null
  try { saved = localStorage.getItem(key) } catch (e) {}
  var dark = saved ? saved === 'dark' : (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
  root.setAttribute('data-theme', dark ? 'dark' : 'light')
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', dark ? '#1C1B18' : '#FFFFFF')
})()
