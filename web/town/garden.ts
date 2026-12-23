import type { Shapes, Point } from './geometry.ts'
import { leafSpray, tint, pick, rand, resetSeed } from './geometry.ts'
import { type boughs } from './boughs.ts'

const leafColors = [0x39523f, 0x49623e, 0x576e49, 0x2b4439, 0x405844]
export const petals = [0xc6ac70, 0xdcd6bb, 0x8588a6, 0xab7977]

function leaf(g: Shapes, x: number, y: number, z: number, a: number, length: number, drop: number, col: number) {
  const p = (t: number, w: number, h = 0): Point => [
    x + length * (t * Math.cos(a) - w * Math.sin(a)),
    y + drop * t + h * length,
    z + length * (t * Math.sin(a) + w * Math.cos(a)),
  ]
  const base = p(0, 0),
    fold = p(0.43, 0, 0.207),
    tip = p(1, 0)
  for (const s of [-1, 1]) {
    const edge = p(0.417, 0.237 * s, 0.042)
    g.face([base, fold, edge], col)
    g.face([fold, tip, edge], col)
  }
}

export function herbs(g: Shapes) {
  g.box(0, 0, 0, 1.034, .212, .38, 0x784729)
  g.box(0, .097, 0, 1.088, .053, .425, 0x9c663b)
  g.box(0, .122, 0, .984, .016, .339, 0x372b24)
  for (const side of [-1, 1]) {
    g.box(side * .387, 0, 0, .057, .24, .42, 0x3e3b38)
    g.beam([side * .387, -.312, -.169], [side * .387, -.1, .145], .076, 0x584336)
  }
  const bloom = pick(petals)
  for (let i = -2; i <= 2; i++) {
    const x = .187 * i
    for (let j = 0; j < 6; j++) {
      const a = j * 2.4 + i
      leaf(g, x, .131, .069, a, rand(.149, .258), rand(-.093, .265), pick(leafColors))
    }
    const top: Point = [x + rand(-.082, .082), rand(.331, .496), rand(.129, .23)]
    g.beam([x, .128, 0], top, .021, 0x556334)
    g.rock(...top, .067, .069, .077, tint(bloom))
  }
}

export function windowBox(g: Shapes) {
  g.box(0, 0.071, 0, 1.65, 0.245, 0.477, 0x744122)
  g.box(0, 0.21, 0, 1.741, 0.07, 0.534, 0x9a5a32)
  for (const s of [-1, 1]) {
    g.box(s * 0.617, 0.054, 0.011, 0.081, 0.294, 0.494, 0x423538)
    g.beam([s * 0.617, -0.47, -0.213], [s * 0.617, -0.057, 0.182], 0.105, 0x522f21)
  }
  for (let i = 0; i < 45; i++) {
    const x = rand(-0.76, 0.76)
    leaf(g, x, 0.221, rand(-0.1, 0.215), rand(0, 3.14), rand(0.15, 0.341), rand(-0.251, 0.36), pick(leafColors))
    if (i % 3 === 0) {
      const h = rand(0.439, 0.664)
      g.beam([x, 0.225, 0], [x, h, 0.154], 0.018, 0x63703d)
      g.rock(x, h, 0.154, 0.076, 0.069, 0.083, tint(pick(petals)))
    }
  }
}

export function vines(g: Shapes) {
  for (let j = 0; j < 5; j++) {
    let x = 0
    const top = rand(3.8, 6.36)
    const dx = j < 3 ? rand(0.54, 3.41) : rand(-0.48, 0.16)
    let last: Point = [x, 0, 0]
    for (let i = 0; i < 28; i++) {
      const t = i / 27
      x = dx * Math.pow(t, 4) + 0.13 * Math.sin(12 * t + j * 2)
      const y = t * top + 0.139
      const z = 0.098 * Math.cos(13 * t + j)
      const pos: Point = [x, y, z]
      g.beam(last, pos, 0.047, 0x493722)
      last = pos
      for (let k = 0; k < 5; k++)
        leaf(g, x, y, z, rand(-0.4, 3.7), rand(0.136, 0.341), rand(-0.286, 0.12), pick(leafColors))
    }
  }
}

export const broadleafPalettes = [
  { bark: 0x463029, shade: 0x293f35, body: [0x455f44, 0x495e3e], tips: [0x70845b, 0x697e55] },
  { bark: 0x5e4936, shade: 0x2b443c, body: [0x4b6955, 0x4c694a], tips: [0x748d6e, 0x6c8664] },
  { bark: 0x504138, shade: 0x303f32, body: [0x526945, 0x4a6545], tips: [0x778d60, 0x6d8458] },
  { bark: 0x493b32, shade: 0x263e37, body: [0x43614c, 0x405e43], tips: [0x637f58, 0x698562] },
]

export function sprayColors(palette: typeof broadleafPalettes[number]): [number, number, number] {
  return [palette.shade, pick(palette.body), pick(palette.tips)]
}

export function rowan(g: Shapes, mesh: ReturnType<typeof boughs>, x: number, y: number, z: number, height: number) {
  resetSeed(Math.round(x), Math.round(z), 142)
  const trunk = (t: number): Point => [
    x + height * (0.043 * Math.sin(t * 6) - 0.126 * t * t),
    y + t * height,
    z + height * (0.171 * t * t - 0.047 * Math.sin(t * 6)),
  ]
  const palette = broadleafPalettes[Math.floor(height * 3) % broadleafPalettes.length]
  const { bark } = palette
  for (let i = 0; i < 8; i++) g.beam(trunk(i / 8), trunk((i + 1) / 8), height * (0.062 - i * 0.0076), bark)
  broadleafCrown(g, trunk, height, bark, (root, span) => {
    const colors = sprayColors(palette)
    leafSpray(root, span, 36, (points, layer, variation) => {
      mesh.face(root, points, tint(colors[layer], variation))
    })
  })
  g.shade(x, y, z, height * 0.49)
}

export function broadleafCrown(
  g: Shapes,
  trunk: (t: number) => Point,
  height: number,
  bark: number,
  spray: (root: Point, span: number) => void
) {
  for (let i = 0; i < 15; i++) {
    const f = i / 15
    const a = i * 2.399
    const length = height * (0.375 - 0.274 * f) * rand(0.634, 1.15)
    const from = trunk(0.334 + 0.625 * f)
    const p = (t: number, k: number, h: number): Point => [
      from[0] + length * (t * Math.cos(a) - k * Math.sin(a) - 0.17 * t),
      from[1] + length * h,
      from[2] + length * (t * Math.sin(a) + k * Math.cos(a) + 0.34 * t),
    ]
    const elbow = p(0.53, 0.13, rand(0.114, 0.466))
    const end = p(1, 0, rand(0.476, 0.891))
    g.beam(from, elbow, 0.029 * height * (1 - 0.74 * f), bark)
    g.beam(elbow, end, 0.015 * height * (1 - 0.67 * f), bark)
    for (let j = 0; j < 4; j++) {
      const angle = j * 2.4 + a
      const span = height * rand(0.081, 0.149) * (1 - 0.17 * f)
      const cx = end[0] + span * Math.cos(angle),
        cy = end[1] + rand(-0.31, 0.76) * span,
        cz = end[2] + span * Math.sin(angle)
      const root: Point = [cx, cy, cz]
      g.beam(end, root, span * 0.064, bark)
      spray(root, span)
    }
  }
}
