import { rowan } from './garden.ts'
import { fir as riverFir } from './fir.ts'
import type * as T from 'three/webgpu'
import { boughs } from './boughs.ts'
import { pick, rand, random, TAU, type Shapes, type Point } from './geometry.ts'
import type { riverField } from './river-field.ts'
import type { currents } from './river-flow.ts'

export function rocks(g: Shapes, field: ReturnType<typeof riverField>, current: ReturnType<typeof currents>) {
  const sides = [0x414b56, 0x35404c, 0x353e49, 0x49525a, 0x434c55]
  const tops = [0x666b6b, 0x535e67, 0x575e62, 0x596166]
  const needles = boughs()

  function face(points: Point[], color: number, level: number) {
    g.face(points, color)
    field.silhouette(points, level)
  }

  function slab(x: number, z: number, nx: number, nz: number, size: number, level: number) {
    const top: Point[] = [],
      ledge: Point[] = [],
      bottom: Point[] = []
    const slope = rand(-0.31, 0.28),
      angle = rand(0, 1.75),
      taper = rand(0.39, 0.9)
    const tilt = rand(0.12, 0.45),
      skid = size * rand(1.19, 2.57)
    const width = rand(0.56, 1.1) * size,
      depth = rand(0.55, 1.69) * size
    const y = size * rand(-0.31, 0.18)
    const shear = rand(0.46, 0.86) * size
    const point = (u: number, v: number, h: number): Point => [x + u * nx - v * nz, h, z + v * nx + u * nz]
    const cap = (u: number, v: number, raise = 0) => point(u * taper, v * taper, y + v * slope - u * tilt + raise)
    for (let i = 0; i < 6; i++) {
      const a = angle + ((i + rand(-0.21, 0.21)) * Math.PI) / 3
      const u = Math.cos(a) * width,
        v = Math.sin(a) * depth
      const t = rand(0.31, 0.65)
      top.push(cap(u, v))
      ledge.push(point(u + shear * t, v + skid * t, y + t * (level - 0.55 - y)))
      bottom.push(point(u * 1.37 + shear, v * 1.33 + skid, level - 0.55))
    }
    face(top, pick(tops), level)
    if (size > 0.7 && random() < 0.37) {
      for (let j = 0; j < 4; j++) {
        const du = rand(-0.16, 0.16) * width,
          dv = rand(-0.28, 0.28) * depth
        const p = (u: number, v: number) => cap(du + u, dv + v, 0.013)
        g.face([p(-0.035, -0.08), p(-0.035, 0.06), p(0.065, 0.25), p(0.035, -0.015)], pick([0x637a4b, 0x455d44]))
      }
    }
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6
      const c = pick(sides)
      face([top[i], ledge[i], ledge[j]], c, level)
      face([top[i], ledge[j], top[j]], random() < 0.35 ? pick(sides) : c, level)
      face([ledge[i], bottom[i], bottom[j], ledge[j]], pick(sides), level)
    }
  }

  function boulder(x: number, z: number, w: number, level: number) {
    const top: Point[] = [],
      rim: Point[] = [],
      foot: Point[] = []
    const angle = rand(0, 1.7),
      pitch = rand(0.26, 0.69),
      roll = rand(-0.51, 0.32)
    const skew = rand(-0.22, 0.18),
      width = rand(0.63, 1.13),
      rise = w * rand(0.32, 0.83)
    for (let i = 0; i < 7; i++) {
      const a = angle + ((i + rand(-0.18, 0.18)) * TAU) / 7
      const u = Math.cos(a) * width,
        v = Math.sin(a)
      const bevel = rand(0.42, 0.78)
      top.push([
        x + w * (bevel * u - 0.15),
        level + rise * (1 + bevel * (roll * v - pitch * u)),
        z + w * (bevel * v - 0.18),
      ])
      rim.push([x + w * (u + 0.05), level + rise * rand(0.06, 0.65), z + w * (v + skew)])
      foot.push([x + w * (u * 1.29 + 0.13), level - 0.42, z + w * (v * 1.21 + skew + 0.14)])
    }
    face(top, pick(tops), level)
    for (let i = 0; i < 7; i++) {
      const j = (i + 1) % 7
      face([top[i], rim[i], rim[j]], pick(sides), level)
      face([top[i], rim[j], top[j]], pick(sides), level)
      face([rim[i], foot[i], foot[j], rim[j]], pick(sides), level)
    }
    field.obstacle(x, z, w, current(x, z))
  }

  function fir(x: number, z: number, level: number) {
    if (random() < 0.22) rowan(g, needles, x, level, z, rand(4.41, 6.19))
    else riverFir(g, needles, x, level, z, rand(5.15, 8.2))
  }
  function finish(group: T.Group, material: T.Material) {
    g.finish(group)
    needles.finish(group, material)
  }
  return { fir, slab, boulder, finish }
}
