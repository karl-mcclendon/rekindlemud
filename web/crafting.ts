import { armorInfo, base, materialName, packed, stats } from './items'
import './crafting.css'
import catalog from '../data/crafting.json' with { type: 'json' }
import { clothingId, dyes, garments, type Garment } from './clothing'
import { byId, element, icon } from './dom'
import type { Action, Actor, Lot, State, Tile } from './protocol'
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
  let state: State
  let me: Actor

  const entries = recipes.map(value => {
    const button = element('button')
    button.dataset.recipe = value.output
    button.append(picture(value.output), product(value))
    button.onclick = () => select(value)
    return { value, button }
  })
  let scope = entries
  let shown = entries
  let displayedSkills: State['skills']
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

  function result(lot: Lot) {
    const { output, count } = recipe
    const m = lot.material
    const name = m && output !== 'straps' ? materialName(output, m) : goods[output].name
    const detail = stats(output, 'Standard')
    const cell = item(output, count > 1 ? name + ' ×' + count : name, detail, m?.species)
    if (m && armorInfo(output)) {
      const life = catalog.armor_durability
      const durability = life[m.species] + (m.hardened ? life.hardening : 0)
      cell.lastElementChild!.append(element('small', durability + ' durability'))
    }
    return cell
  }

  function draw(reset = false) {
    const { output, inputs, station } = recipe
    const armor = armorInfo(output)
    const keys = Object.keys(inputs)
    const material = keys.find(id => id === 'hide' || id === 'leather' || id === 'hardened_leather')
    const input = material ?? keys[0]
    const lots = packed(state, [input])
    const place = nearbyStation()
    const reachable = station === 'field' || !!place
    const { skill, minimum, ceiling } = recipe
    const rank = state.skills[skill]
    const chance = Math.min(100, 50 + Math.floor(5 * (Math.round(rank * 10) - minimum * 10) / (ceiling - minimum)))
    const info = byId('craft-skill')
    const details = [skill + ' ' + rank.toFixed(1), chance + '% success']
    if (rank >= ceiling) details.push(rank === 100 ? 'Skill mastered' : 'No further training')
    info.textContent = details.join(' · ')
    const occupied = !!(state.activity || me.swing || state.hunting || state.goal)
    backpack.disabled = busy()
    for (const { button } of entries) button.disabled = busy()
    site.textContent = selectedSite && reachable ? '' : reachable ? stationNames[place?.kind ?? station] : stationNames[station] + ' required'
    pane.classList.toggle('armor-stacks', !!armor)
    byId('craft-source').textContent = input === 'hide' ? 'Hides in pack' : material ? 'Leather in pack' : 'In pack'
    byId('craft-result').textContent = stats(output, 'Standard') ? 'Standard stats' : 'Result'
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
    if (!lots.some(lot => lot.key === selected)) selected = lots.find(l => l.count >= inputs[input])?.key ?? lots[0]?.key
    const content = document.createDocumentFragment()
    for (const lot of lots) {
      const { key, count } = lot
      const row = element('div')
      row.dataset.stack = key
      row.classList.toggle('current', selected === key)
      const detail = armor ? inputs[input] + ' per piece' : inputs[input] > 1 ? inputs[input] + ' per craft' : undefined
      const source = item(input, lotName(lot), detail, lot.material?.species)
      source.dataset.ingredient = input
      const qty = element('span', '×' + count)
      qty.className = 'qty'
      source.append(qty)
      const actions = element('div')
      actions.className = 'craft-actions'
      const max = Math.min(limit, Math.floor(count / inputs[input]))
      if (busy() && selected === key) {
        actions.append(element('span', (material ? state.activity!.label : 'Crafting') + '…'))
      } else if (armor || (reachable && max)) {
        for (const all of armor || max > 1 ? [false, true] : [false]) {
          const label = all ? (armor && max > 1 ? 'All ×' + max : 'All') : 'One'
          const button = element('button', label)
          button.ariaKeyShortcuts = all ? 'Shift+Enter' : 'Enter'
          button.ariaLabel = label + ' · ' + lotName(lot)
          button.className = all ? 'batch' : 'single'
          button.disabled = occupied || !reachable || max < (all ? 2 : 1)
          button.onclick = () => {
            choose(key)
            send({ type: 'craft', item: output, material: material ? key : undefined, all, at: place && { x: place.x, z: place.z } })
          }
          actions.append(button)
        }
      }
      row.onclick = () => { if (!occupied) choose(key) }
      row.addEventListener('focusin', () => choose(key))
      row.append(source, icon('back'), result(lot), actions)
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

  function select(value: Recipe, key?: string) {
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

  function refresh(opening = false, ingredient?: string, output?: string) {
    const focused = list.contains(document.activeElement)
    displayedSkills = state.skills
    shown = scope.filter(({ value }) => state.skills[value.skill] >= value.minimum)
    for (const entry of entries) entry.button.hidden = !shown.includes(entry)
    const empty = !shown.length
    list.hidden = byId('craft-skill').hidden = byId('craft-headings').hidden = empty
    if (empty) {
      supply.hidden = true
      backpack.disabled = false
      pane.classList.remove('armor-stacks')
      rows.replaceChildren(element('p', 'No recipes available at your current skill level.'))
      if (focused) backpack.focus()
      return
    }
    list.style.gridTemplateColumns = 'repeat(' + Math.min(4, shown.length) + ', minmax(0, 1fr))'
    const current = shown.find(entry => output ? entry.value.output === output : entry.value === recipe)
    if (!opening && current) return draw()
    const next = current ?? shown[0]
    select(next.value, ingredient)
    if (focused) next.button.focus({ preventScroll: true })
  }

  function open(at?: Tile, ingredient?: string, output?: string) {
    selectedSite = at && stationAt(at)
    const kind = selectedSite?.kind
    const input = ingredient && base(ingredient)
    const matches = entries.filter(({ value }) => kind ? sources(value).includes(kind) : !input || value.inputs[input])
    scope = matches.length ? matches : entries
    byId('doll-name').textContent = kind ? stationNames[kind] : input && matches.length ? 'Uses ' + goods[input].name.toLowerCase() : 'Crafting'
    const symbol = kind === 'tannery' ? 'hide-rack' : kind === 'campfire' || kind === 'fireplace' ? 'pin-hearth' : 'pin-' + (kind ?? 'forge')
    byId('craft-icon').querySelector('use')!.setAttribute('href', '#' + symbol)
    refresh(true, ingredient, output)
  }

  function keydown(event: KeyboardEvent) {
    if (pane.hidden) return false
    const { key, target } = event
    if (key === 'Escape' && busy()) {
      if (!event.repeat) stop()
      return true
    }
    if (key === 'Enter') {
      if (target instanceof HTMLButtonElement && target.closest('#wardrobe header, #work-order, #craft-supply')) return false
      if (!event.repeat && !state.activity) {
        const active = rows.querySelector('.current')
        const all = event.shiftKey || (target instanceof Element && target.matches('.batch'))
        const button = all && active?.querySelector<HTMLButtonElement>('.batch:enabled') || active?.querySelector<HTMLButtonElement>('.single')
        button?.click()
      }
      return true
    }
    if (!key.startsWith('Arrow')) return false
    if (state.activity || !shown.length) return true
    const step = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const index = shown.findIndex(entry => entry.value === recipe)
      const next = shown[(index + step + shown.length) % shown.length]
      select(next.value)
      next.button.focus({ preventScroll: true })
    } else {
      const stacks = Array.from(rows.querySelectorAll<HTMLElement>('[data-stack]'))
      if (!stacks.length) return true
      const index = stacks.findIndex(row => row.dataset.stack === selected)
      const row = stacks[index < 0 ? (step > 0 ? 0 : stacks.length - 1) : (index + step + stacks.length) % stacks.length]
      choose(row.dataset.stack!)
      if (target instanceof HTMLElement) target.blur()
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
        const focused = rows.contains(document.activeElement)
        if (next.skills !== displayedSkills) refresh()
        else if (shown.length) draw()
        if (busy() && focused) byId('stop-craft').focus({ preventScroll: true })
        if (wasBusy && !busy() && document.activeElement === byId('stop-craft')) {
          list.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
        }
      }
      previous = refs
    },
  }
}
