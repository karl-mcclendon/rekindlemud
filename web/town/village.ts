import { furnace, toolRack } from './smithy.ts'
import type { fenceLinks } from '../fence-links.ts'
import { footprint, type Kind } from '../world.ts'
import { houses, type House } from './houses.ts'
import { gate, hall, greatHall, hallSteps, hallWing, wing } from './great-hall.ts'
import { ashlar, wings } from './hall-craft.ts'
import { tradeStock } from './trade-stock.ts'
import { herbs } from './garden.ts'
import { wallFront, roof, timberHouse, windowBay } from './timber-house.ts'
import { pick, tint, TAU, type Point, type Shapes } from './geometry.ts'
import {
  amber,
  awning,
  barrel,
  brass,
  cedar,
  crate,
  furnishings,
  goods,
  iron,
  lantern,
  linen,
  timber,
  woodpile,
} from './furnishings.ts'

const sides = [-1, 1]
const hingeX = -0.493
export function doorHinge(kind: House) {
  if (kind === 'greathall') return { x: -1.607, z: hall.front + 1.101 }
  const face = kind === 'hall' ? wing.front : wallFront(kind)
  return { x: hingeX, z: face + 0.16 }
}

function well(g: Shapes) {
  g.shade(0, 0, 0, 4.7)
  const water: Point[] = []
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12
    water.push([0.83 * Math.sin(a), 0.72, 0.83 * Math.cos(a)])
    g.local(0, (i % 2) * 0.006, 0, (i * TAU) / 12, () => {
      g.block(0, 0.087, 1.128, 0.676, 0.174, 0.405, tint(0x726f65))
      g.block(0, 0.329, 0.951, 0.539, 0.309, 0.355, tint(0x7d8186, 0.25))
      g.block(0, 0.876, 0.958, 0.561, 0.163, 0.475, tint(0x837d73))
      g.local(0, 0, 0, TAU / 24, () => g.block(0, 0.64, 0.951, 0.544, 0.312, 0.355, tint(0x8e8a7f, 0.2)))
    })
  }
  g.face(water, 0x253e4a)
  for (const side of sides) {
    g.box(0, 1.873, side * 0.988, 0.226, 1.912, 0.233, timber)
    g.box(0, 1.014, side * 0.988, 0.278, 0.137, 0.286, iron)
    g.box(0, 2.6, side * 0.988, 2.122, 0.156, 0.154, cedar)
    for (const d of sides) {
      g.beam([0, 1.947, side * 0.988], [d * 0.714, 2.603, side * 0.988], 0.116, timber)
    }
    g.beam([0, 2.45, side * 0.988], [0, 3.128, side * 0.51], 0.119, timber)
  }
  g.box(0, 1.762, 0, 0.169, 0.168, 2.59, cedar, 0, 0, 0.4)
  g.box(0.134, 1.852, 1.261, 0.424, 0.077, 0.085, iron, 0, 0, 0.62)
  g.box(0.296, 1.965, 1.336, 0.084, 0.085, 0.183, brass)
  g.box(0, 1.762, 0, 0.253, 0.256, 0.574, 0x865a36, 0, 0, 0.31)
  g.box(0.094, 1.255, 0, 0.039, 1.032, 0.039, 0x9e784f)
  g.box(0.094, 0.986, 0, 0.389, 0.4, 0.383, cedar)
  for (const y of [0.851, 1.171]) g.box(0.094, y, 0, 0.418, 0.058, 0.412, iron)
  g.local(0, 2.582, 0, 0, () => roof(g, 1.107, 0.715, 2.253, 0x383a3f))
  g.box(0, 3.624, 0, 0.181, 0.253, 0.181, brass, 0, 0, Math.PI / 4)
  lantern(g, -0.884, 2.246, 0.991)
}

export function steps(g: Shapes, kind: House) {
  if (kind === 'greathall') return hallSteps(g, hall.front)
  const offset = (footprint(kind) - 5) / 2
  if (kind === 'forge') g.block(0, 0.16, offset + 1.258, 1.478, 0.32, 0.476, 0x77706a)
  g.block(0, 0.067, offset + 1.976, 1.783, 0.135, 1.034, 0x716e6a)
  ashlar(g, 0, 0.129, offset + 1.862, 1.641, 0.134, 0.798, 0x827f77, 0.039)
  ashlar(g, 0, 0.256, offset + 1.724, 1.478, 0.136, 0.589, 0x89837a, 0.034)
}

