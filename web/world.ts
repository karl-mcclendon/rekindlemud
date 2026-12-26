import type { Tile } from './protocol.ts'
import { footprint, inside, localTile } from './footprint.ts'
import { validateHeights } from './elevation.ts'

export { footprint, hasDoor, hasFront, localTile, relativeTo, doorway, threshold, inside } from './footprint.ts'

export const terrainColors = {
  g: '#687855',
  d: '#988576',
  s: '#ac9677',
  p: '#756e68',
  w: '#385360',
  m: '#555e69',
}
export type Ground = keyof typeof terrainColors
const sites = {
  sawbench: 'Sawbench', tannery: 'Tannery', leatherbench: 'Leatherworking', loom: 'Loom', anvil: 'Anvil',
  hearth: 'Hearth', mill: 'Mill', oven: 'Oven', wheat: 'Wheat',
}
export type SiteKind = keyof typeof sites

export function isSite(kind: string): kind is SiteKind {
  return Object.hasOwn(sites, kind)
}

export const kinds = [
  'tree', 'rock', 'bush', 'wall', 'spruce', 'fir', 'aspen', 'snag', 'stump', 'boulder',
  'firetree', 'oldcrossing', 'bridgebrace', 'stonehead', 'corn',
  'cabin', 'lodge', 'forge', 'store', 'clinic', 'hall', 'greathall', 'bank', 'bakery', 'stall', 'well',
  'weavery', 'joinery', 'tanyard',
  'lamp', 'fence', 'sign', 'barrel', 'bench', 'crate', 'woodpile', 'cart',
  ...Object.keys(sites) as SiteKind[],
] as const
export type Kind = (typeof kinds)[number]
export const names: Record<Kind, string> = {
  tree: 'Tree', rock: 'Rock', bush: 'Bush', wall: 'Wall', spruce: 'Spruce', fir: 'Fir',
  aspen: 'Aspen', snag: 'Burnt fir', stump: 'Stump', boulder: 'Boulder', cabin: 'Cabin', lodge: 'Inn',
  firetree: 'Fire-split tree', oldcrossing: 'Drowned crossing', bridgebrace: 'Bridge brace',
  stonehead: 'Buried stone head', corn: 'Corn',
  forge: 'Forge', store: 'General store', clinic: 'Clinic', hall: 'Town hall', greathall: 'Great hall', bank: 'Bank',
  bakery: 'Bakery', stall: 'Market', well: 'Well', lamp: 'Lamp', fence: 'Fence',
  weavery: 'Weaving hall', joinery: 'Joinery', tanyard: 'Tannery hall',
  sign: 'Sign', barrel: 'Barrel', bench: 'Bench', crate: 'Crate', woodpile: 'Woodpile', cart: 'Cart',
  ...sites,
}
export type MapObject = Tile & { kind: Kind; facing?: number }
export type Rect = Tile & { w: number; h: number }
export const animals = ['sheep', 'deer', 'wolf', 'boar', 'bear'] as const
export type Animal = (typeof animals)[number]
export const species = ['villager', ...animals] as const
export type Species = (typeof species)[number]
export type Spawn = { kind: Species; name: string; count: number; area: Rect; range: Rect }
export type Join = Tile & { mode: 'nw-se' | 'ne-sw' | 'square' }
export type WorldMap = {
  version: 1
  name: string
  spawn: Tile
  terrain: string[]
  heights?: number[][]
  objects: MapObject[]
  axes?: Tile[]
  arrival?: Rect
  spawns?: Spawn[]
  joins?: Join[]
}

export const minSize = 8
export const maxSize = 384

export function isTree(kind: Kind) {
  return kind === 'tree' || kind === 'aspen' || kind === 'fir' || kind === 'spruce' || kind === 'snag'
}

export function objectAt(map: WorldMap, x: number, z: number) {
  return map.objects.find(obj => Math.max(Math.abs(obj.x - x), Math.abs(obj.z - z)) < footprint(obj.kind) / 2)
}

export function contains(rect: Rect, x: number, z: number) {
  return x >= rect.x && x < rect.x + rect.w && z >= rect.z && z < rect.z + rect.h
}

export function inBounds(map: WorldMap, x: number, z: number) {
  return x >= 0 && z >= 0 && x < map.terrain[0].length && z < map.terrain.length
}

export function open(map: WorldMap, x: number, z: number, cells?: ReadonlyMap<number, MapObject>) {
  return inBounds(map, x, z) && !'wm'.includes(map.terrain[z][x]) &&
    !(cells ? cells.has(z * map.terrain[0].length + x) : objectAt(map, x, z))
}

