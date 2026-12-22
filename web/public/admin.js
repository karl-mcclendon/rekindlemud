const form = document.querySelector('form')
const rows = document.querySelector('tbody')
const status = document.querySelector('output')
const actions = form.querySelector('select')
const older = document.querySelector('#older')
const newer = document.querySelector('#newer')
let query = new URLSearchParams()
let cursors = []
let last
let request

function render(entry) {
  const row = rows.insertRow()
  const stamp = new Date(entry.time * 1000).toISOString()
  const time = row.insertCell()
  time.textContent = stamp.slice(0, 10)
  const clock = document.createElement('small')
  clock.textContent = stamp.slice(11, 19)
  time.append(clock)
  for (const identity of [entry.actor, entry.target]) {
    const cell = row.insertCell()
    const [id, character] = identity.split(' · ')
    cell.textContent = character ?? id
    if (character || (identity === entry.actor && entry.run)) {
      const detail = document.createElement('small')
      detail.textContent = character ? id : 'Run ' + entry.run
      cell.append(detail)
    }
  }
  for (const key of ['action', 'previous', 'result', 'outcome']) row.insertCell().textContent = entry[key]
}

function clear() {
  request?.abort()
  rows.replaceChildren()
  newer.disabled = older.disabled = true
  status.textContent = ''
}

async function load() {
  clear()
  request = new AbortController()
  const { signal } = request
  status.textContent = 'Loading history…'
  const params = new URLSearchParams(query)
  if (cursors.length) params.set('before', cursors.at(-1))
  try {
    const response = await fetch('/api/audit?' + params, { signal })
    if (response.status === 401 || response.status === 403) return location.replace('/')
    if (!response.ok) throw new Error()
    const { events, more, actions: choices } = await response.json()
    if (signal.aborted) return
    const chosen = actions.value
    actions.replaceChildren(new Option('All actions', ''), ...choices.map(choice => new Option(choice, choice)))
    actions.value = chosen
    for (const event of events) render(event)
    last = events.at(-1)?.id
    newer.disabled = !cursors.length
    older.disabled = !more
    status.textContent = events.length ? 'Page ' + (cursors.length + 1) + ' · ' + events.length + (events.length === 1 ? ' event' : ' events') : 'No matching events.'
  } catch {
    if (!signal.aborted) status.textContent = 'History unavailable. Search again to retry.'
  }
}

form.onsubmit = event => {
  event.preventDefault()
  cursors = []
  query = new URLSearchParams(new FormData(form))
  load()
}
form.onreset = () => queueMicrotask(() => form.requestSubmit())
older.onclick = () => { cursors.push(last); load() }
newer.onclick = () => { cursors.pop(); load() }
window.addEventListener('pagehide', clear)
window.addEventListener('pageshow', load)
document.addEventListener('visibilitychange', () => document.hidden ? clear() : load())
setInterval(async () => {
  if (document.hidden) return
  try {
    const response = await fetch('/api/session')
    if (!response.ok || (await response.json()).role !== 'admin') {
      clear()
      location.replace('/')
    }
  } catch {
    clear()
    status.textContent = 'Session unavailable. Search again to retry.'
  }
}, 5000)
