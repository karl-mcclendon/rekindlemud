import { brass, cedar, iron, linen, timber } from './furnishings.ts'
import { tint, rand, type Shapes } from './geometry.ts'
import { wings } from './hall-craft.ts'
import type { House } from './houses.ts'

export function tradeStock(g: Shapes, kind: House) {
  if (kind === 'joinery') {
    for (const s of [-1, 1]) {
      g.box(s * 0.81, 0.18, 0.32, 0.16, 0.36, 0.54, timber)
      g.box(s * 0.81, 0.91, 0.16, 0.145, 1.82, 0.139, timber)
      for (const y of [0.31, 1.12]) {
        g.box(s * 0.81, y, 0.34, 0.133, 0.103, 0.565, iron)
      }
    }
    for (const y of [0.42, 1.23]) {
      for (let i = 0; i < 4; i++) {
        g.box(rand(-0.09, 0.09), y + i * 0.12, 0.396, rand(1.96, 2.43), 0.112, 0.315, tint(0x9c6e48, 0.29))
      }
    }
    return
  }
  g.box(0, 1.9, 0.145, 2.05, 0.085, 0.081, brass)
  for (const side of [-1, 1]) {
    g.box(side * 0.878, 1.84, 0.14, 0.089, 0.25, 0.273, timber)
    g.box(side * 0.878, 1.89, 0.279, 0.16, 0.16, 0.04, iron, 0, 0, Math.PI / 4)
  }
  if (kind === 'weavery') {
    for (const [i, color] of [0x763f31, 0x33545b, 0x505436].entries()) {
      const x = (i - 1) * 0.549
      const length = i === 1 ? 1.64 : 1.28
      g.box(x, 1.92 - length / 2, 0.218, 0.525, length, 0.062, tint(color))
      g.box(x, 2.03 - length, 0.253, 0.525, 0.048, 0.021, linen)
      for (const s of [-1, 1]) g.box(x + s * 0.212, 1.239, 0.251, 0.026, 1.18, 0.016, brass)
    }
    wings(g, 0, 1.336, 0.269, 0.386)
  } else {
    for (let i = -3; i <= 3; i++) {
      const bottom = rand(0.41, 0.83)
      const x = i * 0.219
      g.box(x, (bottom + 1.96) / 2, 0.221, 0.164, 1.96 - bottom, 0.064, tint(0x854f32, 0.45))
      g.box(x, bottom + 0.114, 0.245, 0.211, 0.138, 0.07, brass)
      g.box(x, bottom + 0.114, 0.289, 0.132, 0.078, 0.022, cedar)
    }
  }
}