export function huntingGrounds(map: WorldMap, species: Animal) {
  return (map.spawns ?? []).filter(s => s.kind === species).flatMap(({ area }) => {
    const cx = area.x + Math.floor(area.w / 2)
    const cz = area.z + Math.floor(area.h / 2)
    for (let r = 0; r <= Math.max(area.w, area.h) / 2; r++) {
      for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) {
        if (Math.max(Math.abs(cx - x), Math.abs(cz - z)) === r && contains(area, x, z) && open(map, x, z))
          return [{ x, z }]
      }
    }
    return []
  })
}

export function objectCells(map: WorldMap) {
  const cells = new Map<number, MapObject>()
  const width = map.terrain[0].length
  for (const obj of map.objects) {
    const r = (footprint(obj.kind) - 1) / 2
    for (let z = obj.z - r; z <= obj.z + r; z++)
      for (let x = obj.x - r; x <= obj.x + r; x++) cells.set(z * width + x, obj)
  }
  return cells
}

const benches: Partial<Record<Kind, [SiteKind, SiteKind]>> = {
  joinery: ['sawbench', 'sawbench'],
  weavery: ['loom', 'loom'],
  tanyard: ['tannery', 'leatherbench'],
  forge: ['anvil', 'hearth'],
  bakery: ['oven', 'mill'],
}

export function indoorStations(room: MapObject) {
  const facing = room.facing ?? 0
  return (benches[room.kind] ?? []).map((kind, i) => ({
    ...localTile(room, i ? 2 : -2, -1), kind, room, facing,
  }))
}

function workshopFloor(map: WorldMap, x: number, z: number) {
  const room = map.objects.find(o => benches[o.kind] && inside(o, {x,z}))
  return room && !indoorStations(room).some(t => t.x === x && t.z === z)
}

export function spawnPositions(map: WorldMap, occupied: ReadonlySet<number> | ReadonlyMap<number, MapObject> = objectCells(map)) {
  const positions: Tile[] = []
  const used = new Set<number>()
  const width = map.terrain[0].length
  used.add(map.spawn.z * width + map.spawn.x)
  for (const [index, spawn] of (map.spawns ?? []).entries()) {
    const { area } = spawn
    const cells = area.w * area.h
    for (let member = 0; member < spawn.count; member++) {
      let placed = false
      for (let i = 0; i < cells; i++) {
        const slot = (index * 37 + member * 17 + i) % cells
        const x = area.x + slot % area.w
        const z = area.z + Math.floor(slot / area.w)
        const key = z * width + x
        if (used.has(key) || 'wm'.includes(map.terrain[z][x])) continue
        if (occupied.has(key) && !(spawn.kind === 'villager' && workshopFloor(map, x, z))) continue
        positions.push({ x, z })
        used.add(key)
        placed = true
        break
      }
      if (!placed) throw new Error(`${spawn.name} needs more open spawn tiles.`)
    }
  }
  return positions
}

export function joinModes(rows: string[], x: number, z: number): Join['mode'][] {
  if (x < 1 || z < 1 || x >= rows[0].length || z >= rows.length) return []
  const nw = rows[z - 1][x - 1]
  const ne = rows[z - 1][x]
  const sw = rows[z][x - 1]
  const se = rows[z][x]
  if (nw === ne && nw === sw && nw === se) return []
  const modes: Join['mode'][] = []
  if (nw === se) modes.push('nw-se')
  if (ne === sw) modes.push('ne-sw')
  if (modes.length) modes.push('square')
  return modes
}

function fields(value: unknown, names: string[]) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === names.length &&
    names.every((key) => Object.hasOwn(value, key))
  )
}

