const dialog = document.querySelector('dialog')
const dismiss = document.querySelector('#dismiss')
const remove = document.querySelector('#remove-account')
const email = remove.querySelector('[type=email]')
const password = remove.querySelector('[type=password]')
const cancel = remove.querySelector('[type=button]')
const submit = remove.querySelector('[type=submit]')
const failure = remove.querySelector('output')
let selected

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

async function historyPage(query, before, signal) {
  const params = new URLSearchParams(query)
  if (before) params.set('before', before)
  const response = await fetch('/api/audit?' + params, { signal })
  if (response.status === 401 || response.status === 403) location.replace('/')
  if (!response.ok) throw new Error()
  const { events, more, actions } = await response.json()
  if (!signal.aborted) {
    const select = document.querySelector('#history select')
    const chosen = select.value
    select.replaceChildren(new Option('All actions', ''), ...actions.map(choice => new Option(choice, choice)))
    select.value = chosen
  }
  return { entries: events, next: more ? events.at(-1).id : null }
}

function renderEvent(row, entry) {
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

async function accountPage(query, after, signal) {
  const { accounts, more } = await post('admin/accounts', { ...query, after }, signal)
  return { entries: accounts, next: more ? accounts.at(-1).email : null }
}

function renderAccount(row, account) {
  for (const key of ['email', 'accountId', 'role', 'characters']) row.insertCell().textContent = account[key]
  const action = row.insertCell()
  if (account.self) {
    action.textContent = 'Your account'
    return
  }
  const review = document.createElement('button')
  review.textContent = 'Delete…'
  review.onclick = () => {
    selected = account
    const summary = document.createElement('small')
    summary.textContent = [account.accountId, account.role, account.characters + (account.characters === 1 ? ' character' : ' characters')].join(' · ')
    remove.querySelector('strong').replaceChildren(account.email, summary)
    dialog.showModal()
  }
  action.append(review)
}

function panel(id, noun, fetchPage, render) {
  const section = document.getElementById(id)
  const tab = document.getElementById(id + '-tab')
  const form = section.querySelector('form')
  const rows = section.querySelector('tbody')
  const status = section.querySelector('output')
  const [previous, next] = section.querySelectorAll('footer button')
  const cursors = []
  let query = Object.fromEntries(new FormData(form))
  let last
  let request

  function clear() {
    request?.abort()
    rows.replaceChildren()
    previous.disabled = next.disabled = true
    status.textContent = ''
  }

  async function load(message = '') {
    clear()
    if (section.hidden || document.hidden) return
    request = new AbortController()
    const { signal } = request
    status.textContent = message + 'Loading…'
    try {
      const page = await fetchPage(query, cursors.at(-1), signal)
      if (signal.aborted) return
      const count = page.entries.length
      if (!count && cursors.length) {
        cursors.pop()
        return load(message)
      }
      for (const entry of page.entries) render(rows.insertRow(), entry)
      last = page.next
      previous.disabled = !cursors.length
      next.disabled = !last
      status.textContent = message + (count ? 'Page ' + (cursors.length + 1) + ' · ' + count + ' ' + noun + (count === 1 ? '' : 's') : 'No matching ' + noun + 's.')
    } catch {
      if (!signal.aborted) status.textContent = message + 'Results unavailable. Search again to retry.'
    }
  }

  form.onsubmit = event => {
    event.preventDefault()
    cursors.length = 0
    query = Object.fromEntries(new FormData(form))
    load()
  }
  function reset() {
    form.reset()
    cursors.length = 0
    last = null
    query = Object.fromEntries(new FormData(form))
  }
  form.querySelector('[type=reset]').onclick = event => {
    event.preventDefault()
    reset()
    load()
  }
  previous.onclick = () => { cursors.pop(); load() }
  next.onclick = () => { cursors.push(last); load() }
  return { tab, section, clear, reset, load, status }
}

const history = panel('history', 'event', historyPage, renderEvent)
const accounts = panel('accounts', 'account', accountPage, renderAccount)
const panels = [history, accounts]
let active = history

function activate(panel) {
  if (active === panel) return
  active.clear()
  active.section.hidden = true
  active.tab.ariaSelected = 'false'
  active.tab.tabIndex = -1
  active = panel
  active.section.hidden = false
  active.tab.ariaSelected = 'true'
  active.tab.tabIndex = 0
  active.tab.focus()
  active.load()
}

for (const panel of panels) {
  panel.tab.onclick = () => activate(panel)
  panel.tab.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    if (event.key === 'Home') activate(history)
    else if (event.key === 'End') activate(accounts)
    else activate(panel === history ? accounts : history)
  }
}

function clearPrivateData() {
  dialog.close()
  active.clear()
  accounts.reset()
}

window.addEventListener('pagehide', clearPrivateData)
window.addEventListener('pageshow', () => active.load())
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) active.load()
  else if (dismiss.disabled) active.clear()
  else clearPrivateData()
})
setInterval(async () => {
  if (document.hidden) return
  try {
    const response = await fetch('/api/session')
    if (!response.ok || (await response.json()).role !== 'admin') {
      clearPrivateData()
      location.replace('/')
    }
  } catch {
    clearPrivateData()
    active.status.textContent = 'Session unavailable. Search again to retry.'
  }
}, 5000)

dismiss.onclick = cancel.onclick = () => dialog.close()
dialog.oncancel = event => { if (dismiss.disabled) event.preventDefault() }
dialog.onclose = () => {
  selected = null
  remove.reset()
  remove.querySelector('strong').replaceChildren()
  failure.textContent = ''
  submit.disabled = true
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
    dialog.close()
    history.reset()
    accounts.load('Deleted account ' + deleted + '. ')
  } catch (error) {
    failure.textContent = error.message
    password.focus()
  } finally {
    password.value = ''
    email.readOnly = password.readOnly = cancel.disabled = dismiss.disabled = false
  }
}
