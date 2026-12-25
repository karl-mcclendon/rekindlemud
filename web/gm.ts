import { byId, element } from './dom'
import type { Action, State, Target } from './protocol'

const stats = ['Strength', 'Intelligence', 'Dexterity']

export function gmPalette(send: (action: Action) => void, state: () => State | undefined, signal: AbortSignal) {
  const open = byId('gm-open')
  const dialog = byId<HTMLDialogElement>('gm')
  const form = byId<HTMLFormElement>('gm-form')
  const input = byId<HTMLInputElement>('gm-input')
  const apply = form.querySelector('button')!
  const list = byId('gm-options')
  const hint = byId('gm-hint')
  let online: Target[] = []
  let selected = 0
  let action: Action | undefined

  function highlight(index: number) {
    if (!list.children.length) return
    selected = (index + list.children.length) % list.children.length
    for (const row of list.children) row.ariaSelected = String(row === list.children[selected])
    const option = list.children[selected]
    input.setAttribute('aria-activedescendant', option.id)
    option.scrollIntoView({ block: 'nearest' })
  }

  function suggest(prefix: string, text: string, choices: string[]) {
    for (const choice of choices) {
      if (!choice.replaceAll('"', '').toLowerCase().startsWith(text.replaceAll('"', '').toLowerCase())) continue
      const option = element('button', choice)
      option.type = 'button'
      option.tabIndex = -1
      option.role = 'option'
      option.id = 'gm-choice-' + list.childElementCount
      option.onclick = () => {
        input.value = prefix + choice + ' '
        input.focus()
        update()
      }
      list.append(option)
    }
    input.ariaExpanded = String(list.childElementCount > 0)
    hint.textContent = list.childElementCount ? '↑ ↓ Select   ·   Tab Complete   ·   Esc Cancel' : 'No matching choices.'
    highlight(0)
  }

  function update() {
    const current = state()
    if (!current) return
    apply.disabled = true
    action = undefined
    input.removeAttribute('aria-activedescendant')
    input.ariaExpanded = 'false'
    list.replaceChildren()
    const line = input.value.trimStart()
    const command = /^(set skill|set stat|add coins) +/i.exec(line)
    if (!command) return suggest('', line, ['set skill', 'set stat', 'add coins'])
    const rest = line.slice(command[0].length)
    const people = online.map(t => ({ id: t.id, label: 'p' + t.id === current.me ? 'self' : '"' + t.name + '"' }))
    const who = people.find(p => rest.toLowerCase().startsWith(p.label.toLowerCase() + ' '))
    if (!who) return suggest(command[0], rest, people.map(p => p.label).sort((a,b) => Number(b === 'self') - Number(a === 'self') || a.localeCompare(b)))
    const tail = rest.slice(who.label.length).trimStart()
    if (command[1].toLowerCase() === 'add coins') {
      const raw = tail.trim()
      const amount = Number(raw)
      hint.textContent = 'Coins to add · positive whole number'
      if (!/^\d{1,10}$/.test(raw) || amount < 1 || amount > 4294967295) return
      action = { type: 'addcoins', target: who.id, amount }
      apply.disabled = false
      hint.textContent = 'Enter to add  ·  ' + who.label + '  ·  +' + amount + (amount === 1 ? ' coin' : ' coins')
      return
    }
    const skill = command[1].toLowerCase() === 'set skill'
    const fields = skill ? Object.keys(current.skills) : stats
    const field = fields.find(f => tail.toLowerCase().startsWith(f.toLowerCase() + ' '))
    if (!field) return suggest(command[0] + who.label + ' ', tail, fields)
    const raw = tail.slice(field.length).trim()
    const value = Number(raw)
    hint.textContent = skill ? 'Skill level · 0.0–100.0' : 'Whole number · 1–100'
    if (!(skill ? /^\d{1,3}(\.\d)?$/ : /^\d{1,3}$/).test(raw) || value > 100 || (!skill && value < 1)) return
    action = { type: 'set', target: who.id, field, value }
    apply.disabled = false
    hint.textContent = 'Enter to apply  ·  ' + who.label + '  ·  ' + field + ' → ' + value
  }

  function show() {
    if (!state() || document.querySelector('dialog[open], #game[inert]')) return
    online = []
    input.value = ''
    dialog.showModal()
    input.focus()
    update()
    send({ type: 'targets' })
  }

  open.hidden = false
  open.addEventListener('click', show, { signal })
  window.addEventListener('keydown', event => {
    if (event.key !== 'F2' || event.repeat) return
    event.preventDefault()
    show()
  }, { signal })
  input.addEventListener('input', update, { signal })
  input.addEventListener('keydown', event => {
    if (!list.children.length || event.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      highlight(selected + (event.key === 'ArrowDown' ? 1 : -1))
    } else if ((event.key === 'Tab' && !event.shiftKey) || event.key === 'Enter') {
      event.preventDefault()
      list.querySelector<HTMLButtonElement>('[aria-selected=true]')?.click()
    }
  }, { signal })
  form.addEventListener('submit', event => {
    event.preventDefault()
    if (!action) return
    send(action)
    dialog.close()
  }, { signal })
  signal.addEventListener('abort', () => {
    open.hidden = true
    dialog.close()
    list.replaceChildren()
    input.value = hint.textContent = ''
  }, { once: true })
  return { targets(players: Target[]) { online = players; update() } }
}
