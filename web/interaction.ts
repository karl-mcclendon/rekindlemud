import { details } from './items'
import './interaction.css'
import { byId, element } from './dom'
import { distance, goods, lotName } from './crafting'
import { stationNames, type Station } from './stations'
import { names, type MapObject } from './world'
import type { Point, Town, cast } from './actors'
import type { Action, Actor, Corpse, State, Tile } from './protocol'
import type { wardrobe } from './wardrobe'

type Target = { kind: 'mountain'; tile: Tile } | { kind: 'axe'; tile: Tile } | { kind: 'tree'; tile: MapObject } | { kind: 'self' }
  | { kind: 'skin'; tile: Corpse }
  | { kind: 'hunt'; tile: Actor } | { kind: 'shear'; tile: Actor } | { kind: 'site'; tile: Station }
  | { kind: 'take' | 'recover'; tile: Tile; title: string }

const gathering: Record<string, string> = { wheat: 'Harvest' }
const same = (a: Tile, b: Tile) => a.x === b.x && a.z === b.z

export function onAvatar(actors: ReturnType<typeof cast>, town: Town, point: Point) {
  const center = actors.center()
  const x = (point.x - center.x) / town.zoom
  const y = (point.y - center.y) / town.zoom
  return (x / 16) ** 2 + (y / 32) ** 2 <= 1
}

