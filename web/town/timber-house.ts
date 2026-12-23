import { footprint } from '../world.ts'
import { slates, sweep } from './slate.ts'
import { carvedPost, postBase } from './carving.ts'
import { herbs, windowBox } from './garden.ts'
import { chimney, houses, type House } from './houses.ts'
import { rand, tint, type Point, type Shapes } from './geometry.ts'
import { brass, cedar, iron, timber } from './furnishings.ts'

const sides = [-1, 1]
const slate = 0x57575a
const tar = 0x211e20
const granite = 0x696664
export function roof(g: Shapes, run: number, rise: number, span: number, color: number, ridge = 0) {
  const large = span > 3
  const scale = large ? 1 : 0.62
  const cover = span / 2
  for (const s of sides) {
    const width = run - ridge * s
    const angle = Math.atan2(rise, width)
    const c = Math.cos(angle)
    const t = Math.sin(angle)
    const length = Math.hypot(width, rise)
    const x = ridge + (s * width) / 2
    g.box(x, rise / 2, 0, length, 0.21 * scale, span, tar, 0, 0, -s * angle)
    const rows = Math.ceil(length / 0.57)
    const cols = Math.ceil(span / 0.8)
    const point = (d: number, z: number, h: number): Point => [ridge + s * (d * c + h * t), rise - d * t + h * c, z]
    for (let i = 0; i < rows; i++) {
      const up = (i * length) / rows
      const down = ((i + 1) * length) / rows
      let a = -cover
      for (let j = i % 2 ? 0.5 : 1; a < cover; j++) {
        const b = j >= cols ? cover : -cover + (span * (j + rand(-0.1, 0.1))) / cols
        const lower = down + rand(0.012, 0.071) * scale
        const h = rand(0.141, 0.174) * scale
        g.face(
          [
            point(up, a, 0.11 * scale),
            point(up, b, 0.11 * scale),
            point(lower - 0.047, b, h),
            point(lower, b - 0.055, h),
            point(lower, a, h),
          ],
          tint(color, 0.22)
        )
        a = b
      }
    }
    for (const end of sides) {
      g.box(x, rise / 2, end * cover, length + 0.06, 0.39 * scale, 0.15, timber, 0, 0, -s * angle)
      g.box(
        x + s * t * 0.193 * scale,
        rise / 2 + c * 0.193 * scale,
        end * cover,
        length + 0.064,
        0.073,
        0.176,
        iron,
        0,
        0,
        -s * angle
      )
      if (large)
        for (const d of [0.32, length - 0.32]) {
          const [u, v, z] = point(d, end * cover, 0.025)
          g.box(u, v, z, 0.164, 0.44, 0.181, iron, 0, 0, -s * angle)
          g.box(u, v, z + end * 0.093, 0.081, 0.081, 0.036, brass, 0, 0, Math.PI / 4)
        }
    }
    g.box(s * run, 0.01, 0, 0.154, 0.275 * scale, span - 0.08, timber)
    if (large)
      for (const z of [-1.74, -0.57, 0.57, 1.74]) {
        g.box(s * (run - 0.13), -0.11, z, 0.32, 0.152, 0.138, timber)
      }
  }
  g.box(ridge, rise + 0.108 * scale, 0, 0.314 * scale, 0.31 * scale, span + 0.28, iron, 0, 0, Math.PI / 4)
}

export function windowBay(g: Shapes, w: number, h: number, bars = false) {
  const x = w / 2
  const y = h / 2
  const panes = w >= 0.7 ? 3 : 2
  g.box(0, 0, 0.025, w, h, 0.105, 0x181618)
  const glow = tint(0xff681e, 0.224).multiplyScalar(3.56)
  const split = bars ? h * 0.217 : h * 0.074
  for (let i = 0; i < panes; i++) {
    const px = w * ((i + 0.5) / panes - 0.5)
    const light = i === 0 ? 0.69 : 1
    const width = w / panes - 0.063
    g.box(px, (split - y) / 2, 0.089, width, y + split - 0.062, 0.029, glow.clone().multiplyScalar(light))
    g.box(px, (split + y) / 2, 0.089, width, y - split - 0.058, 0.029, glow.clone().multiplyScalar(light * 0.51))
  }
  for (const s of sides) {
    g.face(
      [
        [s * x, -y, 0.083],
        [s * (x + 0.089), -y - 0.038, 0.236],
        [s * (x + 0.089), y + 0.038, 0.236],
        [s * x, y, 0.083],
      ],
      0x824827
    )
    g.box(s * (x + 0.139), 0, 0.129, 0.115, h + 0.17, 0.247, timber)
    g.box(0, s * (y + 0.086), 0.151, w + 0.522, 0.131, 0.335, s < 0 ? granite : timber)
    if (bars) g.box(0, s * h * 0.217, 0.153, w + 0.081, 0.048, 0.06, iron)
  }
  if (!bars) g.box(0, split, 0.112, w, 0.052, 0.049, tar)
  g.face(
    [
      [-x, -y, 0.085],
      [x, -y, 0.085],
      [x + 0.092, -y - 0.03, 0.24],
      [-x - 0.092, -y - 0.03, 0.24],
    ],
    0x9a6236
  )
}