function entrance(g: Shapes, stone: boolean) {
  const frame = stone ? 0x797368 : timber
  g.box(0, 1.36, 0.048, 1.131, 2.14, 0.105, 0x131215)
  for (const s of sides) {
    g.box(0.626 * s, 1.421, 0.126, 0.233, 2.279, 0.315, frame)
    ashlar(g, s * 0.642, 0.237, 0.112, 0.342, 0.474, 0.473, 0x676562)
    for (const y of [0.846, 2.24]) {
      g.box(s * 0.626, y, 0.129, 0.259, 0.143, 0.341, iron)
      g.box(s * 0.626, y, 0.306, 0.082, 0.082, 0.025, brass, 0, 0, Math.PI / 4)
    }
  }
  g.box(0, 2.536, 0.137, 1.819, 0.236, 0.386, frame)
  g.box(0, 2.698, 0.216, 1.997, 0.113, 0.592, iron)
}

export function doorLeaf(g: Shapes, paint: number) {
  const center = -hingeX
  g.box(center, 1.36, 0, 0.973, 2.078, 0.061, 0x251c1b)
  for (let i = -2; i <= 2; i++) {
    g.box(center + i * 0.195, 1.36, 0, 0.189, 2.069, 0.089, tint(paint, 0.21))
  }
  g.box(center, 1.982, 0, 0.532, 0.421, 0.118, timber)
  g.box(center, 1.982, 0, 0.422, 0.278, 0.138, amber)
  for (const s of sides) g.box(center + s * 0.072, 1.982, 0, 0.048, 0.326, 0.15, iron)
  for (const y of [0.521, 1.537, 2.255]) {
    g.box(center, y, 0, 0.978, 0.109, 0.131, iron)
    g.box(0, y, 0, 0.072, 0.201, 0.084, iron)
    for (const x of [0.154, 0.829]) g.box(x, y, 0, 0.051, 0.051, 0.183, brass)
  }
  g.box(0.826, 1.229, 0, 0.181, 0.181, 0.149, iron, 0, 0, Math.PI / 4)
  g.box(0.826, 1.238, 0, 0.079, 0.086, 0.217, brass)
  for (const s of sides) {
    const p = (i: number): Point => [
      0.826 + 0.078 * Math.sin((i * TAU) / 8),
      1.159 + 0.078 * Math.cos((i * TAU) / 8),
      s * 0.098,
    ]
    for (let i = 0; i < 8; i++) g.beam(p(i), p(i + 1), 0.031, brass)
  }
}

function crest(g: Shapes, kind: House, paint: number) {
  g.box(0, 0, 0, 1.053, 0.898, 0.198, timber)
  g.box(0, 0, 0.093, 0.929, 0.826, 0.054, paint)
  for (const s of sides) {
    g.box(0, s * 0.438, 0.048, 1.134, 0.069, 0.206, iron)
    g.box(s * 0.403, 0.302, 0.114, 0.073, 0.073, 0.059, brass, 0, 0, Math.PI / 4)
  }
  if (kind === 'forge') {
    g.box(-0.046, -0.034, 0.153, 0.094, 0.627, 0.06, brass, 0, 0, -0.618)
    g.box(0.114, 0.158, 0.161, 0.49, 0.196, 0.061, linen, 0, 0, -0.618)
  } else if (kind === 'weavery') {
    for (let i = -2; i <= 2; i++) g.box(i * 0.106, 0, 0.147, 0.038, 0.553, 0.046, linen)
    for (const s of sides) g.box(0, s * 0.269, 0.151, 0.682, 0.084, 0.05, brass)
    g.box(0, 0, 0.183, 0.734, 0.098, 0.055, brass, 0, 0, 0.37)
  } else if (kind === 'joinery') {
    g.box(-0.236, 0, 0.161, 0.123, 0.633, 0.053, brass)
    g.box(0.041, -0.267, 0.161, 0.477, 0.091, 0.053, brass)
    g.box(0, 0, 0.204, 0.808, 0.074, 0.053, linen, 0, 0, 0.786)
  } else if (kind === 'tanyard') {
    for (const s of sides) {
      g.face([[0, 0.223, 0.18], [0.276 * s, 0.316, 0.18], [0.164 * s, 0.026, 0.18]], linen)
      g.face([[0, 0.223, 0.18], [0.164 * s, 0.026, 0.18], [0, -0.238, 0.18]], linen)
      g.face([[0, -0.238, 0.18], [0.308 * s, -0.31, 0.18], [0.164 * s, 0.026, 0.18]], brass)
    }
  } else if (kind === 'bank') {
    g.box(0, 0, 0.153, 0.408, 0.408, 0.066, brass)
    g.box(0, 0, 0.161, 0.401, 0.401, 0.064, brass, 0, 0, Math.PI / 4)
    g.box(0, 0, 0.206, 0.172, 0.172, 0.041, paint, 0, 0, Math.PI / 4)
  } else if (kind === 'store') {
    g.box(0, 0, 0.149, 0.063, 0.59, 0.051, brass)
    g.box(0, 0.167, 0.15, 0.711, 0.066, 0.05, brass)
    g.box(0, -0.265, 0.155, 0.275, 0.063, 0.064, brass)
    for (const side of sides) {
      g.box(side * 0.282, 0.051, 0.154, 0.04, 0.226, 0.041, brass)
      g.box(side * 0.282, -0.094, 0.17, 0.279, 0.114, 0.054, linen)
    }
  } else if (kind === 'bakery') {
    g.box(0, -0.031, 0.147, 0.063, 0.559, 0.043, brass)
    for (const y of [-0.164, 0.003, 0.17]) {
      for (const d of sides) g.box(d * 0.124, y, 0.16, 0.11, 0.23, 0.047, brass, 0, 0, -d * 0.829)
    }
  } else if (kind === 'lodge') {
    g.rock(0, -0.133, 0.152, 0.104, 0.151, 0.059, linen)
    for (const d of sides) {
      g.box(0.173 * d, 0.03, 0.156, 0.084, 0.429, 0.056, linen, 0, 0, -d * 1.068)
      for (const x of [0.186, 0.336]) g.box(x * d, x * 0.46, 0.167, 0.073, 0.217, 0.063, linen, 0, 0, -d * 0.119)
    }
  } else {
    for (let i = 0; i < 2; i++) {
      const angle = (i * Math.PI) / 2
      g.box(0, 0, 0.161, 0.157, 0.612, 0.055, linen, 0, 0, angle)
    }
  }
}

