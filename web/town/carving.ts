import type { Shapes, Point } from './geometry.ts'
import { ashlar } from './hall-craft.ts'
import { TAU, tint } from './geometry.ts'

export type Pair = [number, number]
const sides = [-1, 1]
const dark = 0x39251e,
  oak = 0x714126,
  cut = 0xab7042,
  iron = 0x302b2c
const chalk = 0xb1a18a,
  stone = 0x8f8474,
  bronze = 0xae7c43

export function kestrel(draw: (shade: number, points: Pair[]) => void) {
  for (const s of sides) {
    const feather = (tone: number, ...pts: Pair[]) =>
      draw(
        tone,
        pts.map(([x, y]) => [s * x, y])
      )
    feather(1, [0.065, 0.136], [0.433, 0.396], [1, 0.597], [0.701, 0.273], [0.43, 0.218], [0.117, -0.013])
    feather(0, [0.125, -0.061], [0.432, 0.163], [0.836, 0.237], [0.641, 0.036], [0.372, -0.005], [0.16, -0.194])
    feather(1, [0.16, -0.244], [0.359, -0.065], [0.642, -0.023], [0.48, -0.191], [0.277, -0.247], [0.131, -0.367])
    feather(0, [0, -0.421], [0.052, -0.38], [0.244, -0.669], [0.073, -0.631])
  }
  draw(1, [
    [0, -0.375],
    [-0.135, -0.151],
    [-0.092, 0.126],
    [0.077, 0.126],
    [0.13, -0.178],
  ])
  draw(1, [
    [-0.092, 0.126],
    [-0.103, 0.31],
    [-0.012, 0.394],
    [0.128, 0.372],
    [0.137, 0.229],
    [0.062, 0.109],
  ])
  draw(0, [
    [0.099, 0.341],
    [0.249, 0.268],
    [0.247, 0.19],
    [0.137, 0.23],
  ])
  draw(0, [
    [0.015, 0.312],
    [0.104, 0.311],
    [0.043, 0.266],
  ])
  draw(1, [
    [0, -0.414],
    [0.058, -0.629],
    [0, -0.781],
    [-0.058, -0.629],
  ])
}

export function emblem(g: Shapes, size: number, palette = [bronze, 0xe5bb75]) {
  kestrel((i, pts) => {
    const mid = pts.reduce(([u, v], [x, y]) => [u + x / pts.length, v + y / pts.length], [0, 0])
    for (let j = 0; j < pts.length; j++) {
      const p = ([x, y]: Pair, h: number): Point => [x * size, y * size, h * size]
      g.face([p(pts[j], 0.01), p(pts[(j + 1) % pts.length], 0.01), p(mid, 0.058)], tint(palette[i], 0.066))
    }
  })
}

function leaf(g: Shapes, a: Point, b: Point, w: number, colors: number[]) {
  const [x, y, z] = a
  const dx = b[0] - x,
    dy = b[1] - y
  const f = w / Math.hypot(dx, dy)
  const rib: Point = [x + 0.41 * dx, y + 0.41 * dy, z + w * 0.533]
  for (const s of sides) {
    const edge: Point = [x + 0.42 * dx - s * dy * f, y + 0.42 * dy + s * dx * f, z]
    g.face([a, edge, rib], colors[0])
    g.face([rib, edge, b], colors[s < 0 ? 0 : 1])
  }
}

export function carvedPost(g: Shapes, x: number, z: number, base: number, top: number, size: number) {
  const h = top - base
  const mid = base + h / 2
  g.box(x, mid, z, size, h, size, oak)
  for (const side of [-1, 0, 1]) {
    g.local(x, mid, z, (side * Math.PI) / 2, () => {
      g.box(0, 0, size * 0.501, size * 0.679, h - 0.48, 0.021, dark)
      for (const s of sides) {
        g.box(s * size * 0.419, 0, size * 0.509, 0.052, h - 0.396, 0.061, cut)
        for (let i = 0; i < 4; i++) {
          const u = (i / 4 - 0.5) * (h - 0.578)
          const rise = (h - 0.578) / 4
          const p = (a: number, b: number): Point => [a * s * size, u + rise * b, size * 0.543]
          leaf(g, p(0.019, 0.031), p(0.301, 0.847), size * 0.092, [oak, 0xc3864e])
          g.beam(p(0, 0), p(0, 1), 0.033, cut)
        }
      }
    })
  }
  for (const y of [base + 0.098, top - 0.114]) {
    g.box(x, y, z, size + 0.127, 0.208, size + 0.127, oak)
    g.box(x, y, z, size + 0.133, 0.091, size + 0.135, iron)
    g.box(x, y, z + size * 0.5 + 0.069, 0.093, 0.093, 0.036, bronze, 0, 0, Math.PI / 4)
  }
  g.box(x, top + 0.057, z, size + 0.295, 0.151, size + 0.274, cut)
  g.box(x, top + 0.19, z, size + 0.464, 0.147, size + 0.323, oak)
}

