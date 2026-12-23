import { footprint, inBounds, joinModes, kinds, objectCells, open, type Ground, type Join, type Kind, type MapObject, type Rect, type WorldMap } from '../web/world.ts'
import { cornerHeight, heightConstraints, normalizeHeights } from '../web/elevation.ts'
import type { Tile } from '../web/protocol.ts'
import { wilderness } from './access.ts'

export type Brush = Ground | Kind | 'erase' | 'spawn' | 'axe'
export type CornerTool = { action: 'join' | 'square' | 'reset'; ground: Ground }

export function cornerMode(rows: string[], { x, z }: Tile, { ground, action }: CornerTool) {
  const modes = joinModes(rows, x, z)
  if (!modes.length) return
  if (action !== 'join') return action
  if (rows[z - 1][x - 1] === ground && modes.includes('nw-se')) return 'nw-se'
  if (rows[z - 1][x] === ground && modes.includes('ne-sw')) return 'ne-sw'
}

export function setJoin(map: WorldMap, { x, z }: Tile, mode: Join['mode'] | 'reset') {
  const joins = map.joins ?? []
  const i = joins.findIndex(j => j.x === x && j.z === z)
  if (mode === 'reset') {
    if (i < 0) return
    if (joins.length === 1) delete map.joins
    else map.joins = joins.filter((_, index) => index !== i)
  } else if (joins[i]?.mode !== mode) {
    const next = [...joins]
    next[i < 0 ? next.length : i] = { x, z, mode }
    map.joins = next
  }
}

function pruneJoins(map: WorldMap) {
  if (!map.joins?.length) return
  map.joins = map.joins.filter(j => joinModes(map.terrain, j.x, j.z).includes(j.mode))
  if (!map.joins.length) delete map.joins
}

function connectPath(map: WorldMap, from: Tile, to: Tile, ground: Ground, fresh: boolean) {
  const { x, z } = to
  if (map.terrain[z]?.[x] !== ground) return
  for (const dx of [-1, 1]) {
    for (const dz of [-1, 1]) {
      if (map.terrain[z + dz]?.[x + dx] !== ground) continue
      const at = { x: Math.max(x, x + dx), z: Math.max(z, z + dz) }
      const mode = cornerMode(map.terrain, at, { action: 'join', ground })
      if (!mode) continue
      if (from.x === x + dx && from.z === z + dz) setJoin(map, at, mode)
      else if (
        fresh &&
        map.terrain[z][x + dx] !== ground &&
        map.terrain[z + dz][x] !== ground &&
        !map.joins?.some(j => j.x === at.x && j.z === at.z)
      ) setJoin(map, at, 'square')
    }
  }
}

export type Shape = 'brush' | 'line' | 'rect' | 'ellipse'
export type Options = { shape?: Shape; density?: number; seed?: number; facing?: number }

export function rectangle(from: Tile, to: Tile): Rect {
  return {
    x: Math.min(from.x, to.x), z: Math.min(from.z, to.z),
    w: Math.abs(to.x - from.x) + 1, h: Math.abs(to.z - from.z) + 1,
  }
}

export function isBuilding(tool: string): tool is Kind {
  return kinds.includes(tool as Kind) && footprint(tool as Kind) > 1
}

function placement(map: WorldMap, point: Tile, kind: Kind, facing: number) {
  const r = (footprint(kind) - 1) / 2
  const occupied = objectCells(map)
  for (let z = point.z - r; z <= point.z + r; z++) {
    for (let x = point.x - r; x <= point.x + r; x++) {
      if (!inBounds(map, x, z) || 'wm'.includes(map.terrain[z][x])) return 'Place the entire footprint on land.'
      if (map.spawn.x === x && map.spawn.z === z) return 'Move the spawn before building here.'
      if (map.axes?.some(axe => axe.x === x && axe.z === z)) return 'Clear the axe before building here.'
      const other = occupied.get(z * map.terrain[0].length + x)
      if (other && (other.x !== point.x || other.z !== point.z || !isBuilding(other.kind)))
        return 'Clear the building footprint first.'
    }
  }
  const objects = map.objects.filter(o => o.x !== point.x || o.z !== point.z)
  objects.push({ ...point, kind, ...(facing ? { facing } : {}) })
  if (!map.heights) return { objects }
  const stride = map.terrain[0].length + 1
  const key = point.z * stride + point.x
  const { locked, pads } = heightConstraints({ ...map, objects })
  const pad = pads.get(key)!
  let level = locked.has(key) ? 0 : undefined
  for (const obj of map.objects) {
    if (footprint(obj.kind) === 1 || !pad.has(obj.z * stride + obj.x)) continue
    const existing = cornerHeight(map, obj.x, obj.z)
    if (level !== undefined && level !== existing)
      return locked.has(key) ? 'Level the adjoining foundation to 0 before building near water.'
        : 'Level adjoining buildings to the same height first.'
    level = existing
  }
  return { objects, pad, level }
}

