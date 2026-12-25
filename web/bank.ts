import './bank.css'
import { goods, illustration, lotName } from './crafting'
import { byId, element } from './dom'
import { base, details, packed } from './items'
import type { Action, BankBox, BankTransfer, Lot, State } from './protocol'

type Source = { lot: Lot; slot?: number; button: HTMLButtonElement }
type Destination = 'pack' | number

export function banking(send: (action: Action) => void, signal: AbortSignal) {
  const panel = byId<HTMLDialogElement>('bank')
  const pack = byId('bank-pack')
  const slots = byId('bank-box')
  const info = byId('bank-info')
  const hint = byId('bank-hint')
  const form = byId<HTMLFormElement>('bank-quantity')
  const amount = byId<HTMLInputElement>('bank-count')
  const deposit = byId<HTMLButtonElement>('bank-deposit')
  const withdraw = byId<HTMLButtonElement>('bank-withdraw')
  const confirm = byId<HTMLButtonElement>('bank-confirm')
  let state: State
  let box: BankBox | null = null
  let selected: Source | undefined
  let pending: BankTransfer | undefined
  let busy = false
  let dragging = false

  function reset() {
    selected?.button.removeAttribute('aria-pressed')
    selected = undefined
    dragging = false
    pending = undefined
    form.hidden = true
    hint.hidden = false
    panel.querySelector('.over')?.classList.remove('over')
  }

  function cancel() {
    const button = pending?.op === 'coins'
      ? pending.deposit ? deposit : withdraw
      : selected?.button
    reset()
    info.textContent = ''
    button?.focus()
  }

  function commit(action: BankTransfer) {
    if (!box || busy) return
    busy = true
    reset()
    send({ type: 'bank', revision: box.revision, action })
  }

  function prompt(action: BankTransfer, label: string) {
    if (!box || busy || !action.count) return
    if (action.op === 'coins') {
      reset()
      info.textContent = ''
    }
    pending = action
    hint.hidden = true
    form.hidden = false
    byId('bank-label').textContent = label
    confirm.textContent = action.op === 'coins' ? action.deposit ? 'Deposit' : 'Withdraw' : 'Move'
    amount.max = String(action.count)
    amount.value = '1'
    amount.select()
  }

  function transfer(source: Source, split: boolean, destination?: Destination) {
    if (busy || pending) return
    const { slot, lot } = source
    const count = lot.count
    let action: BankTransfer
    if (slot === undefined) {
      if (destination === 'pack') return cancel()
      action = { op: 'deposit', item: lot.key, count, to: destination }
    } else if (typeof destination === 'number') {
      if (destination === slot) return cancel()
      action = { op: 'move', from: slot, to: destination, count }
    } else {
      action = { op: 'withdraw', from: slot, count }
    }
    if (split && count > 1) prompt(action, lotName(lot) + ' × ' + count)
    else commit(action)
  }

  function select(source: Source) {
    reset()
    selected = source
    source.button.setAttribute('aria-pressed', 'true')
    info.textContent = lotName(source.lot) + ' · Choose a destination or press Esc to cancel'
  }

  function cell(lot: Lot | null, index: number, inBox: boolean) {
    const button = element('button')
    const slot = inBox ? index : undefined
    button.dataset.index = String(index)
    const label = inBox ? 'Slot ' + (index + 1) + ' · ' : ''
    const target = inBox ? index : 'pack'
    button.onclick = event => {
      if (selected && !pending && selected.button !== button) transfer(selected, event.shiftKey, target)
    }
    if (!lot) {
      button.ariaLabel = label + 'Empty'
      return button
    }
    const name = lotName(lot)
    const description = [name, details(lot), lot.count > 1 ? '× ' + lot.count : ''].filter(Boolean).join(' · ')
    const source = { slot, lot, button }
    button.dataset.item = base(lot.key)
    button.ariaLabel = label + description
    button.draggable = true
    button.append(illustration(base(lot.key)))
    if (lot.count > 1) button.append(element('b', String(lot.count)))
    if (lot.condition) {
      const wear = element('small', lot.condition.current + '/' + lot.condition.max)
      if (!lot.condition.current) wear.className = 'broken'
      button.append(wear)
    }
    button.onfocus = button.onmouseenter = () => {
      if (!selected && !pending && !busy) info.textContent = description
    }
    button.ondblclick = event => transfer(source, event.shiftKey)
    button.onkeydown = event => {
      if (event.repeat || pending || busy) return
      if (event.key === ' ' && !selected) {
        event.preventDefault()
        select(source)
      } else if (event.key === 'Enter' && !selected) {
        event.preventDefault()
        transfer(source, event.shiftKey)
      }
    }
    button.ondragstart = e => {
      if (busy || pending || !e.dataTransfer) return e.preventDefault()
      select(source)
      dragging = true
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', name)
    }
    button.ondragend = () => {
      if (dragging) cancel()
    }
    return button
  }

  for (const grid of [pack, slots]) {
    grid.ondragover = event => {
      if (!dragging) return
      const target = grid === pack ? pack : (event.target as Element).closest('button')
      panel.querySelector('.over')?.classList.remove('over')
      if (!target) return
      event.preventDefault()
      target.classList.add('over')
    }
    grid.ondrop = event => {
      event.preventDefault()
      const button = (event.target as Element).closest('button')
      if (!selected || !dragging || (grid === slots && !button)) return
      dragging = false
      panel.querySelector('.over')?.classList.remove('over')
      transfer(selected, event.shiftKey, grid === pack ? 'pack' : Number(button!.dataset.index))
    }
    grid.onkeydown = event => {
      const button = (event.target as Element).closest('button')
      if (!button || pending) return
      const offsets: Record<string, number> = { ArrowUp: -5, ArrowDown: 5, ArrowLeft: -1, ArrowRight: 1 }
      if (Object.hasOwn(offsets, event.key)) {
        event.preventDefault()
        const next = grid.children[Number(button.dataset.index) + offsets[event.key]]
        if (next instanceof HTMLButtonElement) next.focus()
      }
    }
  }

  function draw() {
    if (!box) return
    const focus = document.activeElement
    const grid = focus?.parentElement
    const index = focus instanceof HTMLButtonElement ? Number(focus.dataset.index) : -1
    const items = packed(state, Object.keys(goods))
    pack.replaceChildren(...items.map((lot, i) => cell(lot, i, false)))
    if (!items.length) pack.append(element('span', 'Backpack empty'))
    slots.replaceChildren(...box.slots.map((lot, i) => cell(lot, i, true)))
    byId('bank-space').textContent = box.slots.filter(Boolean).length + ' / 25'
    byId('bank-purse').textContent = state.coins.toLocaleString() + ' coins'
    byId('bank-balance').textContent = box.coins.toLocaleString() + ' coins'
    deposit.disabled = !state.coins
    withdraw.disabled = !box.coins
    if (grid === slots || grid === pack) {
      const next = grid.children[Math.min(index, grid.children.length - 1)]
      if (next instanceof HTMLButtonElement) next.focus()
      else slots.querySelector('button')?.focus()
    }
  }

  deposit.onclick = () => prompt({ op: 'coins', deposit: true, count: state.coins }, 'Coins in purse')
  withdraw.onclick = () => {
    if (box) prompt({ op: 'coins', deposit: false, count: box.coins }, 'Coins in bank')
  }
  byId('bank-all').onclick = () => { if (pending) commit(pending) }
  byId('bank-cancel').onclick = cancel
  form.onsubmit = event => {
    event.preventDefault()
    if (pending) commit({ ...pending, count: amount.valueAsNumber })
  }
  panel.oncancel = event => {
    if (pending || selected) {
      event.preventDefault()
      cancel()
    }
  }
  panel.onclose = () => {
    if (box) send({ type: 'closebank' })
    box = null
    reset()
  }
  signal.addEventListener('abort', () => {
    box = null
    reset()
    panel.close()
    slots.replaceChildren()
    pack.replaceChildren()
  }, { once: true })

  return {
    update(next: State) {
      state = next
      if (box && !busy) {
        reset()
        draw()
      }
    },
    receive(next: BankBox | null, error?: string) {
      if (busy && !panel.open) {
        busy = false
        return
      }
      busy = false
      reset()
      box = next
      if (!box) return panel.close()
      info.textContent = ''
      draw()
      if (!panel.open) panel.showModal()
      if (error) info.textContent = error
    },
  }
}
