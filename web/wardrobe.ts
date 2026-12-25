import './wardrobe.css'
import { quality } from './quality.js'
import { armorInfo, base, details as itemDetails, materialLabel, packed } from './items'
import { clothingId, dyes, garments } from './clothing'
import { byId, element } from './dom'
import { gearIds, preview } from './figures'
import { crafting, distance, goods, illustration, lotName } from './crafting'
import type { Point } from './actors'
import type { Action, Actor, Inventory, Lot, State, Tile } from './protocol'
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
  let previousLots: State['lots']
  let nearby: string | undefined
  let giving = false
  let choices: Lot[] = []

  function limits() {
    quantity.max = String(choices.find(l => l.key === stack.value)?.count ?? 0)
    confirm.disabled = !stack.value || (giving && !recipient.value)
  }

  function refresh(changed: boolean) {
    if (changed) {
      const selected = stack.value
      choices = packed(state, Object.keys(goods))
      if (!choices.length || (selected && !choices.some(l => l.key === selected))) return close()
      stack.replaceChildren(...choices.map(l => {
        const c = l.condition
        if (c) return new Option([lotName(l), c.current + '/' + c.max].filter(Boolean).join(' · '), l.key)
        return new Option(l.material ? materialLabel(l) : lotName(l) + ' × ' + l.count, l.key)
      }))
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
      const changed = previous !== next.inventory || previousLots !== next.lots
      previousLots = next.lots
      previous = next.inventory
      if (changed) give.disabled = drop.disabled = !Object.values(next.inventory).some(Boolean)
      if (!form.hidden) refresh(changed)
    },
  }
}

