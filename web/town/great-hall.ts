import type { Shapes, Point } from './geometry.ts'
import { ashlar } from './hall-craft.ts'
import { windowBay } from './timber-house.ts'
import { tint, TAU } from './geometry.ts'
import { lantern } from './furnishings.ts'
import { sweep, slates, dormer } from './slate.ts'
import { windowBox, vines } from './garden.ts'
import { sign } from './harvest-stall.ts'
import { birdFinial, carvedPost, foundation, lintel, postBase, strap } from './carving.ts'
import { chimney } from './houses.ts'

const oak = 0x5c3826,
  heartwood = 0x8d502c,
  stone = 0x958169,
  iron = 0x292326,
  bronze = 0xad7844
const sides = [-1, 1]
export const hallStandard = { x: -3.34, y: 5.12, z: 6.65, width: 1.82 }
export const hall = { w: 6.65, height: 6.35, rise: 4.32, front: 5.7, depth: 12.51 }
export const wing = { w: 3.65, height: 4.29, rise: 2.66, front: 3.49, depth: 7.36 }

export function hallSteps(g: Shapes, back: number) {
  g.block(0, 0.071, hall.front + 0.868, 5.097, 0.142, 1.72, 0x766957)
  for (let j = 0; j < 2; j++) {
    const y = j * 0.2
    const front = hall.front + 1.78 - j * 0.34
    const width = 5.28 - j * 0.379
    for (let i = -2; i <= 2; i++) {
      const x = (width * i) / 5
      const wear = Math.abs(i) === 2 ? 0 : i === 0 ? 0.044 : 0.018
      const depth = front - wear - back
      ashlar(g, x, y, back + depth / 2, width / 5 - 0.011, 0.2 - wear * 0.53, depth, 0xb9aa91, 0.064 + wear)
    }
  }
}

export function gate(g: Shapes, s: number) {
  for (let i = 0; i < 6; i++) {
    g.box(s * (0.144 + i * 0.267), 1.91, 0.254, 0.261, 3.22, 0.117, tint(0x764029, 0.18))
  }
  for (const y of [0.893, 2.762]) strap(g, s, y)
  for (const y of [0.469, 3.36]) g.box(s * 0.819, y, 0.344, 1.576, 0.091, 0.064, iron)
  const x = s * 0.52
  g.box(x, 1.89, 0.34, 0.186, 0.186, 0.062, iron, 0, 0, Math.PI / 4)
  const at = (i: number): Point => [
    x + 0.146 * Math.sin((TAU * i) / 12),
    1.754 + 0.15 * Math.cos((TAU * i) / 12),
    0.416,
  ]
  for (let i = 0; i < 12; i++) g.beam(at(i), at(i + 1), 0.037, bronze)
  g.box(x, 1.895, 0.382, 0.082, 0.075, 0.112, bronze)
}
function lintelFrame(g: Shapes) {
  g.box(0, 3.68, 0.18, 3.92, 0.307, 0.48, oak)
  g.box(0, 3.89, 0.225, 4.12, 0.112, 0.602, heartwood)
}

export function sheaf(g: Shapes, size: number) {
  const gold = 0xc49251
  const point = (x: number, y: number): Point => [x * size, y * size, 0]
  g.beam(point(0, -0.55), point(0, 0.59), size * 0.071, gold)
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      const y = i * 0.221 - 0.31
      const reach = 0.86 - 0.197 * i
      const root = point(0, y)
      const joint = point(s * reach * 0.69, y + 0.156)
      const tip = point(s * reach, y + 0.43)
      g.beam(root, joint, 0.065 * size, gold)
      g.beam(joint, tip, 0.046 * size, gold)
      g.face([tip, joint, point(s * reach * 0.985, y + 0.234)], 0xe4bc74)
      g.beam(joint, point(s * reach * 1.24, y + 0.227), 0.041 * size, gold)
    }
    g.beam(point(0, -0.39), point(s * 0.34, -0.56), 0.055 * size, gold)
  }
  g.box(0, 0.63 * size, 0, 0.156 * size, 0.156 * size, 0.06, gold, 0, 0, Math.PI / 4)
}

function rose(g: Shapes, r: number) {
  const p = (i: number, t: number, z: number): Point => [
    r * t * Math.cos((TAU * i) / 32),
    r * t * Math.sin((TAU * i) / 32),
    z,
  ]
  for (let i = 0; i < 32; i++) {
    g.face([[0, 0, 0.035], p(i, 1, 0.035), p(i + 1, 1, 0.035)], tint(0xff8a33, 0.182).multiplyScalar(2.1))
    g.beam(p(i, 1, 0.096), p(i + 1, 1, 0.096), 0.16, oak, 0.214)
    g.beam(p(i, 0.845, 0.108), p(i + 1, 0.845, 0.108), 0.045, bronze)
    if (i % 4 === 0) {
      g.beam(p(i, 0.18, 0.096), p(i, 1, 0.096), 0.062, oak)
      for (const s of sides) g.beam(p(i, 0.386, 0.112), p(i + s * 2, 0.85, 0.112), 0.032, oak)
    }
  }
  g.box(0, 0, 0.118, r * 0.348, r * 0.348, 0.123, oak, 0, 0, Math.PI / 4)
  g.box(0, 0, 0.201, r * 0.17, r * 0.17, 0.084, bronze, 0, 0, Math.PI / 4)
}

