import './wardrobe.css'
import { clothingId, dyes, garments } from './clothing'
import { byId, element } from './dom'
import { gearIds, preview } from './figures'
import { crafting, distance, goods, illustration } from './crafting'
import type { Point } from './actors'
import type { Station } from './stations'
import type { Action, Actor, Inventory, State } from './protocol'
import { hasDoor, inside, type WorldMap } from './world'

type Send = (action: Action) => void

function transfer(world: WorldMap, send: Send, signal: AbortSignal) {
  const form = byId<HTMLFormElement>('transfer')
  const stack = byId<HTMLSelectElement>('transfer-item')
  const quantity = byId<HTMLInputElement>('transfer-count')
  const recipient = byId<HTMLSelectElement>('transfer-to')
  const confirm = byId<HTMLButtonElement>('confirm-transfer')
  const give = byId<HTMLButtonElement>('give-item')
  const drop = byId<HTMLButtonElement>('drop-item')
  const rooms = world.objects.filter(o => hasDoor(o.kind))
  const room = (actor: Actor) => rooms.find(building => inside(building, actor))
  let state: State
  let previous: Inventory | undefined
  let nearby: string | undefined
  let giving = false

  function limits() {
    quantity.max = String(state.inventory[stack.value] ?? 0)
    confirm.disabled = !stack.value || (giving && !recipient.value)
  }

  function refresh(changed: boolean) {
    if (changed) {
      const selected = stack.value
      const items = Object.keys(goods).filter(key => state.inventory[key])
      if (!items.length || (selected && !items.includes(selected))) return close()
      stack.replaceChildren(...items.map(key => new Option(goods[key].name + ' × ' + state.inventory[key], key)))
      if (selected) stack.value = selected
    }
    if (giving) {
      const me = state.actors.get(state.me)!
      const here = room(me)
      const players = [...state.actors.values()].filter(a =>
        a.id !== me.id && !a.kind && (a.floor ?? 0) === (me.floor ?? 0) && distance(a, me) <= 3 && room(a) === here)
      const signature = players.map(a => a.id).join(',')
      if (signature !== nearby) {
        nearby = signature
        const selected = recipient.value
        const prompt = new Option(players.length ? 'Choose player' : 'No players nearby', '')
        recipient.replaceChildren(prompt, ...players.map(p => new Option(p.name, p.id)))
        recipient.value = players.some(p => p.id === selected) ? selected : ''
        changed = true
      }
    }
    if (changed) limits()
  }

  function open(isGift: boolean) {
    giving = isGift
    form.hidden = false
    byId('recipient').hidden = !giving
    byId('drop-note').hidden = giving
    recipient.disabled = !giving
    recipient.value = ''
    stack.value = ''
    nearby = undefined
    quantity.value = '1'
    confirm.textContent = giving ? 'Give' : 'Drop'
    refresh(true)
    stack.focus({ preventScroll: true })
  }

  function close() {
    if (form.hidden) return
    const focused = form.contains(document.activeElement)
    form.hidden = true
    if (focused) (giving ? give : drop).focus({ preventScroll: true })
  }

  form.addEventListener('submit', event => {
    event.preventDefault()
    const item = stack.value
    const count = quantity.valueAsNumber
    if (giving) send({ type: 'give', item, count, to: recipient.value })
    else send({ type: 'drop', item, count })
    close()
  }, { signal })
  stack.addEventListener('change', () => {
    quantity.value = '1'
    limits()
  }, { signal })
  recipient.addEventListener('change', limits, { signal })
  give.addEventListener('click', () => open(true), { signal })
  drop.addEventListener('click', () => open(false), { signal })
  byId('cancel-transfer').addEventListener('click', close, { signal })
  close()
  return {
    close,
    update(next: State) {
      state = next
      const changed = previous !== next.inventory
      previous = next.inventory
      if (changed) give.disabled = drop.disabled = !Object.values(next.inventory).some(Boolean)
      if (!form.hidden) refresh(changed)
    },
  }
}

const wearable = new Set([
  'axes', 'knife', 'shears', 'pickaxe', 'spear', 'sword', 'armor', 'shield',
  ...Object.keys(goods).filter(key => goods[key].clothing),
])
const consumable = new Set(['cooked', 'bread', 'bandage'])