export function interactions(
  town: Town,
  actors: ReturnType<typeof cast>,
  pack: ReturnType<typeof wardrobe>,
  send: (action: Action) => void,
  signal: AbortSignal
) {
  const tip = element('div')
  tip.id = 'interaction-tip'
  tip.className = 'nametag'
  tip.hidden = true
  const hint = element('div')
  hint.id = 'placement-hint'
  hint.setAttribute('role', 'status')
  hint.hidden = true
  byId('labels').append(tip, hint)
  let me: Actor | undefined
  let world: State | undefined
  let inView: (tile: Tile) => boolean = () => false
  let packed = 0
  let grabbed: Tile | undefined
  let dragging = false
  let resting: Point | undefined
  let restedAt = 0

  function updateState(state: State, actor: Actor, visible: (tile: Tile) => boolean) {
    world = state
    me = actor
    inView = visible
    packed = state.inventory.axes
    if (!hint.hidden && !state.inventory.campfire) cancel()
  }

  function placementTile(p: Point) {
    if (!me || !world || town.room || me.floor) return
    const hit = town.hit(p.x, p.y)
    if (!hit || hit.building || hit.stairs) return
    const { tile } = hit
    if (distance(me, tile) !== 1 || town.reserved(tile)) return
    const occupied = (t: Tile) => same(t, tile)
    if (world.campfires.some(occupied) || world.drops.some(occupied) || (world.grave && occupied(world.grave))) return
    for (const actor of world.actors.values()) if (occupied(actor)) return
    return tile
  }

  function preview(p: Point | null) {
    const tile = p ? placementTile(p) : undefined
    town.previewFire(tile)
    return tile ?? null
  }

  function placeAt(p: Point) {
    const tile = placementTile(p)
    if (!tile) return
    cancel()
    send({ type: 'place', item: 'campfire', x: tile.x, z: tile.z })
  }

  function place(p?: Point) {
    if (!world?.inventory.campfire) return
    hint.textContent = town.room || me?.floor
      ? 'Campfires require open ground outdoors · Esc to cancel'
      : 'Campfire · Choose clear ground beside you · Esc to cancel'
    hint.hidden = false
    if (p) placeAt(p)
  }

  function pickup({ x, z }: Tile, run: boolean, equip = false) {
    send({ type: 'pickup', x, z, run, equip })
  }

  function chop({ x, z }: Tile, run: boolean) {
    if (!me?.swing) send({ type: 'chop', x, z, run })
  }

  function target(p: Point, hit: ReturnType<Town['hit']>, animal?: Actor | Corpse): Target | undefined {
    if (animal && 'animal' in animal) return inView(animal) ? { kind: 'skin', tile: animal } : undefined
    if (animal?.kind === 'sheep' && me?.gear.weapon === 'shears') return { kind: 'shear', tile: animal }
    if (animal) return { kind: 'hunt', tile: animal }
    const item = !town.room && town.axeAt(p.x, p.y)
    if (item && inView(item)) return { kind: 'axe', tile: item }
    const loot = town.lootAt(p)
    if (loot && world && inView(loot)) {
      if (world.grave && same(loot, world.grave)) return { kind: 'recover', tile: loot, title: 'Recover belongings' }
      const pile = world.drops.find(d => same(d, loot))
      if (pile) return { kind: 'take', tile: loot, title: 'Take ' + [lotName(pile.lot) + ' × ' + pile.count, details(pile.lot)].filter(Boolean).join(' · ') }
    }
    if (onAvatar(actors, town, p)) return { kind: 'self' }
    const site = town.siteAt(p)
    if (site && inView(site)) return { kind: 'site', tile: site }
    if (!town.room && me?.gear.weapon === 'pickaxe' && !hit?.building) {
      const tile = town.mountainAt(p, me)
      if (tile && inView(tile)) return { kind: 'mountain', tile }
    }
    if (town.room || (!me?.axe && !packed && hit)) return
    const wood = town.treeAt(p.x, p.y)
    const house = hit?.building
    if (wood && inView(wood) && (!house || wood.x + wood.z > house.x + house.z)) return { kind: 'tree', tile: wood }
  }

  function activate(target: Target, run: boolean) {
    if (target.kind === 'axe') pickup(target.tile, run)
    else if (target.kind === 'self') pack.toggle()
    else if (target.kind === 'take') send({ type: 'take', x: target.tile.x, z: target.tile.z })
    else if (target.kind === 'recover') send({ type: 'recover' })
    else if (target.kind === 'skin') {
      if (!me?.swing && world?.corpses.some(body => body.id === target.tile.id)) send({ type: 'skin', id: target.tile.id })
    }
    else if (target.kind === 'shear') send({ type: 'shear', id: target.tile.id })
    else if (target.kind === 'hunt') {
      if (world?.actors.has(target.tile.id)) send({ type: 'attack', id: target.tile.id })
    }
    else if (target.kind === 'mountain') send({ type: 'gather', x: target.tile.x, z: target.tile.z })
    else if (target.kind === 'site') {
      const { kind, x, z } = target.tile
      if (gathering[kind]) send({ type: 'gather', x, z })
      else send({ type: 'station', x, z, run })
    } else if (me?.axe) chop(target.tile, run)
  }

  function siteHint(tile: Station) {
    if (tile.kind === 'teller') return 'Teller · Open bank'
    const action = gathering[tile.kind]
    const name = stationNames[tile.kind]
    if (!action) return name + ' · Craft'
    return name + ' · ' + (world?.depleted.some(t => same(t, tile)) ? 'Depleted' : action)
  }

  function hover(p: Point | null, target?: Target, place = '') {
    if (!place || !p) resting = undefined
    else if (!resting || Math.hypot(p.x - resting.x, p.y - resting.y) > 4) {
      resting = p
      restedAt = performance.now()
    }
    const text = target?.kind === 'axe' ? goods.axes.name
      : target?.kind === 'self' ? me?.name
      : target?.kind === 'shear' ? target.tile.vitals?.shorn ? 'Sheep · Already shorn' : 'Sheep · Shear'
      : target?.kind === 'hunt' ? target.tile.name + ' · Double-click to attack' + (target.tile.kind === 'sheep' ? ' · Equip shears to shear' : '')
      : target?.kind === 'skin' ? 'Skin ' + target.tile.kind + ' · Double-click'
      : target?.kind === 'mountain' ? 'Mine copper · Double-click'
      : target?.kind === 'site' ? siteHint(target.tile)
      : target?.kind === 'take' || target?.kind === 'recover' ? target.title
      : target?.kind === 'tree' ? !me?.swing && names[target.tile.kind]
      : performance.now() - restedAt < 320 ? '' : place
    if (!p || !text) {
      if (!tip.hidden) tip.hidden = true
      return
    }
    if (tip.hidden) tip.hidden = false
    if (tip.textContent !== text) tip.textContent = text
    const anchor = target?.kind === 'axe'
      ? town.project(target.tile.x, town.height(target.tile.x, target.tile.z) + 0.125, target.tile.z)
      : p
    const gap = target?.kind === 'axe' ? 24 * town.zoom + 6 : 16
    const width = tip.offsetWidth
    const left = anchor.x + gap + width < innerWidth - 5 ? anchor.x + gap : Math.max(5, anchor.x - gap - width)
    const height = tip.offsetHeight
    const top = anchor.y > height + 18 ? anchor.y - height - 12 : anchor.y + 24
    const obscured = actors.obscured({ left, top, right: left + width, bottom: top + height })
    tip.style.visibility = obscured || top + height > innerHeight - 5 ? 'hidden' : 'visible'
    tip.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)'
  }

  function press(target?: Target) {
    grabbed = target?.kind === 'axe' ? target.tile : undefined
  }

  function drag(start: Point, p: Point) {
    if (!grabbed || (!dragging && Math.hypot(p.x - start.x, p.y - start.y) < 6)) return
    dragging = true
    pack.dragAxe(p, onAvatar(actors, town, p))
  }

  function release(p: Point, run: boolean) {
    const item = grabbed
    grabbed = undefined
    if (!item || !dragging) return false
    dragging = false
    const drop = pack.dropAxe(p, onAvatar(actors, town, p))
    if (drop) pickup(item, run, drop === 'equip')
    return true
  }

  function cancel() {
    hint.hidden = true
    town.previewFire()
    grabbed = undefined
    if (dragging) pack.cancelDrag()
    dragging = false
    tip.hidden = true
  }

  signal.addEventListener('abort', () => {
    cancel()
    tip.remove()
    hint.remove()
  }, { once: true })

  return {
    updateState, target, activate, hover, press, drag, release, cancel, place, placeAt, preview,
    get placing() { return !hint.hidden },
    get dragging() { return dragging },
    get swinging() { return !!me?.swing },
  }
}
