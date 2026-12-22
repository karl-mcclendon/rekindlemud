import { cornerHeight, heightConstraints, maxHeight, minHeight } from '../web/elevation.ts'
import type { Tile } from '../web/protocol.ts'
import type { WorldMap } from '../web/world.ts'
import { rectangle, type Shape } from './paint.ts'

export type HeightTool = 'raise' | 'lower' | 'smooth' | 'level'
export type HeightBrush = {
  tool: HeightTool
  size: number
  shape?: Shape
  step?: number
  strength?: number
  target?: number
}

export function inCorners(map: WorldMap, { x, z }: Tile) {
  return x >= 0 && z >= 0 && x <= map.terrain[0].length && z <= map.terrain.length
}

export function maxGrade(map: WorldMap, { x, z }: Tile) {
  const h = map.heights
  if (!h) return 0
  let steepest = 0
  for (let j = Math.max(0, z - 1); j <= z && j + 1 < h.length; j++)
    for (let i = Math.max(0, x - 1); i <= x && i + 1 < h[0].length; i++) {
      const nw = h[j][i], ne = h[j][i + 1], sw = h[j + 1][i], se = h[j + 1][i + 1]
      if (x === i || z === j) steepest = Math.max(steepest, Math.hypot(ne - nw, sw - nw))
      if (x === i + 1 || z === j + 1) steepest = Math.max(steepest, Math.hypot(se - sw, se - ne))
    }
  return steepest
}

function average(map: WorldMap, x: number, z: number) {
  let sum = 0
  let n = 0
  for (let j = Math.max(0, z - 1); j <= Math.min(z + 1, map.terrain.length); j++)
    for (let i = Math.max(0, x - 1); i <= Math.min(x + 1, map.terrain[0].length); i++) {
      sum += cornerHeight(map, i, j)
      n++
    }
  return sum / n
}

export function heightStroke(map: WorldMap, start: Tile,
  { tool, size, shape = 'brush', step = 0.25, strength = 0.5, target = 0 }: HeightBrush,
  { locked, pads } = heightConstraints(map)) {
  const width = map.terrain[0].length + 1
  const depth = map.terrain.length + 1
  const weights = new Map<number, number>()
  const box = shape === 'rect' || shape === 'ellipse'
  const radius = box ? 0 : size / 2
  let from = start

  return (to: Tile) => {
    if (shape !== 'brush') weights.clear()
    const { x, z, w, h } = rectangle(from, to)
    const dx = to.x - from.x
    const dz = to.z - from.z
    for (let j = Math.max(0, Math.ceil(z - radius)); j < Math.min(depth, z + h + radius); j++) {
      for (let i = Math.max(0, Math.ceil(x - radius)); i < Math.min(width, x + w + radius); i++) {
        let weight = 1
        if (box) {
          if (shape === 'ellipse' && ((2 * (i - x) + 1 - w) / w) ** 2 + ((2 * (j - z) + 1 - h) / h) ** 2 > 1) continue
        } else {
          const t = Math.min(1, Math.max(0, ((i - from.x) * dx + (j - from.z) * dz) / (dx * dx + dz * dz || 1)))
          const d = Math.hypot(i - from.x - dx * t, j - from.z - dz * t)
          if (size === 1 ? d > Math.SQRT1_2 : d >= radius) continue
          const u = size === 1 ? 0 : Math.max(0, (d / radius - 0.4) / 0.6)
          weight = 1 - u * u * (3 - 2 * u)
          if (pads.has(j * width + i) && d > 0.5) weight = 0
        }
        const key = j * width + i
        weights.set(key, Math.max(weights.get(key) ?? 0, weight))
      }
    }
    if (shape === 'brush') from = to

    let heights = map.heights
    const held = new Set<number>()
    const foundations = new Set<Set<number>>()
    const leveled = new Set<Set<number>>()

    function set(i: number, j: number, value: number) {
      const y = Math.round(Math.max(minHeight, Math.min(maxHeight, value)) * 100) / 100
      if (y === cornerHeight(map, i, j)) return
      if (!heights) heights = Array.from({ length: depth }, () => Array(width).fill(0))
      if (heights === map.heights) heights = heights.slice()
      if (heights[j] === map.heights?.[j]) heights[j] = heights[j].slice()
      heights[j][i] = y
    }

    for (const [key, weight] of weights) {
      const pad = pads.get(key)
      if (pad) foundations.add(pad)
      if (locked.has(key)) {
        held.add(key)
        continue
      }
      if (pad) {
        if (tool === 'level' && weight && !leveled.has(pad)) {
          leveled.add(pad)
          for (const corner of pad) set(corner % width, Math.floor(corner / width), target)
        }
        continue
      }
      const i = key % width
      const j = Math.floor(key / width)
      const y = cornerHeight(map, i, j)
      const delta = tool === 'level' ? target - y
        : tool === 'smooth' ? (average(map, i, j) - y) * strength
        : tool === 'raise' ? step : -step
      set(i, j, y + delta * weight)
    }
    const boundary: [number, number, number, number][] = []
    function editable(key: number) {
      const pad = pads.get(key)
      return weights.has(key) && !locked.has(key) && (!pad || leveled.has(pad))
    }
    if (heights !== map.heights) {
      for (const key of held) {
        const i = key % width, j = Math.floor(key / width)
        for (const side of [-1, 1]) {
          const x = i + side / 2, z = j + side / 2
          if (x > 0 && x < width - 1 && editable(key + side))
            boundary.push([x, Math.max(0, j - 0.5), x, Math.min(depth - 1, j + 0.5)])
          if (z > 0 && z < depth - 1 && editable(key + side * width))
            boundary.push([Math.max(0, i - 0.5), z, Math.min(width - 1, i + 0.5), z])
        }
      }
    }
    return { heights, held, boundary, foundations, leveled }
  }
}

export type HeightEdit = ReturnType<ReturnType<typeof heightStroke>>