export function postBase(g: Shapes, x: number, z: number, size: number) {
  ashlar(g, x, -0.15, z, size + 0.175, 0.545, size + 0.185, stone, 0.091, 0.046)
  ashlar(g, x, 0.395, z, size + 0.018, 0.515, size + 0.006, chalk, 0.048, 0.074)
  ashlar(g, x, 0.91, z, size + 0.133, 0.174, size + 0.11, stone, 0.048)
  for (const d of [-1, 0, 1]) {
    g.local(x, 0.653, z, (d * Math.PI) / 2, () => {
      g.box(0, 0, size * 0.5 - 0.015, size * 0.59, 0.376, 0.026, 0x746657)
      g.box(0, 0, size * 0.5 + 0.004, 0.237, 0.237, 0.061, chalk, 0, 0, Math.PI / 4)
      g.box(0, 0, size * 0.5 + 0.04, 0.087, 0.087, 0.02, stone, 0, 0, Math.PI / 4)
    })
  }
}

export function lintel(g: Shapes) {
  g.box(0, 4.039, 1.614, 4.967, 0.522, 0.51, dark)
  for (const s of sides) {
    g.box(0, 4.039 + s * 0.249, 1.644, 5.015, 0.079, 0.546, cut)
    for (let i = 0; i < 3; i++) {
      const p = (u: number, v: number): Point => [s * (0.531 + 0.581 * i + u), 4.035 + v, 1.88]
      g.beam(p(-0.05, 0), p(0.548, 0), 0.056, oak)
      for (const t of sides) leaf(g, p(0, 0), p(0.52, t * 0.194), 0.085, [0x905022, 0xd39855])
    }
    g.box(s * 2.34, 4.04, 1.889, 0.188, 0.188, 0.057, bronze, 0, 0, Math.PI / 4)
  }
  g.box(0, 4.034, 1.89, 0.673, 0.673, 0.133, oak, 0, 0, Math.PI / 4)
  g.box(0, 4.034, 1.967, 0.539, 0.539, 0.044, 0x253d39, 0, 0, Math.PI / 4)
  g.local(0, 4.066, 2.01, 0, () => emblem(g, 0.409))
}

export function strap(g: Shapes, s: number, y: number) {
  const p = (x: number, u: number, z = 0.368): Point => [s * x, y + u, z]
  g.box(s * 0.982, y, 0.352, 1.268, 0.123, 0.081, iron)
  g.box(s * 1.52, y, 0.376, 0.182, 0.352, 0.136, iron)
  for (const d of sides) {
    g.beam(p(1.267, 0), p(0.941, 0.198 * d), 0.071, iron)
    leaf(g, p(0.987, 0.181 * d, 0.39), p(0.616, 0.228 * d, 0.39), 0.087, [iron, 0x5a4940])
  }
  g.box(s * 0.361, y, 0.365, 0.162, 0.162, 0.078, iron, 0, 0, Math.PI / 4)
  for (const x of [0.358, 0.73, 1.116, 1.523])
    g.box(s * x, y, x > 1.5 ? 0.45 : 0.407, 0.057, 0.057, 0.036, bronze, 0, 0, Math.PI / 4)
}

export function foundation(g: Shapes, width: number, opening: number, entry: boolean) {
  const span = width / 2 - opening
  for (const s of sides) {
    for (const [y, h, d, step] of [
      [-0.219, 0.566, 0.564, 1.96],
      [0.347, 0.552, 0.498, 2.517],
      [0.899, 0.156, 0.627, 2.061],
    ]) {
      const n = Math.max(1, Math.round(span / step))
      for (let i = 0; i < n; i++) {
        const w = span / n
        const x = s * (opening + (i + 0.5) * w)
        ashlar(g, x, y, 0.139, w - 0.013, h, d, y === 0.347 ? chalk : stone, 0.057, 0.017)
        if (y !== 0.347 || !entry || w < 1.12) continue
        g.local(x, 0.625, 0.387, 0, () => {
          g.box(0, 0, 0, w - 0.224, 0.392, 0.013, 0x827563)
          for (const t of sides) {
            g.box(0, t * 0.21, 0, w - 0.163, 0.04, 0.06, chalk)
            for (let j = 0; j < 3; j++) {
              const p = (u: number, v: number): Point => [t * (u + j * 0.115) * w, v, 0.014]
              leaf(g, p(0.046, -0.108), p(0.169, 0.122), 0.077, [0x9c8b74, 0xc1b298])
            }
          }
          g.box(0, 0, 0.024, 0.187, 0.187, 0.059, chalk, 0, 0, Math.PI / 4)
        })
      }
    }
  }
}

