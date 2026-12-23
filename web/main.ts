import { bindDialogs, byId, element, icon, message, notice } from './dom'
import { soundControls, chime } from './audio'
import { dyes, garments, hairColors, palette } from './clothing'
import { gpuMessage, prepareGPU } from './gpu'
import type { Appearance, Session } from './protocol'
import { roster } from './roster'

const gate = byId('gate')
const game = byId('game')
const portal = byId('portal')
const entering = byId('entering')
const characters = byId('roster')
const creation = byId('creation')
const auth = byId('auth')
const create = byId<HTMLFormElement>('new-character')
const enter = byId<HTMLButtonElement>('enter')
const name = byId<HTMLInputElement>('name')
const status = byId('status')
const alpha = byId<HTMLDialogElement>('alpha')
const switchCharacter = byId<HTMLButtonElement>('switch-character')
const back = byId<HTMLButtonElement>('cancel-creation')
const disconnectedCharacters = byId('disconnected-characters')
const retry = byId('retry')
const defaults: Required<Appearance> = {
  figure: 0, skin: 1, style: 0, hair: 0, facialHair: 0, glasses: 0,
  hood: false, cloak: 0, shirt: 0, pants: 0, boots: 0,
}
const look = { ...defaults }

type Target = number | 'create'
type Entry = { accountId: string; slot: number; target: Target }

let account: Pick<Session, 'accountId' | 'email'> | undefined
let selected = 0
let active: number | undefined
let acknowledged = false
let selection: ReturnType<typeof roster> | undefined
let portrait: Awaited<ReturnType<typeof import('./figures').preview>> | undefined
let connection: Awaited<ReturnType<typeof import('./game').start>> | undefined
let changing = false
const failedImports = new WeakSet<Error>()
window.addEventListener('vite:preloadError', event => failedImports.add(event.payload))

function showError(id: string, text: string) {
  const error = byId(id + '-error')
  error.textContent = text
  error.hidden = !text
}

function authForm(route: 'login' | 'register', previousEmail?: HTMLInputElement) {
  const template = byId<HTMLTemplateElement>(route + '-template')
  const content = document.importNode(template.content, true)
  const form = content.querySelector('form')!
  const email = form.querySelector<HTMLInputElement>('[name=email]')!
  const password = form.querySelector<HTMLInputElement>('[name=password]')!
  const repeat = form.querySelector<HTMLInputElement>('[name=confirm]')
  const reveal = form.querySelector<HTMLButtonElement>('#reveal')!
  if (previousEmail?.value && !previousEmail.matches(':autofill')) email.value = previousEmail.value
  if (route === 'register') form.querySelector('#alpha-copy')!.textContent = byId('alpha-description').textContent

  reveal.onclick = () => {
    const visible = password.type === 'password'
    password.type = visible ? 'text' : 'password'
    if (repeat) repeat.type = password.type
    reveal.ariaLabel = visible ? 'Hide password' : 'Show password'
    reveal.querySelector('use')!.setAttribute('href', visible ? '#eye-off' : '#eye')
  }
  form.onsubmit = event => {
    event.preventDefault()
    if (repeat && password.value !== repeat.value) {
      showError('auth', 'The passwords do not match.')
      repeat.focus()
      return
    }
    showError('auth', '')
    void transition(route, { email: email.value.trim(), password: password.value })
  }
  content.querySelector<HTMLButtonElement>('#mode')!.onclick = () => {
    authForm(route === 'login' ? 'register' : 'login', email)
  }
  auth.replaceChildren(content)
  if (previousEmail) email.focus()
}

function online(available: boolean) {
  status.classList.toggle('online', available)
  status.querySelector('span')!.textContent = available ? 'World online' : 'World offline'
}

class RequestError extends Error {
  constructor(text: string, readonly status: number, readonly code?: string) {
    super(text)
  }
}

class Unavailable extends Error {}

async function api(route: string, data?: object): Promise<Session> {
  const response = await fetch('/api/' + route, {
    method: data ? 'POST' : 'GET',
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: data && JSON.stringify(data),
    cache: 'no-store',
    signal: AbortSignal.timeout(14000),
  }).catch(() => undefined)
  if (!response || [502, 503, 504].includes(response.status) || !response.headers.get('content-type')?.includes('application/json')) {
    online(false)
    throw new Unavailable('The server is unreachable. Check your connection and try again.')
  }
  online(true)
  const result = await response.json()
  if (!response.ok) throw new RequestError(result.error || 'Unable to complete your request.', response.status, result.code)
  return result
}