function stack(g: Shapes, kind: House, height: number) {
  const flue = chimney(kind)
  if (!flue) return
  const { x, y, z } = flue
  const width = kind === 'bakery' ? 0.82 : 0.55
  const base = height - 0.13
  const rows = Math.ceil((y - base - 0.31) / 0.45)
  const h = (y - base - 0.31) / rows
  for (let j = 0; j < rows; j++) {
    const size = width + (1 - j / rows) * 0.15
    g.block(x, base + (j + 0.5) * h, z, size, h, size * 0.92, tint(granite, 0.17))
  }
  g.box(x, y - 0.297, z, width + 0.184, 0.105, width + 0.15, iron)
  g.box(x, y - 0.232, z, width, 0.041, width, 0x131318)
  for (const side of sides) {
    g.block(x + side * width * 0.417, y - 0.126, z, width * 0.24, 0.252, width, slate)
    g.block(x, y - 0.126, z + side * width * 0.38, width * 0.59, 0.252, width * 0.24, granite)
  }
}

export function wallFront(kind: House) {
  return (footprint(kind) - 1) / 2 - (kind === 'forge' ? 0.95 : 0.54)
}

export function timberHouse(g: Shapes, kind: House) {
  const { height, rise, wall, paint } = houses[kind]
  const radius = (footprint(kind) - 1) / 2
  const w = radius - 0.062
  const face = wallFront(kind)
  const depth = face + radius
  const mid = face - depth / 2
  const bank = kind === 'bank'
  const smith = kind === 'forge'
  const run = w + 0.194
  g.shade(0, 0, mid, w * 3.47, depth * 1.8)
  g.block(0, 0.32, mid, 2 * w + 0.25, 0.64, depth + 0.29, slate)
  g.box(0, height / 2, mid, 2 * w - 0.081, height, depth - 0.062, tar)
  function elevation(width: number, gable: boolean, entry: boolean) {
    const count = Math.ceil(width / 0.32)
    for (let i = 0; i < count; i++) {
      const x = width * ((i + 0.5) / count - 0.5)
      const h = height + (gable ? sweep(Math.abs(x) / run, rise) : 0)
      g.box(x, (h + 0.48) / 2, 0, width / count - 0.008, h - 0.48, 0.143, tint(wall, 0.18))
    }
    const stone = smith || bank
    const base = stone ? 1.16 : 0.61
    const blocks = Math.ceil(width / 1.12)
    for (let j = 0; j < (stone ? 4 : 2); j++) {
      for (let i = 0; i < blocks; i++) {
        const x = width * ((i + 0.5) / blocks - 0.5)
        if (entry && Math.abs(x) < 0.62) continue
        g.block(x, j * 0.286 + 0.143, 0.105, width / blocks - 0.012, 0.282, 0.232, tint(stone ? slate : granite))
      }
    }
    g.box(0, height - 0.132, 0.094, width + 0.14, 0.26, 0.342, timber)
    if (!entry) g.box(0, base, 0.114, width, 0.138, 0.249, cedar)
    for (const s of sides) {
      const x = s * (width / 2 - 0.117)
      postBase(g, x, 0.066, 0.41)
      if (entry && radius >= 3) carvedPost(g, x, 0.074, 1.083, height - 0.307, 0.328)
      else g.box(x, (height + 0.76) / 2, 0.078, 0.236, height - 0.76, 0.297, timber)
      g.beam([x, height - 0.926, 0.133], [x - s * 0.839, height - 0.138, 0.133], 0.151, cedar)
      if (gable) {
        g.beam([0, height + rise * 0.812, 0.101], [s * w * 0.667, height, 0.101], 0.146, timber)
        const a = w * 0.713
        const h = sweep(a / run, rise)
        g.box(s * a, height + h / 2, 0.132, 0.14, h, 0.152, timber)
      }
      if (!entry) {
        const pos = s * width * 0.234
        g.local(pos, 1.93, 0.069, 0, () => windowBay(g, stone ? 0.43 : 0.647, 1.239, bank))
        if (kind === 'lodge' || kind === 'store') {
          g.local(pos, 4.45, 0.069, 0, () => windowBay(g, 0.639, kind === 'lodge' ? 1.168 : 0.75))
        }
        if (kind === 'clinic' || kind === 'bakery') g.local(pos, 1.129, 0.305, 0, () => windowBox(g))
        if (kind === 'cabin' && rand(0, 1) < .45) g.local(pos, 1.113, .351, 0, () => herbs(g))
        g.beam([0, height - 0.864, 0.142], [s * 0.861, height - 0.099, 0.142], 0.139, cedar)
      }
    }
    if (!entry) g.box(0, height / 2, 0.103, 0.257, height, 0.226, timber)
    if (gable && kind !== 'store' && kind !== 'cabin') {
      g.local(0, height + rise * 0.431, 0.117, 0, () => windowBay(g, 0.646, 0.748))
      for (const s of sides) g.box(s * 0.571, height + rise * 0.431, 0.191, 0.214, 0.876, 0.081, paint)
    }
  }
  g.local(0, 0, face, 0, () => elevation(w * 2, true, true))
  g.local(0, 0, -radius, Math.PI, () => elevation(w * 2, true, false))
  for (const s of sides) g.local(s * w, 0, mid, (s * Math.PI) / 2, () => elevation(depth, false, false))
  g.local(0, height, mid, 0, () => slates(g, run, rise, depth + 0.737, kind))
  if (!smith) stack(g, kind, height)
}