export function birdFinial(g: Shapes, scale: number) {
  const p = (u: number, v: number, z = 0): Point => [scale * u, scale * v, z * scale]
  const profile: Pair[] = [
    [-0.178, -0.04],
    [-0.079, 0.256],
    [-0.194, 0.52],
    [-0.12, 0.746],
    [0.017, 0.813],
    [0.147, 0.764],
    [0.182, 0.625],
    [0.072, 0.51],
    [0.098, 0.315],
    [0.296, 0.073],
    [0.264, -0.044],
  ]
  for (const s of sides) {
    const mid = p(0.016, 0.539, s * 0.145)
    for (let i = 0; i < profile.length; i++) {
      const a = profile[i],
        b = profile[(i + 1) % profile.length]
      const u = p(...a, s * 0.092),
        v = p(...b, s * 0.092)
      g.face([u, v, mid], i < 4 ? oak : cut)
      g.face([u, v, p(...b, 0), p(...a, 0)], oak)
    }
    g.box(0.048 * scale, 0.704 * scale, s * 0.15 * scale, 0.056 * scale, 0.056 * scale, 0.016, iron, 0, 0, TAU / 8)
    g.face([p(0.147, 0.764, s * 0.092), p(0.415, 0.624), p(0.182, 0.625, s * 0.092)], bronze)
    g.face([p(0.415, 0.624), p(0.351, 0.538), p(0.182, 0.625, s * 0.092)], oak)
  }
}

export function storyPanel(g: Shapes, harvest: boolean) {
  g.box(0, 0, 0, 1.838, 1.867, 0.142, dark)
  g.box(0, 0, 0.073, 1.62, 1.654, 0.051, 0x493226)
  for (const s of sides) {
    g.box(0, s * 0.849, 0.119, 1.894, 0.091, 0.14, oak)
    g.box(0.816 * s, 0, 0.119, 0.084, 1.63, 0.112, cut)
    g.box(0, s * 0.773, 0.141, 1.611, 0.046, 0.089, cut)
    for (const d of sides) g.box(s * 0.827, d * 0.842, 0.201, 0.099, 0.099, 0.042, bronze, 0, 0, TAU / 8)
  }
  const relief = (c: number, ...points: Pair[]) =>
    g.face(
      points.map(([x, y]) => [x, y, 0.115]),
      c
    )
  for (const s of sides) {
    relief(0x795138, [s * 0.768, 0.172], [s * 0.494, 0.629], [s * 0.09, 0.153])
    relief(0x91633f, [s * 0.763, 0.171], [s * 0.494, 0.629], [s * 0.404, 0.161])
  }
  if (harvest) {
    for (let i = -2; i <= 2; i++) {
      const p = (t: number): Point => [i * 0.293 * t, -0.624 + t * (1.16 - Math.abs(i) * 0.196), 0.158]
      g.beam(p(0), p(1), 0.047, cut)
      for (const s of sides) {
        for (let j = 0; j < 3; j++) {
          const t = 0.463 + j * 0.176
          const [x, y, z] = p(t)
          leaf(g, [x, y, z], [x + s * 0.124 + i * 0.036, y + 0.232, z], 0.048, [cut, 0xc69355])
        }
      }
    }
    g.box(0, -0.367, 0.201, 0.364, 0.088, 0.112, oak)
  } else {
    g.beam([-0.067, -0.243, 0.134], [-0.067, 0.653, 0.134], 0.067, cut)
    g.face(
      [
        [0, 0.595, 0.15],
        [0.446, -0.113, 0.15],
        [0.038, -0.091, 0.201],
      ],
      0xc2884c
    )
    g.face(
      [
        [-0.139, 0.423, 0.156],
        [-0.454, -0.073, 0.156],
        [-0.156, -0.091, 0.189],
      ],
      cut
    )
    g.face(
      [
        [-0.707, -0.123, 0.183],
        [-0.321, -0.418, 0.207],
        [0.371, -0.418, 0.207],
        [0.716, -0.097, 0.183],
        [0, -0.255, 0.19],
      ],
      cut
    )
    for (let i = -1; i <= 1; i++) {
      const x = i * 0.436
      g.beam([x - 0.213, -0.607, 0.134], [x, -0.516, 0.134], 0.044, 0x9e704b)
      g.beam([x, -0.516, 0.134], [x + 0.215, -0.598, 0.134], 0.044, 0x9e704b)
    }
  }
}