export function validateMap(value: unknown): WorldMap {
  const map = value as WorldMap
  const keys = ['version', 'name', 'spawn', 'terrain', 'objects']
  for (const key of ['joins', 'arrival', 'spawns', 'axes', 'heights'] as const) if (map?.[key] !== undefined) keys.push(key)
  if (!fields(map, keys) || map.version !== 1)
    throw new Error('Expected a version 1 world file.')
  if (
    typeof map.name !== 'string' ||
    !map.name.trim() ||
    map.name.trim() !== map.name ||
    [...map.name].length > 48
  )
    throw new Error('Enter a world name of 1–48 characters.')
  const rows = map.terrain
  if (
    !Array.isArray(rows) ||
    rows.length < minSize ||
    rows.length > maxSize ||
    typeof rows[0] !== 'string' ||
    rows[0].length < minSize ||
    rows[0].length > maxSize ||
    rows.some((row) => typeof row !== 'string' || row.length !== rows[0].length || /[^gdspwm]/.test(row))
  )
    throw new Error(`Expected a rectangular terrain map with ${minSize}–${maxSize} tiles on each side.`)
  const valid = ({ x, z }: Tile) => Number.isInteger(x) && Number.isInteger(z) && inBounds(map, x, z)
  const occupied = new Set<number>()
  if (!Array.isArray(map.objects)) throw new Error('Expected a list of objects.')
  for (const obj of map.objects) {
    const props = ['kind', 'x', 'z']
    if (obj?.facing !== undefined) {
      props.push('facing')
      if (![0, 1, 2, 3].includes(obj.facing)) throw new Error('Invalid orientation.')
    }
    if (!fields(obj, props) || !kinds.includes(obj.kind) || !valid(obj))
      throw new Error('Invalid object or position.')
    const r = (footprint(obj.kind) - 1) / 2
    for (let z = obj.z - r; z <= obj.z + r; z++) {
      for (let x = obj.x - r; x <= obj.x + r; x++) {
        const key = z * rows[0].length + x
        if (!inBounds(map, x, z) || occupied.has(key) || 'wm'.includes(rows[z][x]))
          throw new Error(`${names[obj.kind]} needs clear land at ${x}, ${z}.`)
        occupied.add(key)
      }
    }
  }
  validateHeights(map)
  if (!fields(map.spawn, ['x', 'z']) || !valid(map.spawn) || !open(map, map.spawn.x, map.spawn.z))
    throw new Error('Choose an open spawn tile.')
  if (map.axes !== undefined) {
    if (!Array.isArray(map.axes)) throw new Error('Expected a list of axes.')
    const positions = new Set<number>()
    for (const axe of map.axes) {
      if (!fields(axe, ['x', 'z']) || !valid(axe) || 'wm'.includes(rows[axe.z][axe.x]))
        throw new Error('Place axes on open ground.')
      const key = axe.z * rows[0].length + axe.x
      if (occupied.has(key) || positions.has(key)) throw new Error('Each axe needs its own open tile.')
      positions.add(key)
    }
  }
  const validRect = (r: Rect) =>
    fields(r, ['x', 'z', 'w', 'h']) && valid(r) && Number.isInteger(r.w) && Number.isInteger(r.h) &&
    r.w > 0 && r.h > 0 && r.x + r.w <= rows[0].length && r.z + r.h <= rows.length
  if (map.arrival !== undefined && (!validRect(map.arrival) || !contains(map.arrival, map.spawn.x, map.spawn.z)))
    throw new Error('The arrival area must include the player spawn.')
  if (map.spawns !== undefined) {
    if (!Array.isArray(map.spawns)) throw new Error('Expected a list of spawns.')
    let total = 0
    for (const s of map.spawns) {
      if (!fields(s, ['kind', 'name', 'count', 'area', 'range']) || !species.includes(s.kind) ||
          typeof s.name !== 'string' || !s.name || s.name !== s.name.trim() || [...s.name].length > 40 ||
          /[\x00-\x1f\x7f]/u.test(s.name)) throw new Error('Enter a spawn name of 1–40 characters.')
      if (!Number.isInteger(s.count) || s.count < 1 || s.count > (s.kind === 'villager' ? 1 : 12))
        throw new Error('Choose one villager or 1–12 animals.')
      total += s.count
      if (total > 120) throw new Error('A map supports up to 120 residents and animals in total.')
      const { area, range } = s
      if (!validRect(area) || !validRect(range) || !contains(range, area.x, area.z) ||
          !contains(range, area.x + area.w - 1, area.z + area.h - 1))
        throw new Error(`${s.name} needs a range that contains the spawn area.`)
    }
    spawnPositions(map, occupied)
  }
  if (map.joins !== undefined) {
    if (!Array.isArray(map.joins)) throw new Error('Expected a list of terrain joins.')
    const seen = new Set<number>()
    for (const join of map.joins) {
      if (!fields(join, ['x', 'z', 'mode']) || !valid(join) || !joinModes(rows, join.x, join.z).includes(join.mode))
        throw new Error('Invalid terrain join. Choose a corner between matching diagonal tiles.')
      const key = join.z * rows[0].length + join.x
      if (seen.has(key)) throw new Error('Only one join is allowed at each corner.')
      seen.add(key)
    }
  }
  return map
}