async function customize(figures: typeof import('./figures')) {
  const full = byId<HTMLInputElement>('full-figure')
  const hood = byId<HTMLInputElement>('hood')
  const hint = byId('preview-hint')
  full.checked = true
  byId('camera').onchange = () => portrait?.setPortrait(!full.checked)
  byId('turn-left').onclick = () => portrait?.turn(-1)
  byId('turn-right').onclick = () => portrait?.turn(1)

  function options(key: Exclude<keyof typeof look, 'hood'>, values: readonly (string | { name: string; color: string; id?: number })[]) {
    const group = byId(key)
    const current = element('span')
    current.ariaHidden = 'true'
    group.replaceChildren()
    values.forEach((value, position) => {
      const index = typeof value === 'string' ? position : value.id ?? position
      const label = element('label')
      const choice = element('input')
      const title = typeof value === 'string' ? value : value.name
      choice.type = 'radio'
      choice.name = key
      choice.value = String(index)
      choice.ariaLabel = title
      choice.checked = index === look[key]
      if (choice.checked) current.textContent = title
      if (key === 'figure') label.append(icon('figure-' + (index + 1)))
      else if (typeof value === 'string') label.textContent = title
      else {
        label.title = title
        label.style.setProperty('--dye', value.color)
      }
      choice.onchange = () => {
        look[key] = index
        current.textContent = title
        if (!full.checked && key in dyes) {
          full.checked = true
          portrait?.setPortrait(false)
        }
        portrait?.set(look)
      }
      label.append(choice)
      group.append(label)
    })
    if (key === 'hair' || key in dyes) group.append(current)
  }

  options('figure', ['Figure 1', 'Figure 2'])
  options('skin', ['Fair', 'Light', 'Medium', 'Brown', 'Deep'].map((name, i) => ({ name, color: figures.skins[i] })))
  options('style', figures.styles)
  options('hair', hairColors)
  options('facialHair', figures.facialStyles)
  options('glasses', ['None', 'Iron', 'Brass'])
  for (const slot of garments) options(slot, palette.map(dye => ({ ...dye, id: dye.ids[slot] })))

  function updateHood() {
    look.hood = hood.checked
    hint.textContent = look.hood ? 'Lower the hood to see hair.' : 'Drag to rotate'
    portrait?.set(look)
  }
  hood.checked = look.hood
  hood.onchange = updateHood
  updateHood()
  portrait = await figures.preview(byId('preview'), look)
  if (!full.checked) portrait.setPortrait(true)
}

function disconnect(code: number) {
  entering.hidden = true
  disconnectedCharacters.hidden = code === 4001 || !account
  byId('notice').textContent =
    code === 4000
      ? 'Cannot load the world'
      : code === 4009
        ? 'Open in another tab'
        : code === 4001
          ? 'Session ended'
          : 'Connection lost'
  byId('reason').textContent =
    code === 4000
      ? 'Check WebGPU support and try again.'
      : code === 4009
        ? 'Reconnect to play in this tab.'
        : code === 4001
          ? 'Sign in again to return to RekindleMUD.'
          : 'The connection to the server was interrupted.'
  retry.querySelector('span')!.textContent = code === 4001 ? 'Sign in' : 'Reconnect'
  retry.onclick = () => void transition('session', undefined, { target: active })
  if (!notice.open) notice.showModal()
}

function show(view: HTMLElement) {
  portrait?.dispose()
  portrait = undefined
  selection?.dispose()
  selection = undefined
  connection?.dispose()
  connection = undefined
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close()
  game.hidden = true
  gate.hidden = false
  for (const screen of [auth, characters, creation, entering]) screen.hidden = screen !== view
  portal.hidden = view !== auth && view !== entering
  gate.classList.toggle('creating', view === creation)
  gate.classList.toggle('choosing', view === characters)
  window.scrollTo(0, 0)
}

function signIn() {
  account = undefined
  active = undefined
  selected = 0
  acknowledged = false
  if (!auth.isConnected) entering.after(auth)
  show(auth)
  authForm('login')
  name.value = ''
}