function crest(g: Shapes, size: number) {
  for (const s of sides) {
    const p = (x: number, y: number): Point => [s * x * size, y * size, 0]
    g.beam(p(-0.59, -0.34), p(0.58, 0.44), 0.184 * size, heartwood, 0.25)
    g.local(s * 0.62 * size, 0.377 * size, 0, s === 1 ? 0 : Math.PI, () => birdFinial(g, size * 0.911))
  }
}

function porch(g: Shapes) {
  g.box(0, 1.936, 0.482, 3.385, 3.248, 0.963, 0x35211b)
  g.local(0, 0, 0.847, 0, () => lintelFrame(g))
  for (const s of sides) {
    const x = s * 2.047
    g.box(s * 1.789, 2.102, 0.759, 0.253, 3.618, 1.14, oak)
    postBase(g, x, 1.286, 0.76)
    carvedPost(g, x, 1.286, 1.074, 3.711, 0.601)
    g.box(x, 4.052, 0.77, 0.614, 0.421, 1.85, oak)
    g.beam([x, 2.858, 1.411], [s * 1.011, 3.908, 1.411], 0.253, heartwood)
    g.beam([x, 3.151, 1.408], [s * 1.544, 3.987, 1.408], 0.242, oak)
    g.box(x, 3.09, 1.58, 0.089, 0.099, 0.372, iron)
    g.box(x, 2.932, 1.739, 0.041, 0.314, 0.046, iron)
    lantern(g, x, 2.584, 1.739)
  }
  g.box(0, 4.159, 1.279, 4.69, 0.31, 0.342, oak)
  for (let i = -10; i <= 10; i++) {
    const h = sweep((Math.abs(i) * 0.217) / 2.56, 1.746)
    g.box(i * 0.217, 4.26 + h / 2, 1.674, 0.209, h, 0.19, tint(0x255753, 0.21))
  }
  g.local(0, 0, -0.136, 0, () => lintel(g))
  g.local(0, 4.934, 1.836, 0, () => sheaf(g, 0.81))
  g.local(0, 4.213, 0.753, 0, () => slates(g, 2.56, 1.746, 1.75))
  g.local(0, 5.968, 1.698, 0, () => crest(g, 0.68))
}

