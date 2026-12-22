import './roster.css'
import { byId, element, icon } from './dom'
import type { RosterCharacter, Session } from './protocol'

type Actions = {
  create(slot: number): void
  enter(slot: number): void
  remove(slot: number): void
}

export function roster(characters: Session['characters'], focus: number, actions: Actions) {
  const controller = new AbortController()
  const { signal } = controller
  const slots = byId('slots')
  const dialog = byId<HTMLDialogElement>('delete-character')
  const field = byId<HTMLInputElement>('delete-name')
  const cancel = byId('keep-character')
  const confirm = byId<HTMLButtonElement>('confirm-delete')
  const previews: { actor: RosterCharacter; canvas: HTMLCanvasElement }[] = []
  const buttons: HTMLButtonElement[] = []
  let target = -1

  function ask(slot: number, actor: RosterCharacter) {
    target = slot
    byId('delete-slot').textContent = String(slot + 1)
    byId('target-name').textContent = actor.name
    confirm.disabled = true
    field.value = ''
    dialog.showModal()
  }

  const matches = () => field.value.trim() === characters[target]?.name
  field.addEventListener('input', () => { confirm.disabled = !matches() }, { signal })
  cancel.addEventListener('click', () => dialog.close(), { signal })
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return
    const last = confirm.disabled ? cancel : confirm
    if (event.target !== (event.shiftKey ? field : last)) return
    event.preventDefault()
    if (event.shiftKey) last.focus()
    else field.focus()
  }, { signal })
  confirm.addEventListener('click', () => {
    if (!dialog.open || !matches()) return
    confirm.disabled = true
    dialog.close()
    actions.remove(target)
  }, { signal })

  const entries = characters.map((actor, slot) => {
    const entry = element('div')
    entry.className = actor ? 'slot' : 'slot empty'
    const gm = slot === 4
    const number = element('span', gm ? 'Game Master' : 'Slot ' + (slot + 1))
    number.className = 'slot-number'
    number.id = 'slot-' + slot
    entry.role = 'group'
    entry.setAttribute('aria-labelledby', number.id)
    const stage = element('div')
    stage.className = 'slot-stage'
    stage.ariaHidden = 'true'
    const name = element('bdi', actor ? (gm ? '[GM] ' : '') + actor.name : 'Empty')
    const controls = element('div')
    controls.className = 'slot-controls'
    const choose = element('button', actor ? 'Enter world' : 'Create character')
    choose.className = 'choose'
    choose.ariaLabel = actor ? 'Enter world as ' + name.textContent : 'Create character in slot ' + (slot + 1)
    choose.onclick = () => actor ? actions.enter(slot) : actions.create(slot)
    buttons.push(choose)
    controls.append(choose)
    if (actor) {
      const canvas = element('canvas')
      stage.append(canvas)
      previews.push({ actor, canvas })
      const remove = element('button', 'Delete')
      remove.className = 'delete'
      remove.prepend(icon('trash'))
      remove.ariaLabel = 'Delete ' + actor.name
      remove.setAttribute('aria-haspopup', 'dialog')
      remove.onclick = () => ask(slot, actor)
      controls.append(remove)
    }
    entry.append(number, stage, name, controls)
    entry.onkeydown = event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
      const last = buttons.length - 1
      const next = event.key === 'ArrowLeft' ? slot - 1 : event.key === 'ArrowRight' ? slot + 1
        : event.key === 'Home' ? 0 : event.key === 'End' ? last : undefined
      if (next === undefined) return
      event.preventDefault()
      buttons[(next + buttons.length) % buttons.length].focus()
    }
    return entry
  })
  slots.replaceChildren(...entries)
  buttons[focus]?.focus({ preventScroll: true })

  async function draw() {
    slots.ariaBusy = 'true'
    try {
      const { renderRoster } = await import('./figures')
      if (!signal.aborted) await renderRoster(previews, signal)
    } catch {
      const error = byId('roster-error')
      if (!signal.aborted && error.hidden) {
        error.textContent = 'Character previews are unavailable.'
        error.hidden = false
      }
    } finally {
      if (!signal.aborted) slots.ariaBusy = 'false'
    }
  }
  if (previews.length) void draw()
  return {
    dispose() {
      controller.abort()
      if (dialog.open) dialog.close()
      field.value = ''
      slots.replaceChildren()
      slots.ariaBusy = 'false'
    },
  }
}