function deleteAccount(accountId: string, email: string) {
  if (changing) return
  const template = byId<HTMLTemplateElement>('delete-account-template')
  document.body.append(document.importNode(template.content, true))
  const dialog = byId<HTMLDialogElement>('delete-account')
  const form = dialog.querySelector('form')!
  const confirm = byId<HTMLInputElement>('confirm-email')
  const password = byId<HTMLInputElement>('confirm-password')
  const cancel = dialog.querySelector<HTMLButtonElement>('.quiet')!
  const remove = dialog.querySelector<HTMLButtonElement>('.primary')!
  dialog.querySelector('bdi')!.textContent = email
  dialog.onclose = () => dialog.remove()
  dialog.oncancel = event => { if (changing) event.preventDefault() }
  cancel.onclick = () => dialog.close()
  form.oninput = () => {
    showError('account', '')
    remove.disabled = changing || confirm.value.trim().toLowerCase() !== email || !password.value
  }
  form.onsubmit = async event => {
    event.preventDefault()
    if (changing || remove.disabled) return
    setBusy(true)
    remove.disabled = cancel.disabled = true
    confirm.readOnly = password.readOnly = true
    try {
      await api('account/delete', { accountId, email: confirm.value, password: password.value, asAdmin: false })
      signIn()
      const result = element('p', 'Your account has been deleted.')
      result.role = 'status'
      auth.prepend(result)
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) {
        signIn()
        showError('auth', error.message)
      } else {
        showError('account', message(error))
        cancel.disabled = confirm.readOnly = password.readOnly = false
        password.focus()
      }
    } finally {
      password.value = ''
      setBusy(false)
    }
  }
  dialog.showModal()
}

function prepareAccount(session: Session) {
  auth.remove()
  if (account?.accountId !== session.accountId) {
    selected = Math.max(0, session.characters.findIndex(character => character !== null))
    acknowledged = false
  }
  account = { accountId: session.accountId, email: session.email }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-delete-account]')) {
    button.onclick = () => deleteAccount(session.accountId!, session.email!)
  }
  byId('admin-link').hidden = session.role !== 'admin'
  for (const copy of document.querySelectorAll<HTMLButtonElement>('.account-copy')) {
    const id = session.accountId!
    const feedback = copy.querySelector('span')!
    copy.hidden = false
    copy.querySelector('code')!.textContent = id
    feedback.textContent = 'Copy'
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(id)
        feedback.textContent = 'Copied'
      } catch {
        feedback.textContent = 'Select ID'
      }
      setTimeout(() => { feedback.textContent = 'Copy' }, 1800)
    }
  }
}

function choose(session: Session, error = '') {
  if (!session.email) return signIn()
  prepareAccount(session)
  active = undefined
  show(characters)
  showError('roster', error)
  selection = roster(session.characters, selected, {
    create(slot) {
      void transition('session', undefined, { slot, target: 'create' })
    },
    enter(slot) {
      void transition('session', undefined, { slot, target: session.characters[slot]!.id })
    },
    remove(slot) {
      const { id, name } = session.characters[slot]!
      void transition('character/delete', { slot, id, name }, { slot })
    },
  })
}

async function enterWorld(session: Session, id: number) {
  active = id
  show(entering)
  entering.textContent = 'Loading game…'
  const world = await import('./game')
  if (!acknowledged) {
    entering.hidden = true
    alpha.showModal()
    await new Promise<void>(resolve => alpha.addEventListener('close', () => resolve(), { once: true }))
    acknowledged = true
  }
  entering.textContent = 'Loading map…'
  entering.hidden = false
  connection = await world.start({ world: session.world, character: id, gm: session.characters[4]?.id === id }, {
    disconnected: disconnect,
    loading(name) { entering.textContent = `Entering ${name}…` },
    ready() {
      entering.hidden = gate.hidden = true
      chime()
    },
  })
}

async function display(session: Session, target?: Target) {
  if (!session.email || target === undefined) return choose(session)
  const character = session.characters[selected]
  if (session.accountId !== account?.accountId || (target === 'create' ? character !== null : character?.id !== target)) {
    return choose(session, 'This slot has changed. Choose a character slot again.')
  }
  if (target !== 'create') return enterWorld(session, target)
  const figures = await import('./figures')
  show(creation)
  Object.assign(look, defaults)
  name.value = ''
  name.focus()
  await customize(figures)
}

function setBusy(busy: boolean) {
  changing = busy
  for (const button of auth.querySelectorAll('button')) button.disabled = busy
  for (const button of [enter, back, switchCharacter]) button.disabled = busy
  for (const button of characters.querySelectorAll<HTMLButtonElement>('.delete')) button.disabled = busy
}

async function refreshGame(entry: Entry) {
  show(entering)
  entering.textContent = 'Checking for game updates…'
  const deadline = AbortSignal.timeout(30000)
  while (!deadline.aborted) {
    const response = await fetch('/healthz', {
      cache: 'no-store', signal: AbortSignal.any([deadline, AbortSignal.timeout(3000)]),
    }).catch(() => undefined)
    if (response?.ok) {
      history.replaceState({ entry }, '')
      location.reload()
      return true
    }
    online(false)
    entering.textContent = 'World temporarily offline. Retrying…'
    await new Promise(resolve => setTimeout(resolve, 2000))
  }
  unavailableGame(entry, 'World unavailable')
  return false
}

