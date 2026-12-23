import type { Shapes, Point } from './geometry.ts'
import { tint, pick, rand, TAU } from './geometry.ts'
import { lantern, timber, iron, brass } from './furnishings.ts'

export function canopy(g: Shapes, dye: number, herbs: boolean) {
  const strips = 9
  const w = 3.07
  const point = (u: number, v: number, h = 0): Point => [
    (u / strips - 0.5) * w,
    3.31 - 0.584 * v - 0.217 * Math.sin(v * 3.14) - 0.153 * Math.sin((Math.PI * u) / strips) + h,
    -1.5 + 1.62 * v,
  ]
  for (let i = 0; i < strips; i++) {
    const color = i % 2 === 0 ? dye : 0xc08b62
    for (let j = 0; j < 8; j++) {
      const a = j / 8,
        b = (j + 1) / 8
      const dye = tint(color, 0.056)
      for (const k of [0, 0.5]) {
        const y = k === 0 ? 0.042 : 0
        g.face(
          [point(i + k, a, y), point(i + k + 0.5, a, 0.042 - y), point(i + k + 0.5, b, 0.042 - y), point(i + k, b, y)],
          dye
        )
      }
    }
    const lip = (u: number, h: number) => point(i + u, 1, h + 0.021)
    g.face([lip(0, 0), lip(1, 0), lip(1, -0.216), lip(0.5, -0.333), lip(0, -0.216)], color)
    g.beam(lip(0, -0.193), lip(0.5, -0.288), 0.021, 0xe1b26c)
    g.beam(lip(1, -0.193), lip(0.5, -0.288), 0.021, 0xe1b26c)
    g.beam(point(i, 1, -0.013), point(i + 1, 1, -0.013), 0.073, timber)
  }
  for (const s of [-1, 1]) {
    g.beam([s * 1.407, 2.567, -0.157], point(s < 0 ? 0 : strips, 1), 0.073, timber)
    g.beam([s * 1.407, 3.24, -1.46], point(s < 0 ? 0 : strips, 0), 0.073, timber)
  }
  if (!herbs) return
  for (let i = 0; i < 3; i++) {
    const x = -1.229 + i * 0.298
    const y = rand(2.155, 2.29)
    g.beam([x, y, 0.059], [x, 2.71, 0.059], 0.021, 0xaa7949)
    for (let j = 0; j < 13; j++) {
      const u = x + rand(-0.108, 0.108),
        v = rand(-0.072, 0.143)
      const end = rand(0.256, 0.519)
      g.face(
        [
          [x, y, 0.063],
          [u - 0.079, y - 0.256, v],
          [u, y - end, v],
          [u + 0.061, y - 0.211, v + 0.071],
        ],
        tint(pick([0x4e5e32, 0x77732c, 0x687344]), 0.27)
      )
      if (i % 2) g.rock(u, y - end, v, 0.047, 0.088, 0.057, tint(0x983326))
    }
    g.box(x, y - 0.071, 0.067, 0.127, 0.057, 0.126, 0xb88c51)
  }
}

function squash(g: Shapes, x: number, y: number, z: number, r: number, c: number) {
  for (let i = 0; i < 7; i++) {
    const a = (TAU * i) / 7
    g.rock(
      x + r * 0.542 * Math.cos(a),
      y + r * 0.716,
      z + r * 0.542 * Math.sin(a),
      r * 0.541,
      r * 0.779,
      r * 0.527,
      tint(c, 0.2)
    )
  }
  g.beam([x, y + r, z], [x + 0.27 * r, y + 1.749 * r, z], r * 0.19, 0x536431)
}

export function bushels(g: Shapes) {
  g.shade(0, 0, 0, 1.77, 1.66)
  for (let i = 0; i < 14; i++) {
    const a = (i * TAU) / 14
    const p = (h: number, r: number): Point => [r * Math.cos(a), h, r * Math.sin(a)]
    g.beam(p(0, 0.337), p(0.571, 0.452), 0.069, tint(0x985c33, 0.226), 0.19)
    for (const h of [0.144, 0.42, 0.547]) {
      const r = 0.36 + 0.199 * h
      g.beam(p(h, r), [r * Math.cos(a + TAU / 14), h, r * Math.sin(a + TAU / 14)], 0.047, 0x684326)
    }
  }
  g.rock(0, 0.401, 0, 0.432, 0.158, 0.441, 0x4a3425)
  for (let i = 0; i < 21; i++) {
    const r = 0.344 * Math.sqrt(i / 21),
      a = i * 2.4
    g.rock(
      r * Math.cos(a),
      0.659 - r * 0.345,
      r * Math.sin(a),
      0.109,
      0.104,
      0.098,
      tint(pick([0xb04622, 0x97301c, 0xce6828]), 0.161)
    )
  }
  squash(g, 0.444, 0, 0.486, 0.302, 0xba5823)
  squash(g, -0.076, 0, 0.693, 0.204, 0xe79939)
  squash(g, -0.591, 0, 0.194, 0.287, 0x778048)
}

export function sign(g: Shapes) {
  g.box(0, 0, 0.791, 0.126, 0.152, 1.668, timber)
  g.beam([0, -0.776, 0], [0, 0, 0.719], 0.105, timber)
  g.box(0, 0, 1.631, 0.194, 0.221, 0.171, brass, 0, 0.59)
  for (const z of [0.592, 1.331]) g.beam([0, 0, z], [0, -0.427, z], 0.032, iron)
  g.local(0, -0.876, 0.961, -Math.PI / 2, () => {
    for (let i = -2; i <= 2; i++) g.box(0, 0.145 * i, 0, 1.25 - 0.119 * Math.abs(i), 0.14, 0.146, tint(0x344b42))
    for (const s of [-1, 1]) {
      g.box(0, s * 0.402, 0, 1.121, 0.084, 0.199, 0xa37438)
      g.rock(0, 0, s * 0.088, 0.45, 0.217, 0.046, 0xe0ac58)
      for (let i = -1; i <= 1; i++)
        g.beam([i * 0.161 - 0.072, 0.123, s * 0.139], [i * 0.161 + 0.042, -0.041, s * 0.139], 0.036, 0x95612b)
    }
  })
  g.box(0, -0.235, 1.583, 0.047, 0.431, 0.041, iron)
  lantern(g, 0, -0.676, 1.583)
}