export function wardrobe(
  send: Send,
  signal: AbortSignal,
  avatar: (point: Point) => boolean,
  collapseLog: () => void,
  world: WorldMap,
  place: (point?: Point) => void,
) {
  const panel = byId('wardrobe')
  const journal = byId('journal')
  const profile = byId('profile')
  const tabs = [byId('inventory-tab'), byId('details-tab')]
  const items = byId('inventory-pane')
  const details = byId('details-pane')
  const canvas = byId<HTMLCanvasElement>('doll')
  const paper = byId('paper-doll')
  const gear = byId('equipment')
  const bag = byId('pack')
  const coins = byId('pack-coins')
  const contents = byId('contents')
  const info = byId('item-info')
  const pane = byId('crafting')
  const progress = byId('work-progress')
  const book = crafting(world, send, signal, () => placeKit())
  const trade = transfer(world, send, signal)
  const close = byId('close-pack')
  const ghost = byId('axe-drag')
  const label = ghost.querySelector('span')!
  let actor: Actor | undefined
  let inventory: Inventory | undefined
  let model: Awaited<ReturnType<typeof preview>> | undefined
  let loading = false
  let drag: { id: number; x: number; y: number; item?: string; offset?: Point } | undefined
  let moved = false

  function worn(item: string) {
    if (item === 'axes') return actor?.axe
    if (item === 'armor' || item === 'shield') return actor?.gear[item]
    const clothing = goods[item].clothing
    if (clothing) return actor?.gear.clothes[clothing.garment] === clothing.dye
    return actor?.gear.weapon === item
  }

  function describe(item?: string) {
    const title = info.querySelector('strong')!
    const description = info.querySelector('span')!
    title.textContent = item ? goods[item].name : ''
    description.textContent = item ? goods[item].description
      : gear.querySelector('[data-item]') ? 'Select a worn item to move it to your backpack.'
      : 'Open Craft to see recipes and find materials.'
  }

  function slot(name: string, item?: string, dye?: string) {
    const row = element('div')
    const button = element('button')
    if (item) {
      button.dataset.item = item
      button.ariaLabel = button.title = 'Unequip ' + goods[item].name.toLowerCase()
      button.ariaDescription = goods[item].description
      button.append(illustration(item))
    } else {
      button.ariaLabel = button.title = 'Empty ' + name.toLowerCase()
      button.disabled = true
    }
    const text = element('span', name)
    text.append(element('small', item ? dye ?? goods[item].name : 'Empty'))
    row.append(button, text)
    return row
  }

  function stack(item: string, count: number) {
    const button = element('button')
    const name = goods[item].name
    const label = name.toLowerCase()
    const action = wearable.has(item) ? (worn(item) ? 'Spare ' : 'Equip ')
      : item === 'campfire' ? 'Place ' : consumable.has(item) ? 'Use ' : 'Recipes with '
    button.dataset.item = item
    button.ariaLabel = action + label
    button.title = button.ariaLabel
    button.ariaDescription = goods[item].description
    button.append(illustration(item), element('span', name))
    if (count > 1 || item === 'logs') {
      const badge = element('b', String(count))
      if (item === 'logs') badge.id = 'log-count'
      button.append(badge)
    }
    if (worn(item)) button.disabled = true
    return button
  }

  function update(state: State, me: Actor) {
    trade.update(state)
    book.update(state, me)
    const balance = String(state.coins ?? 0)
    if (coins.textContent !== balance) {
      coins.textContent = balance
      coins.ariaLabel = balance + ' coins'
    }
    const clothes = me.gear.clothes
    const equipped = actor?.axe !== me.axe || actor?.gear.weapon !== me.gear.weapon ||
      actor?.gear.armor !== me.gear.armor || actor?.gear.shield !== me.gear.shield ||
      garments.some(key => actor?.gear.clothes[key] !== clothes[key])
    actor = me
    if (inventory === state.inventory && !equipped) return
    const active = document.activeElement
    const focus = active instanceof HTMLElement && items.contains(active) && active.dataset.item
    if (equipped) model?.setGear(gearIds(!!me.axe, me.gear), clothes)
    inventory = state.inventory
    const wornWeapon = me.axe ? 'axes' : me.gear.weapon
    const arms = element('div')
    arms.append(
      slot('Main hand', wornWeapon),
      slot('Off hand', me.gear.shield ? 'shield' : undefined),
      slot('Armor', me.gear.armor ? 'armor' : undefined),
    )
    const outfit = element('div')
    for (const garment of garments) {
      const dye = clothes[garment]
      outfit.append(dye === undefined ? slot(garment) : slot(garment, clothingId(garment, dye), dyes[garment][dye].name))
    }
    gear.replaceChildren(arms, outfit)
    const stacks = Object.keys(goods).filter(id => state.inventory[id])
    contents.replaceChildren(...stacks.map(id => stack(id, state.inventory[id])))
    if (!stacks.length) {
      const empty = element('span', 'Empty')
      empty.id = 'pack-empty'
      contents.append(empty)
    }
    describe(wornWeapon ?? stacks[0])
    if (focus) (items.querySelector<HTMLButtonElement>('[data-item="' + focus + '"]:enabled') ?? tabs[0]).focus()
  }

  async function showModel() {
    if (!actor || model || loading) return
    loading = true
    try {
      const figure = await preview(canvas, actor)
      if (signal.aborted) return figure.dispose()
      model = figure
      model.setGear(gearIds(!!actor.axe, actor.gear), actor.gear.clothes)
      paper.classList.remove('no-model')
    } catch {
      paper.classList.add('no-model')
    } finally {
      loading = false
    }
  }

  function fitJournal() {
    const bounds = panel.getBoundingClientRect()
    const area = journal.getBoundingClientRect()
    journal.style.maxHeight = panel.hidden || bounds.left >= area.right
      ? ''
      : Math.max(0, area.bottom - bounds.bottom - 8) + 'px'
  }

  function escape() {
    if (panel.hidden) return false
    cancelDrag()
    trade.close()
    const focused = panel.contains(document.activeElement)
    panel.hidden = pane.hidden = true
    byId('game').append(progress)
    panel.style.left = panel.style.top = ''
    journal.style.maxHeight = ''
    profile.ariaExpanded = 'false'
    if (focused) profile.focus({ preventScroll: true })
    return true
  }

  function selectTab(selected: HTMLElement) {
    cancelDrag()
    trade.close()
    for (const tab of tabs) {
      tab.ariaSelected = String(tab === selected)
      tab.tabIndex = tab === selected ? 0 : -1
    }
    items.hidden = selected !== tabs[0]
    details.hidden = !items.hidden
    selected.focus({ preventScroll: true })
    if (!items.hidden) void showModel()
  }

  function open(recipes: boolean) {
    if (!actor) return
    cancelDrag()
    trade.close()
    collapseLog()
    panel.hidden = false
    panel.style.left = panel.style.top = ''
    profile.ariaExpanded = 'true'
    byId('doll-name').textContent = recipes ? 'Crafting' : actor.name
    byId('open-craft').hidden = byId('character-tabs').hidden = recipes
    byId('back-pack').hidden = pane.hidden = !recipes
    byId(recipes ? 'work-order' : 'game').append(progress)
    if (recipes) items.hidden = details.hidden = true
    else selectTab(tabs[0])
    fitJournal()
  }

  function craft(station?: Station, material?: string) {
    if (!actor) return
    if (!pane.hidden && !station && !material) return escape()
    open(true)
    book.open(station, material)
  }

  function toggle() {
    if (!panel.hidden) return escape()
    open(false)
  }

  function inventoryKey() {
    if (!panel.hidden && !items.hidden && byId('transfer').hidden) return escape()
    open(false)
  }

  function placeKit(point?: Point) {
    escape()
    place(point)
  }

  function target(point: Point, onAvatar: boolean) {
    const over = document.elementFromPoint(point.x, point.y)
    if (paper.contains(over) || profile.contains(over) || (onAvatar && over === byId('world'))) {
      if (!worn(drag?.item ?? 'axes')) return 'equip'
      if (!drag) return 'pack'
      return
    }
    if (items.contains(over)) return 'pack'
  }

  function dragAxe(point: Point, onAvatar = false) {
    const kit = drag?.item === 'campfire'
    const where = kit ? undefined : target(point, onAvatar)
    if (ghost.hidden) ghost.firstElementChild!.replaceWith(illustration(drag?.item ?? 'axes'))
    ghost.hidden = false
    ghost.style.transform = 'translate(' + point.x + 'px,' + point.y + 'px)'
    label.textContent = kit ? 'Place' : where === 'equip' ? 'Equip' : where === 'pack' ? 'Backpack' : ''
    paper.classList.toggle('drop', where === 'equip')
    bag.classList.toggle('drop', where === 'pack')
  }

  function cancelDrag() {
    drag = undefined
    ghost.hidden = true
    for (const node of [paper, bag]) node.classList.remove('drop')
  }

  function dropAxe(point: Point, onAvatar = false) {
    const where = target(point, onAvatar)
    cancelDrag()
    return where
  }

  function use(item: string) {
    if (item === 'campfire') placeKit()
    else if (item === 'axes') send({ type: 'equip', equipped: !actor?.axe })
    else if (wearable.has(item) || consumable.has(item)) send({ type: 'use', item })
    else craft(undefined, item)
  }

  const header = panel.querySelector('header')!
  panel.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element)) return
    moved = false
    const source = e.target.closest('button') ?? e.target.closest('header')
    const item = source?.dataset.item
    if (!source || (source !== header && (!item || !(wearable.has(item) || item === 'campfire') || source.matches(':disabled')))) return
    source.setPointerCapture(e.pointerId)
    const offset = source === header ? { x: e.clientX - panel.offsetLeft, y: e.clientY - panel.offsetTop } : undefined
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, item, offset }
  }, { signal })
  panel.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return
    const { clientX: x, clientY: y } = e
    if (!moved && Math.hypot(drag.x - x, drag.y - y) < 6) return
    moved = true
    if (drag.offset) {
      panel.style.left = Math.max(0, Math.min(x - drag.offset.x, innerWidth - panel.offsetWidth)) + 'px'
      panel.style.top = Math.max(0, Math.min(y - drag.offset.y, innerHeight - panel.offsetHeight)) + 'px'
      fitJournal()
    } else dragAxe({ x, y }, avatar({ x, y }))
  }, { signal })
  panel.addEventListener('pointerup', e => {
    if (drag?.id !== e.pointerId) return
    if (!moved || drag.offset || !drag.item) return cancelDrag()
    const item = drag.item
    const point = { x: e.clientX, y: e.clientY }
    if (item === 'campfire') {
      cancelDrag()
      if (document.elementFromPoint(point.x, point.y) === byId('world')) placeKit(point)
      return
    }
    const where = dropAxe(point, avatar(point))
    if (where && (where === 'equip') !== !!worn(item)) use(item)
  }, { signal })
  panel.addEventListener('lostpointercapture', e => {
    if (drag?.id === e.pointerId) cancelDrag()
  }, { signal })
  panel.addEventListener('click', e => {
    if (e.detail && moved) return
    if (e.target instanceof Element) {
      const clicked = e.target.closest('button')
      if (clicked?.dataset.item) use(clicked.dataset.item)
      if (clicked === close) escape()
    }
  }, { signal })
  panel.addEventListener('contextmenu', e => {
    e.preventDefault()
    escape()
  }, { signal })
  panel.addEventListener('keydown', event => {
    if (event.key.startsWith('Arrow') ||
        (event.key !== 'Escape' && (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement)))
      event.stopPropagation()
  }, { signal })
  for (const type of ['pointerover', 'focusin']) {
    items.addEventListener(type, e => {
      const item = e.target instanceof Element && e.target.closest('button')?.dataset.item
      if (item) describe(item)
    }, { signal })
  }
  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab), { signal })
    tab.addEventListener('keydown', event => {
      if (event.altKey || event.metaKey || event.ctrlKey) return
      const key = event.key
      if (key === 'Home') selectTab(tabs[0])
      else if (key === 'End') selectTab(tabs[1])
      else if (key.startsWith('Arrow')) selectTab(tab === tabs[0] ? tabs[1] : tabs[0])
      else return
      event.preventDefault()
    }, { signal })
  }
  profile.addEventListener('click', toggle, { signal })
  byId('open-craft').addEventListener('click', () => craft(), { signal })
  byId('back-pack').addEventListener('click', () => open(false), { signal })
  byId('expand-log').addEventListener('click', escape, { signal })
  window.addEventListener('resize', () => {
    panel.style.left = panel.style.top = ''
    if (!panel.hidden) fitJournal()
  }, { signal })
  canvas.addEventListener('gpulost', () => {
    model?.dispose()
    model = undefined
    paper.classList.add('no-model')
  }, { signal })
  signal.addEventListener('abort', () => {
    cancelDrag()
    escape()
    model?.dispose()
  }, { once: true })
  return { update, toggle, inventoryKey, craft, escape, dragAxe, cancelDrag, dropAxe }
}
