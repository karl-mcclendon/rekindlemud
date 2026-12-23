import './crafting.css'
import catalog from '../data/crafting.json'
import { clothingId, dyes, garments, type Garment } from './clothing'
import { byId, element, icon } from './dom'
import type { Action, Actor, State, Tile } from './protocol'
import { doorway, footprint, huntingGrounds, inside, isTree, localTile, names, threshold, type WorldMap } from './world'
import { fireplaces, indoorStations, stationNames, type Station } from './stations'

type Recipe = { output: string; count: number; inputs: Record<string, number>; station: string; sources?: string[]; skill: string }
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

function nearest<T extends Tile>(from: Tile, points: T[]) {
  let closest: T | undefined
  for (const point of points) {
    if (!closest || distance(from, point) < distance(from, closest)) closest = point
  }
  return closest
}

function sources(recipe: Recipe) {
  return recipe.sources ?? [recipe.station]
}

export function crafting(world: WorldMap, send: (action: Action) => void, signal: AbortSignal, placeKit: () => void) {
  const pane = byId('crafting')
  const filter = byId<HTMLSelectElement>('station-filter')
  const list = byId('recipes')
  const site = byId('craft-site')
  const detail = byId('recipe-detail')
  const submit = byId<HTMLButtonElement>('craft-submit')
  const stations = new Set(recipes.flatMap(sources))
  const sites: Station[] = [
    ...world.objects.filter(obj => stations.has(obj.kind)), ...world.objects.flatMap(indoorStations), ...fireplaces(world),
  ]
  const campfire = recipes.find(r => r.output === 'campfire')!
  const fireAction = element('button')
  fireAction.className = 'fire-action'
  let selectedSite: Station | undefined
  const hasTrees = world.objects.some(o => isTree(o.kind))
  const nodes = new Set(world.objects.map(o => o.kind))
  const herds = huntingGrounds(world, 'deer')
  const pens = huntingGrounds(world, 'sheep')
  const trail: Recipe[] = []
  let recipe = recipes[0]
  let material: string | undefined
  let state: State
  let me: Actor

  filter.replaceChildren(new Option('All recipes', ''), ...Array.from(stations, key => new Option(stationNames[key], key)))
  const using = new Option('', 'material')
  function matches(value: Recipe) {
    if (filter.value === using.value && material) return !!value.inputs[material]
    return !filter.value || sources(value).includes(filter.value)
  }

  const entries = recipes.map(value => {
    const button = element('button')
    button.dataset.recipe = value.output
    const label = element('span', goods[value.output].name)
    const station = element('small')
    label.append(station)
    button.append(illustration(value.output), label)
    button.addEventListener('click', () => select(value))
    return { value, button, station }
  })
  list.replaceChildren(...entries.map(entry => entry.button))

  function gather(item: string): { label: string; action: Action } | undefined {
    if (item === 'logs' || item === 'bark') {
      if (!me.axe) {
        if (state.inventory.axes) return { label: 'Equip axe', action: { type: 'equip', equipped: true } }
        if (world.axes?.length) return { label: 'Fetch axe', action: { type: 'source', item: 'axes' } }
      } else if (hasTrees) {
        return { label: 'Chop tree', action: { type: 'source', item } }
      }
    }
    if (item === 'wool' && pens.length) {
      if (me.gear.weapon === 'shears') return { label: 'Shear sheep', action: { type: 'source', item } }
      if (state.inventory.shears) return { label: 'Equip sheep shears', action: { type: 'use', item: 'shears' } }
    }
    if (item === 'hide' || item === 'meat' || item === 'wool') {
      const body = nearest(me, state.corpses.filter(c => item === 'meat' ||
        (item === 'wool' ? c.kind === 'sheep' && !c.shorn : c.kind !== 'sheep')))
      if (body) {
        if (me.axe || me.gear.weapon === 'knife' || me.gear.weapon === 'sword') return { label: 'Skin ' + body.kind, action: { type: 'skin', id: body.id } }
        if (state.inventory.knife) return { label: 'Equip skinning knife', action: { type: 'use', item: 'knife' } }
        if (state.inventory.axes) return { label: 'Equip axe', action: { type: 'equip', equipped: true } }
        if (state.inventory.sword) return { label: 'Equip sword', action: { type: 'use', item: 'sword' } }
        if (world.axes?.length) return { label: 'Fetch axe', action: { type: 'source', item: 'axes' } }
      }
      const kind = item === 'wool' ? 'sheep' : 'deer'
      const prey = nearest(me, [...state.actors.values()].filter(a => a.kind === kind && !a.vitals?.shorn))
      if (prey) return { label: 'Hunt ' + kind, action: { type: 'attack', id: prey.id } }
      const herd = nearest(me, kind === 'sheep' ? pens : herds)
      if (herd) return { label: 'Find ' + kind, action: { type: 'move', ...herd, run: true } }
    }
    if (item === 'ore' && me.gear.weapon !== 'pickaxe' && state.inventory.pickaxe)
      return { label: 'Equip pickaxe', action: { type: 'use', item: 'pickaxe' } }
    if (item === 'wheat' && nodes.has(item)) return { label: 'Reap wheat', action: { type: 'source', item } }
  }

  function ingredient(item: string, count: number) {
    const source = recipes.find(r => r.output === item)
    const row = element('button')
    const label = element('span', goods[item].name)
    const hint = element('small')
    const amount = element('b')
    label.append(hint)
    row.dataset.ingredient = item
    row.title = goods[item].description
    row.append(illustration(item), label, amount)
    row.addEventListener('click', () => {
      if (source) {
        trail.push(recipe)
        if (!matches(source)) filter.value = ''
        select(source, true)
      } else {
        const task = gather(item)
        if (task) send(task.action)
      }
    })
    function update(busy: string) {
      const owned = state.inventory[item] ?? 0
      const task = source ? undefined : gather(item)
      hint.textContent = source ? 'View recipe · ' + stationNames[source.station]
        : task ? task.label + ' ↗'
        : (item === 'logs' || item === 'bark') && !me.axe ? 'Sell wheat or wool to a trader to buy an axe'
        : item === 'ore' ? me.gear.weapon === 'pickaxe' ? 'Double-click a mountain' : 'Buy a pickaxe from a trader'
        : goods[item].description
      amount.textContent = owned + ' / ' + count
      amount.classList.toggle('short', owned < count)
      row.disabled = !source && (!task || !!busy)
    }
    return { row, update }
  }

  const skill = element('small')
  const owned = element('span')
  let ingredients: ReturnType<typeof ingredient>[]
  function select(value: Recipe, related = false) {
    if (!related) trail.length = 0
    recipe = value
    const { name, description } = goods[value.output]
    const title = element('div')
    title.className = 'recipe-title'
    const product = element('strong', name + (value.count > 1 ? ' × ' + value.count : ''))
    title.append(illustration(value.output), product, skill, owned)
    const materials = element('h3', 'Materials')
    materials.append(element('span', 'Have / Need'))
    ingredients = Object.entries(value.inputs).map(([id, count]) => ingredient(id, count))
    detail.replaceChildren(title, element('p', description), materials, ...ingredients.map(i => i.row))
    if (trail.length) {
      const back = element('button')
      back.className = 'recipe-back'
      back.append(icon('back'), 'Back to ' + goods[trail.at(-1)!.output].name)
      back.onclick = () => select(trail.pop()!, true)
      detail.append(back)
    }
    detail.scrollTop = 0
    for (const { button, value, station } of entries) {
      button.hidden = !matches(value)
      station.textContent = stationNames[stations.has(filter.value) ? filter.value : value.station]
      button.ariaPressed = String(value === recipe)
      button.tabIndex = value === recipe ? 0 : -1
    }
    const selected = list.querySelector<HTMLButtonElement>('[aria-pressed=true]')!
    selected.focus({ preventScroll: true })
    const top = selected.offsetTop
    const bottom = top + selected.offsetHeight
    if (top < list.scrollTop) list.scrollTop = top
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
    draw()
  }

  function destination() {
    const allowed = sources(recipe)
    if (recipe.station === 'field') return
    const matches = (site: Station) => allowed.includes(site.kind)
      && (!stations.has(filter.value) || site.kind === filter.value)
    const options = sites.filter(matches)
    if (allowed.includes('campfire') && (!stations.has(filter.value) || filter.value === 'campfire')) {
      for (const fire of state.campfires) options.push({ ...fire, kind: 'campfire' })
    }
    const chosen = selectedSite
    if (chosen && allowed.includes(chosen.kind)) {
      return options.find(s => s.kind === chosen.kind && s.x === chosen.x && s.z === chosen.z)
    }
    return nearest(me, options.filter(s => s.room && !outside(s))) ??
      nearest(me, options.filter(s => !s.room)) ?? nearest(me, options)
  }

  function outside(site: Station) {
    return site.room && !inside(site.room, me) && distance(threshold(site.room), me) !== 0 ? site.room : undefined
  }

  function openDoor(building: Tile) {
    return state.doors?.some(door => distance(door, building) === 0)
  }

  fireAction.addEventListener('click', () => {
    if (state.inventory.campfire) return placeKit()
    trail.push(recipe)
    filter.value = ''
    select(campfire, true)
  }, { signal })

  function draw() {
    const busy = state.activity || me.swing ? 'Working…' : state.hunting ? 'Hunting…' : state.goal ? 'Traveling…' : ''
    for (const { value, button } of entries) {
      const ready = Object.entries(value.inputs).every(([item, count]) => state.inventory[item] >= count)
      button.classList.toggle('ready', ready)
      button.title = ready ? 'Materials ready' : 'Missing materials'
    }
    for (const part of ingredients) part.update(busy)
    const { station, output } = recipe
    const field = station === 'field'
    const place = destination()
    const building = place && outside(place)
    const tiles = place ? distance(me, place) : 0
    const travel = place && (tiles > 1 || me.floor)
    skill.textContent = recipe.skill + ' · ' + (state.skills[recipe.skill] ?? 0).toFixed(1)
    owned.textContent = (state.inventory[output] ?? 0) + ' in backpack'
    site.textContent = stationNames[place?.kind ?? station] + ' · ' + (field ? 'Anywhere' : !place ? 'Unavailable'
      : building ? names[building.kind] : travel ? tiles + ' tiles away' : 'In reach')
    if ((recipe === campfire && state.inventory.campfire) ||
        (sources(recipe).includes('campfire') && (!place || travel && state.inventory.campfire))) {
      fireAction.textContent = state.inventory.campfire ? 'Place campfire' : 'Make campfire kit'
      fireAction.disabled = !!busy
      if (recipe === campfire) site.replaceChildren(fireAction)
      else site.append(' · ', fireAction)
    }
    const missing = Object.entries(recipe.inputs).some(([id, count]) => (state.inventory[id] ?? 0) < count)
    submit.disabled = !!busy || (!building && (missing || (!field && !place)))
    submit.textContent = busy || (building
      ? distance(me, threshold(building)) > 1 ? 'Go to workshop' : openDoor(building) ? 'Enter workshop' : 'Open door'
      : missing ? 'Need materials' : !field && !place ? 'Need station' : travel ? 'Walk & craft' : 'Craft')
  }

  function open(station?: Station, ingredient?: string) {
    selectedSite = station
    material = ingredient
    using.remove()
    filter.value = station && stations.has(station.kind) ? station.kind : ''
    if (ingredient && recipes.some(r => r.inputs[ingredient])) {
      using.text = 'Uses ' + goods[ingredient].name.toLowerCase()
      filter.add(using, 1)
      filter.value = using.value
    }
    select(filter.value ? recipes.find(matches)! : recipe)
  }

  filter.addEventListener('change', () => {
    selectedSite = undefined
    select(matches(recipe) ? recipe : recipes.find(matches)!)
  }, { signal })
  list.addEventListener('keydown', event => {
    const shown = entries.filter(entry => !entry.button.hidden)
    const index = shown.findIndex(entry => entry.value === recipe)
    if (event.key === 'ArrowDown') select(shown[(index + 1) % shown.length].value)
    else if (event.key === 'ArrowUp') select(shown[(index + shown.length - 1) % shown.length].value)
    else if (event.key === 'Home') select(shown[0].value)
    else if (event.key === 'End') select(shown.at(-1)!.value)
    else return
    event.preventDefault()
  }, { signal })
  submit.addEventListener('click', () => {
    const site = destination()
    if (recipe.station !== 'field' && !site) return
    const building = site && outside(site)
    if (building) {
      if (distance(me, threshold(building)) > 1) return send({ type: 'move', ...doorway(building), run: true })
      if (!openDoor(building)) return send({ type: 'door', x: building.x, z: building.z, open: true, run: false })
      return send({ type: 'move', ...localTile(building, 0, (footprint(building.kind) - 3) / 2), run: false })
    }
    send({ type: 'craft', item: recipe.output, at: site && { x: site.x, z: site.z } })
  }, { signal })

  let previous: unknown[] = []
  return {
    open,
    update(next: State, actor: Actor) {
      me = actor
      state = next
      if (pane.hidden) return
      const hunting = (recipe.inputs.hide || recipe.inputs.meat) && [...next.actors.values()].some(a => a.kind === 'deer')
      const flock = recipe.inputs.wool && [...next.actors.values()].some(a => a.kind === 'sheep' && !a.vitals?.shorn)
      const refs = [flock, me, next.skills, next.inventory, next.campfires, next.doors, next.activity, next.hunting, next.goal, hunting, next.corpses]
      if (refs.some((v, i) => v !== previous[i])) draw()
      previous = refs
    },
  }
}