export function buildingError(map: WorldMap, point: Tile, kind: Kind, facing = 0) {
  const proposed = placement(map, point, kind, facing)
  return typeof proposed === 'string' ? proposed : ''
}

export function arrival(map: WorldMap, area: Rect) {
  const cx = area.x + (area.w - 1) / 2
  const cz = area.z + (area.h - 1) / 2
  const width = map.terrain[0].length
  const occupied = objectCells(map)
  let best = Infinity
  let spawn
  for (let z = area.z; z < area.z + area.h; z++) {
    for (let x = area.x; x < area.x + area.w; x++) {
      const dist = (x - cx) ** 2 + (z - cz) ** 2
      if (dist < best && inBounds(map, x, z) && !'wm'.includes(map.terrain[z][x]) && !occupied.has(z * width + x)) {
        best = dist
        spawn = { x, z }
      }
    }
  }
  if (!spawn) return 'Choose open land for the spawn.'
  map.spawn = spawn
  if (area.w * area.h > 1) map.arrival = area
  else delete map.arrival
  return ''
}

function random(x: number, z: number, seed: number) {
  let n = Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ Math.imul(seed, 83492791)
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

export function paint(map: WorldMap, point: Tile, tool: Brush, size: number, options?: Options) {
  return stroke(map, point, point, tool, size, false, options)
}

export function stroke(map: WorldMap, from: Tile, to: Tile, tool: Brush, size: number, path = false,
  { shape = 'brush', density = 100, seed = 1, facing = 0 }: Options = {}) {
  if (tool === 'spawn') return arrival(map, rectangle(to, to))
  if (tool === 'axe') {
    if (!open(map, to.x, to.z)) return 'Place axes on open ground.'
    map.axes ??= []
    if (!map.axes.some(axe => axe.x === to.x && axe.z === to.z)) map.axes.push({ ...to })
    return ''
  }
  if (isBuilding(tool)) {
    const proposed = placement(map, to, tool, facing)
    if (typeof proposed === 'string') return proposed
    map.objects = proposed.objects
    if (map.heights && proposed.pad && proposed.level !== undefined) {
      const stride = map.terrain[0].length + 1
      for (const key of proposed.pad) map.heights[Math.floor(key / stride)][key % stride] = proposed.level
    }
    normalizeHeights(map)
    return ''
  }
  const object = kinds.includes(tool as Kind)
  const wild = wilderness.includes(tool)
  const blocked = tool === 'w' || tool === 'm'
  const width = map.terrain[0].length
  const prior = tool.length === 1 && map.heights && map.objects.some(o => footprint(o.kind) > 1)
    ? { terrain: map.terrain.slice(), joins: map.joins, axes: map.axes?.slice() } : undefined
  const occupied = object || blocked || tool === 'erase' ? objectCells(map) : new Map<number, MapObject>()
  const removed = new Set<MapObject>()
  let message = ''
  let changed = false
  function apply(x: number, z: number) {
    if (!inBounds(map, x, z)) return
    const key = z * width + x
    const old = occupied.get(key)
    const row = map.terrain[z]
    const spawn = map.spawn.x === x && map.spawn.z === z
    if (object && density < 100 && (old || spawn || row[x] !== 'g' || random(x, z, seed) >= density / 100)) return
    if ((object || blocked) && spawn) {
      message = 'Move the spawn before blocking this tile.'
      return
    }
    if (old && isBuilding(old.kind) && tool !== 'erase') {
      message = 'Erase the building before blocking its footprint.'
      return
    }
    if (wild || tool === 'm') {
      for (let j = Math.max(0, z - 1); j <= Math.min(z + 1, map.terrain.length - 1); j++) {
        for (let i = Math.max(0, x - 1); i <= Math.min(x + 1, width - 1); i++) {
          if (wild) {
            if (map.terrain[j][i] !== 'm') continue
            message = 'Leave one tile clear beside mountains.'
            return
          }
          const neighbor = occupied.get(j * width + i)
          if (neighbor && wilderness.includes(neighbor.kind)) removed.add(neighbor)
        }
      }
    }
    if (map.axes && (tool === 'erase' || object || blocked)) {
      const i = map.axes.findIndex(axe => axe.x === x && axe.z === z)
      if (i !== -1) map.axes.splice(i, 1)
      if (!map.axes.length) delete map.axes
    }
    if (object) {
      if ('wm'.includes(row[x])) {
        message = 'Objects need land.'
        return
      }
      const obj = { x, z, kind: tool as Kind, ...(facing ? { facing } : {}) }
      if (old) removed.add(old)
      occupied.set(key, obj)
      map.objects.push(obj)
    } else {
      if (old) removed.add(old)
      if (tool !== 'erase' && tool !== row[x]) {
        map.terrain[z] = row.slice(0, x) + tool + row.slice(x + 1)
        changed = true
      }
    }
  }
  if (shape === 'rect' || shape === 'ellipse') {
    const { x, z, w, h } = rectangle(from, to)
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++)
        if (shape === 'rect' || ((2 * i + 1 - w) / w) ** 2 + ((2 * j + 1 - h) / h) ** 2 <= 1)
          apply(x + i, z + j)
  } else {
    const dx = to.x - from.x
    const dz = to.z - from.z
    const length = Math.max(Math.abs(dx), Math.abs(dz), 1)
    const r = (size - 1) / 2
    let previous = from
    for (let i = shape === 'line' ? 0 : 1; i <= length; i++) {
      const x = Math.round(from.x + (dx * i) / length)
      const z = Math.round(from.z + (dz * i) / length)
      const fresh = map.terrain[z]?.[x] !== tool
      for (let j = z - r; j <= z + r; j++)
        for (let k = x - r; k <= x + r; k++) apply(k, j)
      const next = { x, z }
      if (path && tool.length === 1) connectPath(map, previous, next, tool as Ground, fresh)
      previous = next
    }
  }
  if (changed && prior) {
    const { locked, pads } = heightConstraints(map)
    const stride = width + 1
    for (const key of pads.keys()) {
      if (!locked.has(key) || !cornerHeight(map, key % stride, Math.floor(key / stride))) continue
      map.terrain = prior.terrain
      if (prior.axes) map.axes = prior.axes
      if (prior.joins) map.joins = prior.joins
      else delete map.joins
      return 'Level the adjoining foundation to 0 before changing the shoreline.'
    }
  }
  if (removed.size) map.objects = map.objects.filter(o => !removed.has(o))
  if (changed) {
    pruneJoins(map)
    normalizeHeights(map)
  }
  return message
}

export function blank(map: WorldMap, width: number, height: number): WorldMap {
  return {
    version: 1, name: map.name,
    terrain: Array(height).fill('g'.repeat(width)), objects: [],
    spawn: { x: Math.floor(width / 2), z: Math.floor(height / 2) },
  }
}

export function resize(map: WorldMap, width: number, height: number) {
  if (map.spawn.x >= width || map.spawn.z >= height)
    throw new Error('Move the spawn inside the new bounds first.')
  map.terrain = Array.from({ length: height }, (_, z) =>
    (map.terrain[z] ?? '').slice(0, width).padEnd(width, 'g')
  )
  map.objects = map.objects.filter((o) => {
    const radius = (footprint(o.kind) - 1) / 2
    return inBounds(map, o.x + radius, o.z + radius)
  })
  if (map.axes) {
    map.axes = map.axes.filter(axe => inBounds(map, axe.x, axe.z))
    if (!map.axes.length) delete map.axes
  }
  pruneJoins(map)
  normalizeHeights(map)
}