function balcony(g: Shapes) {
  g.box(0, 3.498, 0.453, 4.172, 0.204, 0.981, timber)
  g.box(0, 4.338, 0.879, 4.24, 0.126, 0.142, cedar)
  for (const s of sides) {
    g.box(s * 1.934, 2.473, 0.864, 0.204, 4.946, 0.204, timber)
    g.beam([s * 1.936, 2.721, 0.864], [s * 1.338, 3.456, 0.864], 0.153, timber)
    g.beam([s * 1.936, 4.371, 0.864], [s * 1.934, 5.198, 0.149], 0.148, timber)
    g.box(s * 1.934, 4.338, 0.417, 0.109, 0.126, 0.889, cedar)
    for (const y of [0.28, 2.788, 4.37]) g.box(s * 1.934, y, 0.864, 0.243, 0.151, 0.245, iron)
    g.local(s * 1.137, 4.65, 0, 0, () => windowBay(g, 0.584, 1.169))
    g.local(s * 1.311, 0, 0.569, 0, () => barrel(g))
  }
  for (let i = -7; i <= 7; i++) g.box(i * 0.251, 3.93, 0.881, 0.092, 0.68, 0.116, timber)
}

function hoist(g: Shapes) {
  for (const s of sides) {
    g.box(s * 0.389, 4.26, 0.093, 0.768, 2.18, 0.159, tint(cedar))
    for (const y of [3.486, 4.988]) g.box(s * 0.389, y, 0.18, 0.766, 0.118, 0.08, iron)
    g.beam([s * 0.701, 3.547, 0.184], [s * 0.114, 4.922, 0.184], 0.109, timber)
  }
  g.box(0, 5.392, 0.468, 0.237, 0.222, 1.193, timber)
  g.box(0, 5.378, 0.928, 0.266, 0.251, 0.155, iron)
  g.box(0, 4.645, 0.93, 0.043, 1.46, 0.044, 0x9f805a)
  g.box(0, 3.185, 0.493, 2.061, 0.135, 0.927, timber)
  g.local(-0.307, 3.254, 0.546, 0.068, () => crate(g))
}

