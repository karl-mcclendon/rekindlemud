import { protection, quality } from './quality.js'
import { armorInfo, averageLeather, base, canMixGrades, durability, materialName, packed, tan } from './items'
import './crafting.css'
import catalog from '../data/crafting.json' with { type: 'json' }
import { clothingId, dyes, garments, type Garment } from './clothing'
import { byId, element, icon } from './dom'
import type { Action, Actor, Lot, Material, State, Tile } from './protocol'
import { inside, type WorldMap } from './world'
import { fireplaces, indoorStations, stationNames, type Station } from './stations'

type Recipe = { output: string; count: number; inputs: Record<string, number>; station: string; sources?: string[]; skill: string; minimum: number; ceiling: number }
const recipes: Recipe[] = catalog.recipes.map(recipe => ({
  ...recipe, inputs: Object.fromEntries(Object.entries(recipe.inputs).filter((entry): entry is [string, number] => typeof entry[1] === 'number')),
}))

type Good = { name: string; description: string; clothing?: { garment: Garment; dye: number } }
export const goods: Record<string, Good> = { ...catalog.items }
const descriptions = {
  cloak: 'Heavy wool fastened with a brass clasp.',
  shirt: 'A woven shirt worn beneath armor.',
  pants: 'Sturdy cloth cut for travel.',
  boots: 'Leather boots with buckled straps.',
}
for (const garment of garments) {
  for (const [dye, { name }] of dyes[garment].entries()) {
    goods[clothingId(garment, dye)] = {
      name: name + ' ' + garment,
      description: descriptions[garment],
      clothing: { garment, dye },
    }
  }
}

export function lotName(lot: Lot) {
  const item = base(lot.key)
  return lot.material ? materialName(item, lot.material) : goods[item].name
}

export function illustration(item: string) {
  const clothing = goods[item].clothing
  if (clothing) {
    const image = icon(clothing.garment, '/goods.svg')
    image.style.color = dyes[clothing.garment][clothing.dye].color
    return image
  }
  const image = element('img')
  image.alt = ''
  image.draggable = false
  image.src = item === 'axes' ? '/wood-axe.svg' : item === 'logs' ? '/logs.svg' : '/goods.svg#' + item
  return image
}

export function distance(from: Tile, to: Tile) {
  return Math.max(Math.abs(from.x - to.x), Math.abs(from.z - to.z))
}

function sources(recipe: Recipe) {
  return recipe.sources ?? [recipe.station]
}

function picture(item: string, species?: string) {
  const image = element('span')
  image.className = 'craft-art'
  image.classList.toggle('bear', species === 'bear')
  image.append(illustration(item))
  return image
}

function product(recipe: Recipe) {
  return goods[recipe.output].name.replace(/\b[a-z]/g, letter => letter.toUpperCase())
}

function item(id: string, name: string, detail?: string, species?: string) {
  const cell = element('div')
  cell.className = 'craft-item'
  const label = element('span', name)
  if (detail) label.append(element('small', detail))
  cell.append(picture(id, species), label)
  return cell
}