const wearable = new Set([
  'axes', 'knife', 'shears', 'pickaxe', 'spear', 'sword', 'shield',
  ...Object.keys(goods).filter(key => goods[key].clothing || armorInfo(key)),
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
  let equipment: State['worn']
  let lots: State['lots']
  let stacks: Lot[] = []
  let model: Awaited<ReturnType<typeof preview>> | undefined
  let loading = false
  let drag: { id: number; x: number; y: number; item?: string; key?: string; offset?: Point } | undefined
  let moved = false

  let strength = 0
  let used = 0
  const wornLots = () => [equipment.weapon, equipment.shield, ...Object.values(equipment.armor)]

  function itemDetail(lot: Lot) {
    const detail = [lot.material && quality(lot.material) + '% quality', itemDetails(lot)].filter(Boolean).join(' · ')
    const armor = armorInfo(lot.key)
    if (!armor) return detail
    const previous = equipment.armor[armor.slot]
    if (previous?.key === lot.key) return detail
    const replaced = previous ? armorInfo(previous.key)!.strength : 0
    const cost = used - replaced + armor.strength
    const shortage = cost > strength ? ' · Need ' + (cost - strength) + ' more STR' : ''
    return detail + ' · After equip ' + cost + '/' + strength + ' STR' + shortage
  }

  function worn(item: string, key?: string) {
    if (key?.includes('#')) return wornLots().some(l => l?.key === key)
    if (item === 'axes') return actor?.axe
    if (item === 'shield') return actor?.gear.shield
    const armor = armorInfo(item)
    if (armor) return actor?.gear.armor[armor.slot] === item
    const clothing = goods[item].clothing
    if (clothing) return actor?.gear.clothes[clothing.garment] === clothing.dye
    return actor?.gear.weapon === item
  }

  function describe(key?: string) {
    const item = key && base(key)
    const lot = key ? stacks.find(l => l.key === key) ?? wornLots().find(l => l?.key === key) : undefined
    const detail = lot && itemDetail(lot)
    const title = info.querySelector('strong')!
    const description = info.querySelector('span')!
    title.textContent = lot ? lotName(lot) : item ? goods[item].name : ''
    description.textContent = item ? detail || (lot?.material ? '' : goods[item].description)
      : gear.querySelector('[data-item]') ? 'Select a worn item to move it to your backpack.'
      : 'Open Craft to see recipes and required materials.'
  }

  function identify(button: HTMLButtonElement, item: string, lot?: Lot) {
    button.dataset.item = item
    button.dataset.key = lot?.key ?? item
    const detail = lot && itemDetail(lot)
    button.ariaDescription = detail || (lot?.material ? '' : goods[item].description)
  }

  function slot(name: string, item?: string, dye?: string) {
    const row = element('div')
    const button = element('button')
    const lot = wornLots().find(l => l && base(l.key) === item)
    const label = lot ? lotName(lot) : item ? goods[item].name : 'Empty'
    if (item) {
      button.ariaLabel = 'Unequip ' + label.toLowerCase()
      identify(button, item, lot ?? undefined)
      button.append(illustration(item))
    } else {
      button.ariaLabel = 'Empty ' + name.toLowerCase()
      button.disabled = true
    }
    const text = element('span', name)
    const armor = item && armorInfo(item)
    text.append(element('small', armor ? (armor.hardened ? 'Hard' : 'Plain') + ' · ' + armor.strength : dye ?? label))
    row.append(button, text)
    return row
  }

  function stack(lot: Lot) {
    const { key, count, condition } = lot
    const item = base(key)
    const button = element('button')
    const name = lotName(lot)
    const label = name.toLowerCase()
    const action = wearable.has(item) ? (worn(item, key) ? 'Spare ' : 'Equip ')
      : item === 'campfire' ? 'Place ' : consumable.has(item) ? 'Use ' : 'Recipes with '
    button.ariaLabel = action + label
    identify(button, item, lot)
    const armor = armorInfo(item)
    const short = armor ? goods[item].name.replace('Hardened leather', 'Hardened')
      : item === 'hardened_leather' ? name.replace(' hardened leather', '\nHardened') : name
    button.append(illustration(item))
    if (condition) button.className = 'durable'
    if (condition && condition.current < condition.max) {
      const remaining = condition.current / condition.max
      const bar = element('i')
      bar.className = 'item-durability'
      bar.ariaHidden = 'true'
      bar.dataset.wear = remaining === 0 ? 'empty' : remaining <= .2 ? 'critical' : remaining <= .5 ? 'low' : 'used'
      bar.style.setProperty('--remaining', remaining * 100 + '%')
      button.append(bar)
    }
    button.append(element('span', short))
    if (count > 1 || item === 'logs') {
      const badge = element('b', String(count))
      if (item === 'logs') badge.id = 'log-count'
      button.append(badge)
    }
    if (worn(item, key)) button.disabled = true
    return button
  }

  function update(state: State, me: Actor) {
    book.update(state, me)
    if (!pane.hidden && actor && (distance(actor, me) || (actor.floor ?? 0) !== (me.floor ?? 0))) escape()
    trade.update(state)
    const balance = String(state.coins ?? 0)
    if (coins.textContent !== balance) {
      coins.textContent = balance
      coins.ariaLabel = balance + ' coins'
    }
    const clothes = me.gear.clothes
    const equipped = equipment !== state.worn || actor?.axe !== me.axe || actor?.gear.weapon !== me.gear.weapon ||
      strength !== state.stats.str || actor?.gear.shield !== me.gear.shield ||
      garments.some(key => actor?.gear.clothes[key] !== clothes[key])
    actor = me
    if (inventory === state.inventory && lots === state.lots && !equipped) return
    lots = state.lots
    const active = document.activeElement
    const focus = active instanceof HTMLElement && items.contains(active) && active.dataset.key
    if (equipped) model?.setGear(gearIds(!!me.axe, me.gear), clothes)
    inventory = state.inventory
    equipment = state.worn
    strength = state.stats.str
    used = Object.values(equipment.armor).reduce((sum, lot) => sum + armorInfo(lot.key)!.strength, 0)
    byId('armor-strength').textContent = 'STR ' + used + '/' + strength
    const wornWeapon = me.axe ? 'axes' : me.gear.weapon
    const arms = element('div')
    arms.append(
      slot('Main hand', wornWeapon),
      slot('Off hand', me.gear.shield ? 'shield' : undefined),
      slot('Head', me.gear.armor.head),
      slot('Neck', me.gear.armor.neck),
      slot('Shoulders', me.gear.armor.shoulders),
      slot('Torso', me.gear.armor.torso),
      garmentSlot('cloak'),
    )
    function garmentSlot(garment: typeof garments[number]) {
      const dye = clothes[garment]
      return dye === undefined ? slot(garment) : slot(garment, clothingId(garment, dye), dyes[garment][dye].name)
    }
    const outfit = element('div')
    outfit.append(
      slot('Forearms', me.gear.armor.forearms),
      slot('Hands', me.gear.armor.hands),
      slot('Thighs', me.gear.armor.thighs),
      slot('Shins', me.gear.armor.shins),
      me.gear.armor.feet ? slot('Feet', me.gear.armor.feet) : garmentSlot('boots'),
      garmentSlot('shirt'),
      garmentSlot('pants'),
    )
    gear.replaceChildren(arms, outfit)
    stacks = packed(state, Object.keys(goods))
    showContents(focus || undefined)
  }

  function showContents(focus?: string) {
    contents.replaceChildren(...stacks.map(stack))
    if (!stacks.length) {
      const empty = element('span', 'Empty')
      empty.id = 'pack-empty'
      contents.append(empty)
    }
    describe(equipment.weapon?.key ?? stacks[0]?.key)
    if (focus) {
      const match = Array.from(contents.querySelectorAll('button')).find(b => b.dataset.key === focus && !b.disabled)
      const target = gear.querySelector<HTMLButtonElement>('[data-key="' + focus + '"]:enabled') ?? tabs[0]
      const next = match ?? target
      next.focus()
    }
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
    book.stop()
    cancelDrag()
    trade.close()
    const focused = panel.contains(document.activeElement)
    panel.hidden = pane.hidden = true
    byId('game').append(progress)
    panel.style.margin = panel.style.left = panel.style.top = ''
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
    panel.style.margin = panel.style.left = panel.style.top = ''
    profile.ariaExpanded = 'true'
    byId('doll-name').textContent = recipes ? 'Crafting' : actor.name
    byId('open-craft').hidden = byId('character-tabs').hidden = recipes
    byId('back-pack').hidden = pane.hidden = !recipes
    byId(recipes ? 'work-order' : 'game').append(progress)
    if (recipes) items.hidden = details.hidden = true
    else selectTab(tabs[0])
    fitJournal()
  }

  function craft(station?: Tile, material?: string) {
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
    if (!pane.hidden && book.busy()) return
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
      if (!worn(drag?.item ?? 'axes', drag?.key)) return 'equip'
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

  function use(item: string, key = item) {
    if (item === 'campfire') placeKit()
    else if (wearable.has(item) || consumable.has(item)) send({ type: 'use', item: key })
    else craft(undefined, key)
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
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, item, key: source.dataset.key, offset }
  }, { signal })
  panel.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return
    const { clientX: x, clientY: y } = e
    if (!moved && Math.hypot(drag.x - x, drag.y - y) < 6) return
    moved = true
    if (drag.offset) {
      panel.style.margin = '0'
      panel.style.left = Math.max(0, Math.min(x - drag.offset.x, innerWidth - panel.offsetWidth)) + 'px'
      panel.style.top = Math.max(0, Math.min(y - drag.offset.y, innerHeight - panel.offsetHeight)) + 'px'
      fitJournal()
    } else dragAxe({ x, y }, avatar({ x, y }))
  }, { signal })
  panel.addEventListener('pointerup', e => {
    if (drag?.id !== e.pointerId) return
    if (!moved || drag.offset || !drag.item) return cancelDrag()
    const { item, key } = drag
    const point = { x: e.clientX, y: e.clientY }
    if (item === 'campfire') {
      cancelDrag()
      if (document.elementFromPoint(point.x, point.y) === byId('world')) placeKit(point)
      return
    }
    const where = dropAxe(point, avatar(point))
    if (where && (where === 'equip') !== !!worn(item, key)) use(item, key)
  }, { signal })
  panel.addEventListener('lostpointercapture', e => {
    if (drag?.id === e.pointerId) cancelDrag()
  }, { signal })
  panel.addEventListener('click', e => {
    if (e.detail && moved) return
    if (e.target instanceof Element) {
      const clicked = e.target.closest('button')
      if (clicked?.dataset.item) use(clicked.dataset.item, clicked.dataset.key)
      if (clicked === close) escape()
    }
  }, { signal })
  panel.addEventListener('contextmenu', e => {
    e.preventDefault()
    escape()
  }, { signal })
  panel.addEventListener('keydown', event => {
    if (!pane.hidden) return
    if (event.key.startsWith('Arrow') ||
        (event.key !== 'Escape' && (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement)))
      event.stopPropagation()
  }, { signal })
  for (const type of ['pointerover', 'focusin']) {
    items.addEventListener(type, e => {
      const item = e.target instanceof Element && e.target.closest('button')?.dataset.key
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
    panel.style.margin = panel.style.left = panel.style.top = ''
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
  return { update, toggle, inventoryKey, craft, craftKey: book.keydown, escape, dragAxe, cancelDrag, dropAxe }
}
