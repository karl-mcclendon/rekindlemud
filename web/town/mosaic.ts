import type { Color } from 'three/webgpu'
import type { Shapes, Point } from './geometry.ts'
import { TAU, tint, pick, rand } from './geometry.ts'
import { kestrel, type Pair } from './carving.ts'

const paving = [0x7c7060, 0x92826b, 0x7f7166, 0x756757, 0x918064, 0x847366]
const chalk = 0xb7a78b,
  red = 0x975438,
  blue = 0x515958

function slab(g: Shapes, points: Pair[], h: number, tone: Color, bevel: number) {
  const [cx, cz] = points.reduce(([u, v], [x, z]) => [u + x / points.length, v + z / points.length], [0, 0])
  const rim = points.map<Point>(([x, z]) => [x, h - bevel, z])
  const top = points.map<Point>(([x, z]) => [x + (cx - x) * bevel * 3, h, z + (cz - z) * bevel * 3])
  const wall = tone.clone().multiplyScalar(0.52)
  const edge = tone.clone().multiplyScalar(1.083)
  for (let i = 0; i < rim.length; i++) {
    const j = (i + 1) % rim.length
    const a = rim[i],
      b = rim[j]
    g.face([a, b, [b[0], -0.055, b[2]], [a[0], -0.055, a[2]]], wall)
    g.face([a, top[i], top[j], b], edge)
    g.face([top[i], [cx, h, cz], top[j]], tone)
  }
}

function ring(g: Shapes, start: number, end: number, count: number, tones: number[], age: number) {
  const p = (a: number, r: number): Pair => [Math.cos((a * TAU) / count) * r, Math.sin((a * TAU) / count) * r]
  for (let i = 0; i < count; i++) {
    const lo = i + 0.014,
      hi = i + 0.981
    const wear = age * Math.max(0, Math.sin((i * TAU) / count + 0.16))
    if (wear > 0.47 && rand(0, 1) < wear * 0.22) continue
    const r = end - rand(0, 0.031 + wear * 0.082)
    const h = rand(0.043, 0.057) - wear * rand(0.016, 0.051)
    slab(
      g,
      [p(lo, start), p(lo, r - 0.019), p(lo + 0.081, r), p(hi - 0.1, r), p(hi, r - 0.023), p(hi, start)],
      h,
      tint(tones[i % tones.length], 0.192),
      0.009
    )
  }
}

function contains(points: Pair[], x: number, v: number) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = points[i],
      [c, d] = points[j]
    if (b > v !== d > v && x < a + ((c - a) * (v - b)) / (d - b)) inside = !inside
  }
  return inside
}

export function mosaic(g: Shapes) {
  const tiles: { shade: number; points: Pair[] }[] = []
  kestrel((shade, points) => tiles.push({ shade, points }))
  const n = 29,
    step = 1.315 / n
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const x = i * step,
        z = j * step
      const r = Math.hypot(x, z)
      if (r > 1.315) continue
      const wear = Math.max(0, Math.sin(4 * x + 3 * z) + Math.cos(5 * z - 2 * x) - 0.793)
      const tile = tiles.find(t => contains(t.points, x / 1.133, (-z - 0.055) / 1.453))
      const material = tile ? (tile.shade ? 0xe0c18c : 0xcb9d69) : blue
      const worn = rand(0, 1) < 0.019 + 0.192 * wear
      const col = tint(worn ? pick(paving) : material, 0.237)
      const h = 0.039 - 0.025 * wear
      const a = step * 0.486
      g.face(
        [
          [x - a, h, z - a],
          [x + a, h, z - a],
          [x + a, h, z + a],
          [x - a, h, z + a],
        ],
        col
      )
    }
  ring(g, 1.313, 1.398, 52, [chalk], 0)
  ring(g, 1.394, 1.568, 44, [red, red, 0xa46849, red], 0.182)
  ring(g, 1.561, 1.68, 48, [chalk, 0xa38c71], 0.28)
  ring(g, 1.675, 2.061, 32, paving, 1)
}