function frontage(g: Shapes, kind: House, paint: number) {
  const { height } = houses[kind]
  entrance(g, kind === 'bank')
  g.box(-0.661, 2.433, 0.358, 0.069, 0.068, 0.631, iron)
  lantern(g, -0.661, 2.153, 0.604)
  if (kind === 'cabin') {
    g.local(0, height + 0.533, 0.046, 0, () => windowBay(g, 0.467, 0.576))
  } else {
    const y = kind === 'store' ? 2.93 : kind === 'lodge' ? 3.46 : height - 0.184
    const z = kind === 'store' || kind === 'lodge' ? 0.885 : 0.254
    g.local(0, y, z, 0, () => crest(g, kind, paint))
  }
  if (kind === 'lodge') balcony(g)
  if (kind === 'store') g.local(0, 0.35, 0, 0, () => hoist(g))
  if (kind === 'bank' || kind === 'clinic') {
    for (const s of sides) {
      g.beam([s * 0.729, 2.784, 0.168], [s * 1.788, height, 0.168], 0.186, timber)
      if (kind === 'bank') wings(g, s * 1.79, 3.37, 0.245, 0.278)
    }
  }
  const stores = kind === 'cabin' ? pick(sides) : 0
  for (const s of sides) {
    if (footprint(kind) === 11) {
      const post = s * (kind === 'forge' ? 3.33 : 2.45)
      g.box(post, height / 2, 0.102, 0.24, height, 0.231, timber)
      g.block(post, 0.372, 0.138, 0.381, 0.743, 0.448, 0x716961)
      g.beam([post, height - 1.136, 0.147], [post + s * 0.726, height - 0.215, 0.147], 0.158, cedar)
      if (kind === 'weavery' || kind === 'joinery' || kind === 'tanyard') {
        g.local(s * 3.564, 0, 0.094, 0, () => tradeStock(g, kind))
        g.local(s * 3.564, 2.485, 0, 0, () => awning(g, 2.29, 0.885, paint, 5))
      } else {
        const x = s * (kind === 'forge' ? 4.074 : 3.53)
        g.local(x, 1.946, 0, 0, () => windowBay(g, 0.621, 1.067))
        if (kind === 'lodge') g.local(x, 4.65, 0, 0, () => windowBay(g, 0.613, 1.167))
        if (kind === 'bakery') g.local(x, 0, 0.513, 0, () => s > 0 ? barrel(g) : woodpile(g))
      }
    }
    const x = (kind === 'cabin' ? 1.332 : kind === 'forge' ? 2 : 1.657) * s
    if (kind === 'forge') {
      if (s > 0) g.local(x, 0, 0, 0, () => furnace(g, true))
      else {
        g.local(x - 0.125, 0, 0.134, 0, () => toolRack(g))
        g.local(x, 3.05, 0.131, 0, () => windowBay(g, 1.425, 0.616))
      }
      continue
    }
    const shop = kind === 'store' || kind === 'bakery'
    const h = kind === 'bank' ? 1.5 : shop ? 0.856 : 1.127
    const w = kind === 'bank' ? 0.344 : shop ? 0.72 : 0.514
    g.local(x, 1.789, 0, 0, () => windowBay(g, w, h, kind === 'bank'))
    if (shop) {
      g.local(x, 2.674, 0, 0, () => awning(g, 1.398, 0.978, paint, 4))
      g.local(x, 0, 0.57, 0, () => {
        crate(g)
        g.local(0, 0.832, 0, 0, () => goods(g, kind === 'bakery'))
      })
    } else if (s === stores) {
      g.local(x, 0, .577, 0, () => pick([woodpile, woodpile, barrel])(g))
    } else if (kind === 'clinic' || kind === 'cabin') {
      g.local(x, 1.017, .303, 0, () => herbs(g))
    }
  }
}

export function facade(g: Shapes, kind: House) {
  const paint = kind === 'cabin' ? pick([0x603835, 0x394653, 0x425044, 0x624330]) : houses[kind].paint
  steps(g, kind)
  if (kind === 'hall') hallWing(g)
  else if (kind === 'greathall') greatHall(g)
  else {
    timberHouse(g, kind)
    g.local(0, 0, wallFront(kind), 0, () => frontage(g, kind, paint))
  }
  return paint
}

export function village(
  g: Shapes,
  kind: Kind,
  x: number,
  z: number,
  facing = 0,
  fences?: ReturnType<typeof fenceLinks>
) {
  if (kind !== 'well' && !Object.hasOwn(furnishings, kind) && !Object.hasOwn(houses, kind)) return false
  const links = kind === 'fence' ? fences?.(x, z) : undefined
  g.local(x, 0, z, links?.length ? 0 : (facing * Math.PI) / 2, () => {
    if (kind === 'well') well(g)
    else if (Object.hasOwn(furnishings, kind)) furnishings[kind as keyof typeof furnishings](g, links)
    else {
      const paint = facade(g, kind as House)
      const pivot = doorHinge(kind as House)
      if (kind === 'greathall') for (const side of sides) g.local(0, 0, pivot.z - 0.254, 0, () => gate(g, side))
      else g.local(pivot.x, 0, pivot.z, 0, () => doorLeaf(g, paint))
    }
  })
  return true
}
