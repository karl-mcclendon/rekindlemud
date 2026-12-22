import { underBridges } from './bridges.ts'
import { doorway, footprint, hasDoor } from './footprint.ts'
import type { WorldMap } from './world.ts'

export const minHeight = -6
export const maxHeight = 12

export function cornerHeight(map: WorldMap, x: number, z: number) {
  return map.heights?.[z]?.[x] ?? 0
}

export function heightAt(map: WorldMap, x: number, z: number) {
  const h = map.heights
  if (!h) return 0
  x = Math.max(0, Math.min(h[0].length - 1, x + 0.5))
  z = Math.max(0, Math.min(h.length - 1, z + 0.5))
  const i = Math.min(Math.floor(x), h[0].length - 2)
  const j = Math.min(Math.floor(z), h.length - 2)
  const u = x - i, v = z - j
  const ne = h[j][i + 1], sw = h[j + 1][i]
  if (u + v <= 1) {
    const nw = h[j][i]
    return nw + (ne - nw) * u + (sw - nw) * v
  }
  const se = h[j + 1][i + 1]
  return se + (sw - se) * (1 - u) + (ne - se) * (1 - v)
}

export function heightConstraints(map: WorldMap) {
  const rows = underBridges(map.terrain), width = rows[0].length, stride = width + 1
  const locked = new Set<number>()
  const pads = new Map<number, Set<number>>()
  function tile(set: Set<number>, x: number, z: number) {
    if (x < 0 || z < 0 || x >= width || z >= rows.length) return
    const i = z * stride + x
    set.add(i).add(i + 1).add(i + stride).add(i + stride + 1)
  }
  for (let z = 0; z < rows.length; z++) {
    for (let x = 0; x < width; x++) {
      const shore = (rows[z][x - 1] === 'w' || rows[z][x + 1] === 'w') &&
        (rows[z - 1]?.[x] === 'w' || rows[z + 1]?.[x] === 'w')
      if (rows[z][x] === 'w' || shore) tile(locked, x, z)
    }
  }
  for (const obj of map.objects) {
    const r = (footprint(obj.kind) - 1) / 2
    if (!r) continue
    const corners = new Set<number>()
    for (let z = obj.z - r; z <= obj.z + r; z++)
      for (let x = obj.x - r; x <= obj.x + r; x++) tile(corners, x, z)
    if (hasDoor(obj.kind)) {
      const door = doorway(obj)
      tile(corners, door.x, door.z)
    }
    const neighbors = new Set<Set<number>>()
    for (const i of corners) {
      const pad = pads.get(i)
      if (pad) neighbors.add(pad)
    }
    let group = new Set<number>()
    for (const pad of neighbors) if (pad.size > group.size) group = pad
    neighbors.add(corners)
    for (const pad of neighbors) {
      if (pad === group) continue
      for (const i of pad) {
        group.add(i)
        pads.set(i, group)
      }
    }
  }
  for (const pad of new Set(pads.values())) {
    if (Array.from(pad).some(i => locked.has(i))) for (const i of pad) locked.add(i)
  }
  return { locked, pads }
}

export function normalizeHeights(map: WorldMap) {
  if (!map.heights) return
  const stride = map.terrain[0].length + 1
  const depth = map.terrain.length + 1
  if (map.heights.length !== depth || map.heights[0].length !== stride) {
    map.heights = Array.from({ length: depth }, (_, z) =>
      Array.from({ length: stride }, (_, x) => cornerHeight(map, x, z)))
  }
  const h = map.heights
  const { locked, pads } = heightConstraints(map)
  for (const i of locked) h[Math.floor(i / stride)][i % stride] = 0
  for (const pad of new Set(pads.values())) {
    const heights = Array.from(pad, i => h[Math.floor(i / stride)][i % stride]).sort((a, b) => a - b)
    const level = heights[Math.floor(heights.length / 2)]
    for (const i of pad) h[Math.floor(i / stride)][i % stride] = level
  }
  if (!h.some(row => row.some(y => y !== 0))) delete map.heights
}

export function validateHeights(map: WorldMap) {
  const h = map.heights
  if (h === undefined) return
  const stride = map.terrain[0].length + 1
  const depth = map.terrain.length + 1
  if (!Array.isArray(h) || h.length !== depth || h.some(row => !Array.isArray(row) || row.length !== stride))
    throw new Error(`Expected a ${stride} × ${depth} grid of corner heights.`)
  for (const [z, row] of h.entries()) {
    for (const [x, y] of row.entries()) {
      if (!Number.isFinite(y) || y < minHeight || y > maxHeight || Math.round(y * 100) / 100 !== y)
        throw new Error(`Height at ${x}, ${z} must be ${minHeight} to ${maxHeight} with up to two decimal places.`)
    }
  }
  const { locked, pads } = heightConstraints(map)
  for (const i of locked) {
    const x = i % stride, z = Math.floor(i / stride)
    if (h[z][x] !== 0) throw new Error(`Water, banks and bridges must be at height 0 at ${x}, ${z}.`)
  }
  for (const pad of new Set(pads.values())) {
    let level: number | undefined
    for (const i of pad) {
      const x = i % stride, z = Math.floor(i / stride)
      level ??= h[z][x]
      if (level !== h[z][x]) throw new Error(`Buildings and their entrances must be level at ${x}, ${z}.`)
    }
  }
}
