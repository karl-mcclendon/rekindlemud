import type { Shapes, Point } from './geometry.ts'
import { rand, tint, pick } from './geometry.ts'
import { windowBay } from './timber-house.ts'
import type { House } from './houses.ts'

const oak = 0x603824,
  cedar = 0x965730
const sides = [-1, 1]
const slate = [0x465e70, 0x475c6b, 0x4d6c73, 0x576779, 0x42566b, 0x4d5c65]
const soot = [0x3f4e5e, 0x404954, 0x414d5b, 0x526170, 0x555b68, 0x3e4148]
const weathered = [0x515756, 0x505651, 0x505956, 0x5a6362, 0x4e5f62, 0x55605c]

export function sweep(t: number, rise: number) {
  return rise * (1 - t) * (1 - 0.51 * t) + 0.128 * t ** 6
}

function ridgeVent(g: Shapes, glazed: boolean) {
  const span = glazed ? 4.63 : 1.48
  const h = glazed ? .539 : .99
  g.box(0, h / 2 - .22, 0, 1.28, h + .44, span, 0x272525)
  for (const s of sides) {
    g.box(.66 * s, 0, 0, .159, .153, span + .12, oak)
    if (glazed) {
      for (let i = -4; i <= 4; i++) {
        g.box(.685 * s, .239, i * .497, .099, .341, .438, tint(0xf59746, .24).multiplyScalar(2.624))
        g.box(.727 * s, .253, i * .497, .055, .363, .052, oak)
      }
    } else {
      for (let i = 0; i < 4; i++) {
        const y = .172 + i * .212
        g.box(.68 * s, y, 0, .055, .142, span, tint(cedar), 0, 0, .57 * s)
        g.box(0, y, (span / 2 + .041) * s, 1.283, .142, .055, tint(cedar), 0, -.57 * s)
      }
    }
    const end = span / 2 * s
    g.face([[-.713, h, end], [0, h + .29, end], [.713, h, end]], oak)
    for (const d of sides) {
      g.box(.642 * d, h / 2 - .055, end, .128, h + .19, .142, oak)
      g.box(.397 * d, h + .138, end + .128 * s, .92, .166, .082, cedar, 0, 0, -.394 * d)
    }
    g.box(.397 * s, h + .138, 0, .929, .157, span + .269, 0x34414a, 0, 0, -.394 * s)
  }
  g.box(0, h + .33, 0, .128, .132, span + .421, 0x302e34, 0, 0, Math.PI / 4)
}

export function slates(g: Shapes, run: number, rise: number, depth: number, kind?: House) {
  const palette = kind === 'cabin' ? pick([slate, soot, weathered])
    : kind === 'joinery' ? weathered : kind === 'tanyard' ? soot : slate
  const rows = Math.ceil(Math.hypot(run, rise) / 0.484)
  const cols = Math.ceil(depth / 0.413)
  for (const s of sides) {
    for (let i = 0; i < rows; i++) {
      const at = (u: number, z: number, h = 0): Point => [
        (s * run * (i + u)) / rows,
        sweep((i + u) / rows, rise) + h,
        z,
      ]
      const a = at(0, 0),
        b = at(1, 0)
      const slope = Math.atan2(b[1] - a[1], Math.abs(b[0] - a[0]))
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      const x = (a[0] + b[0]) / 2,
        y = (a[1] + b[1]) / 2
      g.box(x, y, 0, length + 0.031, 0.18, depth, 0x302328, 0, 0, s * slope)
      for (const k of sides) {
        g.box(x, y, (k * depth) / 2, length + 0.055, 0.314, 0.176, oak, 0, 0, s * slope)
        g.box(x, y + 0.14, (k * depth) / 2, length + 0.053, 0.094, 0.209, cedar, 0, 0, s * slope)
      }
      let start = -depth / 2
      for (let j = i % 2 ? 0.5 : 1; start < depth / 2; j++) {
        const end = Math.min(depth / 2, (j / cols - 0.5) * depth + rand(-0.041, 0.041) * (j < cols - 1 ? 1 : 0))
        const tip = rand(1, 1.14)
        const lift = rand(0.192, 0.221)
        const width = end - start
        const color = tint(pick(palette), 0.18)
        const lip = [
          at(tip - 0.174, start, lift),
          at(tip, start + width * 0.22, lift),
          at(tip - 0.022, end - width * 0.167, lift),
          at(tip - 0.205, end - 0.009, lift),
        ]
        g.face([at(-0.035, start, 0.141), ...lip, at(-0.035, end - 0.009, 0.141)], color)
        for (let k = 0; k < 3; k++) {
          const lower = ([x, y, z]: Point): Point => [x, y - 0.059, z]
          g.face([lip[k], lip[k + 1], lower(lip[k + 1]), lower(lip[k])], 0x262d39)
        }
        start = end
      }
    }
    g.box(s * run, 0.06, 0, 0.171, 0.251, depth, oak)
    for (const k of sides) {
      const p = (x: number, h: number): Point => [s * (run + x), h, (k * depth) / 2]
      g.beam(p(-0.05, 0.096), p(0.29, 0.185), 0.184, cedar, 0.208)
      g.beam(p(0.229, 0.17), p(0.394, 0.341), 0.145, cedar, 0.209)
    }
  }
  g.box(0, rise + 0.145, 0, 0.263, 0.281, depth + 0.26, 0x333b41, 0, 0, Math.PI / 4)
  if (kind === 'weavery') g.local(0, rise, 0, 0, () => ridgeVent(g, true))
  if (kind === 'tanyard') {
    for (const side of sides) g.local(0, rise, side * 2.15, 0, () => ridgeVent(g, false))
  }
}

export function dormer(g: Shapes) {
  g.box(0, 0.92, -1.88, 2.31, 1.93, 3.872, oak)
  for (let i = -6; i <= 6; i++) {
    const h = 1.845 + sweep((Math.abs(i) * 0.18) / 1.38, 1.25)
    g.box(i * 0.18, h / 2, 0.069, 0.176, h, 0.158, tint(0x926442, 0.21))
  }
  g.local(0, 1.831, -1.685, 0, () => slates(g, 1.38, 1.25, 4.29))
  for (const s of sides) {
    g.box(s * 1.113, 0.963, 0.137, 0.181, 1.935, 0.235, oak)
    g.local(s * 0.352, 1.188, 0.143, 0, () => windowBay(g, 0.47, 1.052))
    g.beam([s * 0.97, 1.87, 0.15], [0, 2.77, 0.15], 0.102, oak)
    g.beam([s * 0.74, 0.131, 0.109], [s * 0.74, 0.527, 0.596], 0.134, oak)
  }
  g.box(0, 1.91, 0.159, 2.64, 0.191, 0.224, oak)
  g.box(0, 0.544, 0.39, 2.32, 0.148, 0.684, cedar)
  g.box(0, 2.297, 0.246, 0.27, 0.27, 0.072, 0x48584f, 0, 0, Math.PI / 4)
}