function unavailableGame(entry: Entry, title: string) {
  show(entering)
  disconnect(4000)
  byId('notice').textContent = title
  byId('reason').textContent = 'The game may be updating. Wait a moment, then reload.'
  retry.querySelector('span')!.textContent = 'Reload game'
  retry.onclick = () => void refreshGame(entry)
}

async function transition(route: string, data?: object, entry: Partial<Entry> = {}) {
  if (changing) return
  const { slot = selected, accountId: resumeAccountId } = entry
  let { target } = entry
  selected = slot
  setBusy(true)
  const label = creation.hidden ? auth.querySelector('button[type=submit] span') : enter.querySelector('span')
  const original = label?.textContent ?? ''
  let navigating = false
  const pending = window.setTimeout(() => {
    if (label) label.textContent = 'Connecting…'
  }, 200)
  try {
    for (const id of ['character', 'roster']) showError(id, '')
    const session = await api(route, data)
    if (route === 'login' || route === 'register') {
      auth.replaceChildren()
      entering.hidden = false
      location.replace('/')
      navigating = true
      return
    }
    if (route === 'character') target = session.characters[slot]!.id
    if (resumeAccountId) {
      if (!session.email || resumeAccountId !== session.accountId) return choose(session)
      prepareAccount(session)
      selected = slot
    }
    await display(session, target)
  } catch (error) {
    const unavailable = route === 'session' && error instanceof Unavailable
    const failedImport = error instanceof Error && failedImports.has(error)
    const accountId = resumeAccountId ?? account?.accountId
    if ((unavailable || failedImport) && accountId && target !== undefined) {
      const attempt: Entry = { accountId, slot, target }
      if (resumeAccountId) unavailableGame(attempt, failedImport ? 'Game files unavailable' : 'World unavailable')
      else navigating = await refreshGame(attempt)
      return
    }
    if (error instanceof RequestError && error.code === 'slot_changed') {
      try {
        choose(await api('session'), error.message)
        return
      } catch (failure) {
        error = failure
      }
    }
    if (error instanceof RequestError && error.status === 401 && account) {
      signIn()
      showError('auth', error.message)
    } else if (notice.open || !game.hidden || active !== undefined) {
      disconnect(4000)
      byId('reason').textContent = message(error)
      retry.querySelector('span')!.textContent = 'Retry'
    } else if (!characters.hidden) {
      showError('roster', message(error))
    } else if (!creation.hidden) {
      showError('character', message(error))
      name.focus()
    } else {
      if (auth.hidden) signIn()
      showError('auth', message(error))
    }
  } finally {
    clearTimeout(pending)
    if (label) label.textContent = original
    setBusy(navigating)
  }
}

name.oninput = () => showError('character', '')
create.onsubmit = (event) => {
  event.preventDefault()
  void transition('character', { slot: selected, email: account?.email, name: name.value.trim(), ...look })
}
back.onclick = () => void transition('session')
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.isComposing && !creation.hidden && !document.querySelector('dialog[open]')) {
    back.click()
  }
})
switchCharacter.hidden = false
switchCharacter.onclick = () => {
  if (changing || active === undefined) return
  connection?.dispose()
  connection = undefined
  void transition('leave', { id: active })
}
disconnectedCharacters.onclick = () => void transition('session')
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-logout]')) {
  button.onclick = () => void transition('logout', {})
}
bindDialogs()
alpha.oncancel = notice.oncancel = (event) => event.preventDefault()

function deviceLost() {
  connection?.dispose()
  portrait?.dispose()
  connection = portrait = undefined
  disconnect(4000)
  byId('reason').textContent = 'WebGPU device lost. Reconnect to resume.'
}

async function boot() {
  try {
    await prepareGPU()
  } catch (error) {
    signIn()
    showError('auth', gpuMessage(error, 'WebGPU could not start. Reload the page and try again.'))
    status.querySelector('span')!.textContent = 'WebGPU unavailable'
    for (const field of auth.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')) field.disabled = true
    return
  }
  const resume = history.state?.entry
  if (resume) history.replaceState(null, '')
  await transition('session', undefined, resume)
}

byId('preview').addEventListener('gpulost', deviceLost)
byId('world').addEventListener('gpulost', deviceLost)
soundControls()
void boot()