export function crafting(world: WorldMap, send: (action: Action) => void, signal: AbortSignal, placeKit: () => void) {
  const pane = byId('crafting')
  const list = byId('recipes')
  const rows = byId('craft-rows')
  const toggle = byId<HTMLButtonElement>('craft-toggle')
  const order = byId('craft-mix')
  const amount = element('span')
  const preview = element('div')
  preview.ariaLive = 'polite'
  const mixActions = element('div')
  mixActions.className = 'craft-actions'
  const one = element('button', 'One')
  one.className = 'single'
  one.ariaKeyShortcuts = 'Enter'
  const batch = element('button')
  batch.className = 'batch'
  batch.ariaKeyShortcuts = 'Shift+Enter'
  mixActions.append(one, batch)
  const site = byId('craft-site')
  const supply = byId('craft-supply')
  const backpack = byId<HTMLButtonElement>('back-pack')
  const stations = new Set(recipes.flatMap(sources))
  const sites = new Map<string, Station>()
  for (const obj of world.objects) {
    if (stations.has(obj.kind)) sites.set(obj.x + ',' + obj.z, obj)
    for (const site of indoorStations(obj)) sites.set(site.x + ',' + site.z, site)
  }
  for (const site of fireplaces(world)) sites.set(site.x + ',' + site.z, site)
  let selectedSite: Station | undefined
  let recipe = recipes[0]
  let selected: string | undefined
  let mixing = false
  let mix: Record<string, number> = {}
  let state: State
  let me: Actor

  const entries = recipes.map(value => {
    const button = element('button')
    button.dataset.recipe = value.output
    button.append(picture(value.output), product(value))
    button.onclick = () => select(value)
    return { value, button }
  })
  list.replaceChildren(...entries.map(entry => entry.button))

  function stationAt({ x, z }: Tile): Station | undefined {
    const site = sites.get(x + ',' + z)
    if (site) return site
    if (state.campfires.some(fire => fire.x === x && fire.z === z)) return { x, z, kind: 'campfire' }
  }

  function nearbyStation(): Station | undefined {
    if (recipe.station === 'field' || me.floor) return
    const allowed = sources(recipe)
    const accepts = (kind: string) => allowed.includes(kind)
    if (selectedSite && accepts(selectedSite.kind)) return stationAt(selectedSite)
    if (accepts('campfire')) {
      const fire = state.campfires.find(tile => distance(me, tile) === 1)
      if (fire) return { ...fire, kind: 'campfire' }
    }
    for (let x = me.x - 1; x <= me.x + 1; x++) {
      for (let z = me.z - 1; z <= me.z + 1; z++) {
        if (x === me.x && z === me.z) continue
        const site = sites.get(x + ',' + z)
        if (site && accepts(site.kind) && (!site.room || inside(site.room, me))) return site
      }
    }
  }

  function busy() {
    return !pane.hidden && !!state.activity?.batch
  }

  function stop() {
    if (busy()) send({ type: 'stop' })
  }
  byId('stop-craft').addEventListener('click', () => send({ type: 'stop' }), { signal })

  function choose(key: string) {
    selected = key
    for (const row of rows.querySelectorAll<HTMLElement>('[data-stack]')) {
      row.classList.toggle('current', row.dataset.stack === key)
    }
  }

  function armorResult(m: Material, strength: number) {
    const life = durability(m)
    const info = protection(m) + ' armor · ' + strength + ' STR · ' + life + '/' + life
    const name = materialName(recipe.output, m) + ' · ' + quality(m) + '%'
    return item(recipe.output, name, info, m.species)
  }

  function result(lot: Lot, strength?: number) {
    const { output, count } = recipe
    const m = lot.material
    if (strength !== undefined) {
      const need = recipe.inputs[base(lot.key)]
      if (lot.count < need) return item(output, 'Need ' + (need - lot.count) + ' more leather')
      const next = averageLeather([lot], { [lot.key]: need }, state.skills.Leatherworking)
      return next ? armorResult(next, strength) : item(output, 'Preview unavailable')
    }
    if (m && recipe.inputs.hide) {
      const next = tan(m, state.skills.Tanning ?? 0, output === 'hardened_leather')
      return item(output, materialName(output, next), undefined, m.species)
    }
    const name = goods[output].name
    if (output === 'straps') return item(output, count + ' leather straps')
    return item(output, count > 1 ? name + ' ×' + count : name)
  }

  function craft(place: Tile | undefined, all: boolean, materials?: Record<string, number>) {
    send({ type: 'craft', item: recipe.output, materials, all, at: place && { x: place.x, z: place.z } })
  }

  function drawMix(input: string, strength: number, limit: number, locked: boolean, place?: Tile) {
    const lots = packed(state, ['leather', 'hardened_leather'])
    const need = recipe.inputs[input]
    if (Object.entries(mix).some(([key, n]) => !lots.some(l => l.key === key && l.count >= n))) mix = {}
    const total = Object.values(mix).reduce((sum, n) => sum + n, 0)
    const species = lots.find(l => mix[l.key])?.material?.species
    const content = document.createDocumentFragment()
    const active = document.activeElement
    const focused = active?.closest<HTMLElement>('[data-stack]')?.dataset.stack
    let restore: HTMLButtonElement | undefined
    for (const lot of lots) {
      const { key, count, material } = lot
      const type = base(key)
      const used = mix[key] ?? 0
      const reason = type !== input ? 'Other recipe' : species && material?.species !== species ? 'Other species' : ''
      const row = element('div')
      row.dataset.stack = key
      row.classList.toggle('current', used > 0)
      const source = item(type, lotName(lot), undefined, material?.species)
      source.dataset.ingredient = type
      if (reason) {
        row.classList.add('incompatible')
        source.append(element('small', reason))
      }
      const qty = element('span', '×' + count)
      qty.className = 'qty'
      const steps = element('div')
      steps.className = 'craft-actions'
      for (const delta of [-1, 1]) {
        const button = element('button', delta > 0 ? '+' : '−')
        button.ariaLabel = (delta > 0 ? 'Add ' : 'Remove ') + lotName(lot)
        button.disabled = locked || !!reason || (delta > 0 ? total >= need || used >= count : !used)
        button.onclick = () => {
          if (used + delta) mix[key] = used + delta
          else delete mix[key]
          draw()
        }
        steps.append(button)
        if (delta < 0) steps.append(element('output', String(used)))
        if (focused === key && active?.textContent === button.textContent) restore = button
      }
      if (focused === key && !restore?.matches(':enabled')) restore = steps.querySelector<HTMLButtonElement>('button:enabled') ?? undefined
      row.append(source, qty, steps)
      content.append(row)
      if (used) limit = Math.min(limit, Math.floor(count / used))
    }
    if (!lots.length) content.append(element('p', 'No leather in your backpack.'))
    rows.replaceChildren(content)
    restore?.focus({ preventScroll: true })

    const m = total === need && averageLeather(lots, mix, state.skills.Leatherworking)
    const max = m ? limit : 0
    amount.textContent = total + ' / ' + need + ' selected'
    if (m) {
      preview.replaceChildren(armorResult(m, strength))
    } else {
      const missing = total === need ? 'Selection unavailable' : 'Select ' + (need - total) + ' more ' + goods[input].name.toLowerCase()
      preview.replaceChildren(item(recipe.output, missing, species && 'Use ' + species + ' leather or clear the selection.'))
    }
    one.disabled = locked || !place || !max
    batch.disabled = one.disabled || max < 2
    batch.textContent = max > 1 ? 'All ×' + max : 'All'
    one.onclick = () => craft(place, false, { ...mix })
    batch.onclick = () => craft(place, true, { ...mix })
    order.hidden = busy()
    if (!order.childElementCount) order.append(amount, preview, mixActions)
  }

  function draw(reset = false) {
    const { output, inputs, station } = recipe
    const armor = armorInfo(output)
    const keys = Object.keys(inputs)
    const graded = keys.find(id => id === 'hide' || id === 'leather' || id === 'hardened_leather')
    const input = graded ?? keys[0]
    const lots = packed(state, [input])
    const canMix = !!armor && canMixGrades(lots, inputs[input])
    if (!canMix && !busy()) mixing = false
    toggle.hidden = !canMix && !mixing
    toggle.disabled = busy()
    toggle.textContent = mixing ? 'Back to stacks' : 'Mix grades'
    toggle.classList.toggle('needed', canMix && !mixing && lots.every(l => l.count < inputs[input]))
    const place = nearbyStation()
    const reachable = station === 'field' || !!place
    const { skill, minimum, ceiling } = recipe
    const rank = state.skills[skill]
    const qualified = rank >= minimum
    const chance = Math.min(100, 50 + Math.floor(5 * (Math.round(rank * 10) - minimum * 10) / (ceiling - minimum)))
    const info = byId('craft-skill')
    info.classList.toggle('short', !qualified)
    const details = [skill + ' ' + rank.toFixed(1)]
    if (!qualified) details.push('Requires ' + minimum + ' ' + skill)
    else {
      details.push(chance + '% success')
      if (rank < ceiling) details.push('Trains to ' + ceiling, 'Failure consumes materials')
      else details.push(rank === 100 ? 'Skill mastered' : 'No further training')
    }
    info.textContent = details.join(' · ')
    const occupied = !!(state.activity || me.swing || state.hunting || state.goal)
    const locked = occupied || !qualified
    backpack.disabled = busy()
    for (const { button } of entries) button.disabled = busy()
    site.textContent = selectedSite && reachable ? '' : reachable ? stationNames[place?.kind ?? station] : stationNames[station] + ' required'
    pane.classList.toggle('mixing', mixing)
    pane.classList.toggle('armor-stacks', !!armor && !mixing)
    byId('craft-source').textContent = input === 'hide' ? 'Hides in pack' : graded ? 'Leather in pack' : 'In pack'
    byId('craft-result').textContent = mixing ? 'Stock' : 'Next result'
    const extras = keys.filter(id => id !== input)
    let limit = Infinity
    supply.replaceChildren()
    for (const extra of extras) {
      const have = state.inventory[extra] ?? 0
      limit = Math.min(limit, Math.floor(have / inputs[extra]))
      const name = armor && extra === 'straps' ? 'straps' : goods[extra].name.toLowerCase()
      let unit = input === 'hide' ? 'hide' : 'craft'
      if (armor) unit = ['head', 'neck', 'torso'].includes(armor.slot) ? output.slice(output.indexOf('_') + 1) : 'pair'
      const cost = inputs[extra] + ' ' + name + ' per ' + unit
      const stock = element('span', have + (extras.length > 1 ? '' : ' ' + name) + ' in backpack')
      stock.className = have >= inputs[extra] ? 'stock' : 'stock short'
      const line = element('div')
      line.append(picture(extra), cost, stock)
      supply.append(line)
    }
    if (!extras.length && ((output === 'campfire' && state.inventory.campfire) || (!reachable && sources(recipe).includes('campfire')))) {
      const fire = element('button', state.inventory.campfire ? 'Place campfire' : 'Make campfire kit')
      fire.disabled = occupied
      fire.onclick = () => state.inventory.campfire ? placeKit() : open(undefined, undefined, 'campfire')
      supply.append(fire)
    }
    supply.hidden = !supply.childElementCount
    const scroll = reset ? 0 : rows.scrollTop
    if (armor && mixing) {
      drawMix(input, armor.strength, limit, locked, place)
      rows.scrollTop = scroll
      if (reset) rows.querySelector('[data-stack]:not(.incompatible)')?.scrollIntoView({ block: 'nearest' })
      return
    }
    order.hidden = true
    order.replaceChildren()
    if (reset && !lots.some(lot => lot.key === selected)) selected = lots.find(l => l.count >= inputs[input])?.key ?? lots[0]?.key
    const content = document.createDocumentFragment()
    for (const lot of lots) {
      const { key, count, material } = lot
      const row = element('div')
      row.dataset.stack = key
      row.classList.toggle('current', selected === key)
      const detail = armor ? inputs[input] + ' per piece' : inputs[input] > 1 ? inputs[input] + ' per craft' : undefined
      const source = item(input, lotName(lot), detail, material?.species)
      source.dataset.ingredient = input
      const qty = element('span', '×' + count)
      qty.className = 'qty'
      source.append(qty)
      const actions = element('div')
      actions.className = 'craft-actions'
      const max = Math.min(limit, Math.floor(count / inputs[input]))
      if (busy() && selected === key) {
        actions.append(element('span', (graded ? state.activity!.label : 'Crafting') + '…'))
      } else if (armor || (reachable && max)) {
        for (const all of armor || max > 1 ? [false, true] : [false]) {
          const label = all ? (armor && max > 1 ? 'All ×' + max : 'All') : 'One'
          const button = element('button', label)
          button.ariaLabel = label + ' · ' + lotName(lot)
          button.className = all ? 'batch' : 'single'
          button.disabled = locked || !reachable || max < (all ? 2 : 1)
          button.onclick = () => {
            choose(key)
            craft(place, all, graded ? { [key]: inputs[input] } : undefined)
          }
          actions.append(button)
        }
      }
      row.onclick = () => { if (!locked) choose(key) }
      row.addEventListener('focusin', () => choose(key))
      row.append(source, icon('back'), result(lot, armor?.strength), actions)
      content.append(row)
    }
    if (!lots.length) {
      const empty = element('p', 'No ' + (input === 'hide' ? 'hides' : goods[input].name.toLowerCase()) + ' in your backpack.')
      empty.dataset.ingredient = input
      content.append(empty)
    }
    rows.replaceChildren(content)
    rows.scrollTop = scroll
    if (armor && reset) rows.querySelector('.current')?.scrollIntoView({ block: 'nearest' })
  }

  function switchMode() {
    mixing = !mixing
    mix = {}
    draw(true)
    if (!mixing) {
      const button = rows.querySelector<HTMLButtonElement>('.current .single:enabled') ?? toggle
      button.focus({ preventScroll: true })
    }
  }
  toggle.addEventListener('click', switchMode, { signal })

  function select(value: Recipe, key?: string) {
    if (recipe !== value) {
      mixing = false
      mix = {}
    }
    if (key) selected = key
    recipe = value
    for (const entry of entries) {
      const active = entry.value === recipe
      entry.button.ariaPressed = String(active)
      entry.button.tabIndex = active ? 0 : -1
      if (active) entry.button.scrollIntoView({ block: 'nearest' })
    }
    draw(true)
  }

  function open(at?: Tile, ingredient?: string, output?: string) {
    mixing = false
    mix = {}
    selectedSite = at && stationAt(at)
    const kind = selectedSite?.kind
    const input = ingredient && base(ingredient)
    const matches = entries.filter(({ value }) => kind ? sources(value).includes(kind) : !input || value.inputs[input])
    const shown = matches.length ? matches : entries
    for (const entry of entries) entry.button.hidden = !shown.includes(entry)
    list.style.gridTemplateColumns = 'repeat(' + Math.min(4, shown.length) + ', minmax(0, 1fr))'
    byId('doll-name').textContent = kind ? stationNames[kind] : input && matches.length ? 'Uses ' + goods[input].name.toLowerCase() : 'Crafting'
    const symbol = kind === 'tannery' ? 'hide-rack' : kind === 'campfire' || kind === 'fireplace' ? 'pin-hearth' : 'pin-' + (kind ?? 'forge')
    byId('craft-icon').querySelector('use')!.setAttribute('href', '#' + symbol)
    const current = shown.find(entry => output ? entry.value.output === output : entry.value === recipe)
    select((current ?? shown[0]).value, ingredient)
  }

  function keydown(event: KeyboardEvent) {
    if (pane.hidden) return false
    const { key, target } = event
    if (key === 'Escape' && busy()) {
      if (!event.repeat) stop()
      return true
    }
    if (key === 'Escape' && mixing) {
      if (!event.repeat) switchMode()
      return true
    }
    if (key === 'Enter') {
      if (target === toggle) return event.repeat
      if (target instanceof HTMLButtonElement && mixing && rows.contains(target)) return event.repeat
      if (target instanceof HTMLButtonElement && target.closest('#wardrobe header, #work-order, #craft-supply')) return false
      if (!event.repeat && !state.activity) {
        const active = order.hidden ? rows.querySelector('.current') : order
        const all = event.shiftKey || (target instanceof Element && target.matches('.batch'))
        const button = all && active?.querySelector<HTMLButtonElement>('.batch:enabled') || active?.querySelector<HTMLButtonElement>('.single')
        button?.click()
      }
      return true
    }
    if (!key.startsWith('Arrow')) return false
    if (state.activity) return true
    const step = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const shown = entries.filter(entry => !entry.button.hidden)
      const index = shown.findIndex(entry => entry.value === recipe)
      const next = shown[(index + step + shown.length) % shown.length]
      select(next.value)
      next.button.focus({ preventScroll: true })
    } else {
      const stacks = Array.from(rows.querySelectorAll<HTMLElement>('[data-stack]:not(.incompatible)'))
      if (!stacks.length) return true
      const index = stacks.findIndex(row => order.hidden ? row.dataset.stack === selected : target instanceof Node && row.contains(target))
      const row = stacks[index < 0 ? (step > 0 ? 0 : stacks.length - 1) : (index + step + stacks.length) % stacks.length]
      if (order.hidden) {
        choose(row.dataset.stack!)
        if (target instanceof HTMLElement) target.blur()
      } else {
        const add = row.querySelector<HTMLButtonElement>('button:last-child:enabled')
        const button = add ?? row.querySelector<HTMLButtonElement>('button:enabled')
        if (button) button.focus({ preventScroll: true })
        else {
          row.tabIndex = -1
          row.focus({ preventScroll: true })
        }
      }
      row.scrollIntoView({ block: 'nearest' })
    }
    return true
  }

  let previous: unknown[] = []
  return {
    open, keydown, stop, busy,
    update(next: State, actor: Actor) {
      const wasBusy = !pane.hidden && !!state?.activity?.batch
      me = actor
      state = next
      if (pane.hidden) return
      const fire = next.campfires.find(tile => distance(actor, tile) === 1 && (!selectedSite || !distance(selectedSite, tile)))
      const refs = [me.swing, next.skills, next.inventory, next.lots, fire?.x, fire?.z, next.activity, next.hunting, next.goal]
      if (refs.some((v, i) => v !== previous[i])) {
        const focusedOrder = order.contains(document.activeElement)
        draw()
        if (busy() && focusedOrder) queueMicrotask(() => byId('stop-craft').focus({ preventScroll: true }))
        if (wasBusy && !busy() && pane.classList.contains('mixing')) {
          list.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
        }
      }
      previous = refs
    },
  }
}
