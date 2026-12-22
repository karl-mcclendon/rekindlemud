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
      accounts.close()
      clear()
      location.replace('/')
    }
  } catch {
    accounts.close()
    clear()
    status.textContent = 'Session unavailable. Search again to retry.'
  }
}, 5000)

const accounts = document.querySelector('#accounts')
const heading = document.querySelector('#account-heading')
const dismiss = document.querySelector('#dismiss')
const lookup = document.querySelector('#lookup')
const find = document.querySelector('#find-account')
const search = find.querySelector('input')
const matches = document.querySelector('#matches')
const results = document.querySelector('#results')
const remove = document.querySelector('#remove-account')
const email = remove.querySelector('[type=email]')
const password = remove.querySelector('[type=password]')
const cancel = remove.querySelector('[type=button]')
const submit = remove.querySelector('[type=submit]')
const failure = remove.querySelector('output')
let selected
let lookupRequest

async function post(route, data, signal) {
  const response = await fetch('/api/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data), signal,
  })
  if (response.status === 401 || (route === 'admin/accounts' && response.status === 403)) location.replace('/')
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

function identity(account) {
  const detail = document.createElement('span')
  detail.textContent = account.email
  const summary = document.createElement('small')
  summary.textContent = [account.accountId, account.role, account.characters + (account.characters === 1 ? ' character' : ' characters')].join(' · ')
  detail.append(summary)
  return detail
}

function select(account) {
  selected = account
  heading.textContent = account ? 'Delete account?' : 'Accounts'
  lookup.hidden = !!account
  remove.hidden = !account
  remove.reset()
  failure.textContent = ''
  submit.disabled = true
  const target = remove.querySelector('strong')
  target.replaceChildren()
  if (account) target.append(identity(account))
  const field = account ? email : search
  if (accounts.open) field.focus()
}

document.querySelector('#manage').onclick = () => accounts.showModal()
dismiss.onclick = () => accounts.close()
accounts.oncancel = event => { if (dismiss.disabled) event.preventDefault() }
accounts.onclose = () => {
  lookupRequest?.abort()
  find.reset()
  matches.textContent = ''
  results.replaceChildren()
  select(null)
}
window.addEventListener('pagehide', () => accounts.close())
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !dismiss.disabled) accounts.close()
})
cancel.onclick = () => select(null)

find.onsubmit = async event => {
  event.preventDefault()
  lookupRequest?.abort()
  lookupRequest = new AbortController()
  const { signal } = lookupRequest
  results.replaceChildren()
  matches.textContent = 'Searching…'
  try {
    const data = await post('admin/accounts', { search: search.value }, signal)
    if (signal.aborted) return
    matches.textContent = data.more ? 'First 20 matches. Refine your search to see others.' :
      data.accounts.length ? 'Select an account to review before deletion.' : 'No matching accounts.'
    for (const account of data.accounts) {
      const row = document.createElement('div')
      const review = document.createElement('button')
      review.textContent = account.self ? 'Your account' : 'Delete…'
      review.disabled = account.self
      review.onclick = () => select(account)
      row.append(identity(account), review)
      results.append(row)
    }
  } catch (error) {
    if (!signal.aborted) matches.textContent = error.message
  }
}

remove.oninput = () => {
  failure.textContent = ''
  submit.disabled = dismiss.disabled || email.value.trim().toLowerCase() !== selected.email || !password.value
}
remove.onsubmit = async event => {
  event.preventDefault()
  if (!selected || submit.disabled) return
  submit.disabled = cancel.disabled = dismiss.disabled = true
  email.readOnly = password.readOnly = true
  try {
    const { deleted } = await post('account/delete', {
      accountId: selected.accountId, email: email.value, password: password.value, asAdmin: true,
    }, AbortSignal.timeout(14000))
    select(null)
    results.replaceChildren()
    matches.textContent = 'Deleted account ' + deleted + '.'
    form.reset()
  } catch (error) {
    failure.textContent = error.message
    password.focus()
  } finally {
    password.value = ''
    email.readOnly = password.readOnly = cancel.disabled = dismiss.disabled = false
  }
}