function structure(g: Shapes, plan: typeof hall) {
  const main = plan === hall
  const { w, height, rise, front, depth } = plan
  const run = w + 0.36
  const center = front - depth / 2
  g.shade(0, 0, center, 3 * w, 1.5 * depth)
  g.box(0, height / 2, center, 2 * w - 0.12, height, depth - 0.14, 0x211c1a)
  function face(width: number, entry: boolean, gable: boolean) {
    const count = Math.ceil(width / 0.275)
    for (let i = 0; i < count; i++) {
      const x = width * ((i + 0.5) / count - 0.5)
      const h = height + (gable ? sweep(Math.abs(x) / run, rise) : 0)
      g.box(x, h / 2, 0, width / count - 0.009, h, 0.16, tint(0x73442b, 0.18))
    }
    if (gable) {
      for (const s of sides) {
        for (let i = 0; i < 12; i++) {
          const a = (i * w) / 12,
            b = ((i + 1) * w) / 12
          g.face(
            [
              [s * a, height, 0.087],
              [s * b, height, 0.087],
              [s * b, height + sweep(b / run, rise), 0.087],
              [s * a, height + sweep(a / run, rise), 0.087],
            ],
            0xcdab78
          )
        }
      }
    }
    foundation(g, width, entry ? (main ? 1.65 : 0.581) : 0, entry)
    g.box(0, height - 0.118, 0.114, width + 0.19, 0.32, 0.32, oak)
    if (!main && entry) {
      g.box(0, 2.531, 0.179, 1.436, 0.178, 0.323, oak)
      for (const s of sides) g.box(s * 0.578, 1.383, 0.161, 0.161, 2.252, 0.277, oak)
    }
    for (const s of sides) {
      const x = s * (width / 2 - 0.123)
      g.box(x, height / 2 + 0.26, 0.113, 0.297, height - 0.46, 0.354, oak)
      postBase(g, x, 0.147, 0.568)
      g.beam([x, height - 1.09, 0.16], [x - s * 1.04, height - 0.133, 0.16], 0.196, oak)
    }
    const bays = entry ? (main ? [3.42, 5.55] : [2.12]) : width >= 12 ? [1.82, 5.03] : [width * 0.249]
    for (const s of sides) {
      for (const bay of bays) {
        if (entry && main && bay < 4 && s < 0) continue
        const tall = main ? 1.89 : 1.43
        for (const d of sides)
          g.local(s * bay + d * 0.344, main ? 2.77 : 2.29, 0.091, 0, () => windowBay(g, 0.46, tall))
        const sill = main ? 1.75 : 1.5
        g.box(s * bay, sill, 0.209, 1.47, 0.141, 0.397, heartwood)
        if (entry) {
          for (const d of sides) {
            const u = s * bay + d * 0.882
            g.local(u, sill + tall / 2 + 0.089, 0.136, -d * 0.28, () => {
              for (const t of sides) g.box(t * 0.087, 0, 0, 0.166, tall, 0.096, tint(0x365b54, 0.24))
              for (const t of sides) g.box(0, t * tall * 0.363, 0.067, 0.372, 0.08, 0.063, 0x26403e)
            })
          }
          if (bay > 4 || !main) g.local(s * bay, sill - 0.204, 0.39, 0, () => windowBox(g))
        }
      }
      const posts = entry ? (main ? [1.864, 4.79] : [0.84]) : width >= 12 ? [3.6] : []
      for (const post of posts) {
        const x = s * post
        postBase(g, x, 0.219, 0.618)
        if (entry && main) carvedPost(g, x, 0.233, 1.05, height - 0.315, 0.477)
        else g.box(x, (height + 0.98) / 2, 0.206, 0.36, height - 0.85, 0.407, oak)
        for (const d of sides)
          g.beam([x, height - 1.39, 0.211], [x + d * 1.16, height - 0.139, 0.211], 0.222, heartwood)
        for (const y of [1.088, height - 1.36, height - 0.117])
          g.box(x, y, 0.412, 0.083, 0.083, 0.053, bronze, 0, 0, Math.PI / 4)
      }
    }
    if (entry && main) porch(g)
    if (gable) {
      for (const s of sides) {
        g.beam([0, height + rise * 0.774, 0.159], [s * w * 0.672, height, 0.159], 0.211, oak)
        for (const f of [0.428, 0.695])
          g.box(s * w * f, height + sweep((w * f) / run, rise) / 2, 0.15, 0.166, sweep((w * f) / run, rise), 0.226, oak)
        if (main) g.local(s * 2.084, height + 0.758, 0.171, 0, () => windowBay(g, 0.48, 0.921))
      }
      const radius = main ? 1.092 : 0.74
      g.local(0, height + radius + 0.36, 0.241, 0, () => rose(g, radius))
    }
  }
  g.local(0, 0, front, 0, () => face(2 * w, true, true))
  g.local(0, 0, 2 * center - front, Math.PI, () => face(2 * w, false, true))
  for (const s of sides) g.local(s * w, 0, center, (s * Math.PI) / 2, () => face(depth, false, false))
  g.local(0, height, center, 0, () => slates(g, run, rise, depth + 1.06))
  g.local(0, height + rise, front + 0.658, 0, () => crest(g, main ? 1.27 : 0.849))
}

export function greatHall(g: Shapes) {
  structure(g, hall)
  g.local(-5.74, 6.885, 2.69, -Math.PI / 2, () => dormer(g))
  g.local(-6.42, 0, hall.front + 0.351, 0, () => vines(g))
  const { x, y, z, width } = hallStandard
  g.box(x, y, z, width + 0.26, 0.081, 0.091, oak)
  for (const s of sides) {
    g.beam([x + s * 0.689, y + 0.26, hall.front + 0.14], [x + s * 0.689, y, z], 0.055, iron)
    g.box(x + s * (width / 2 + 0.149), y, z, 0.108, 0.108, 0.108, bronze)
  }
}

export function hallWing(g: Shapes) {
  structure(g, wing)
  g.local(3.29, 3.86, wing.front + 0.426, -Math.PI / 2, () => sign(g))
  const { x, z, y } = chimney('hall')!
  for (let i = 0; i < 10; i++)
    ashlar(g, x, y - 3.77 + i * 0.346, z, 0.94, 0.35, 0.977, i % 3 === 0 ? 0x825242 : 0x977361, 0.049)
  for (const k of [0, 1]) g.box(x, y - 0.348 - 0.32 * k, z, 1.162 - 0.106 * k, 0.185, 1.173 - 0.106 * k, 0x664d44)
  for (const s of sides) {
    g.box(x + s * 0.39, y - 0.149, z, 0.179, 0.29, 0.94, stone)
    g.box(x, y - 0.149, z + s * 0.397, 0.61, 0.29, 0.188, stone)
  }
}
