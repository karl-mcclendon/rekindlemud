import { canopy, bushels } from './harvest-stall.ts'
import { Color } from 'three/webgpu'
import type { Tile } from '../protocol.ts'
import { pick, rand, TAU, tint, type Point, type Shapes } from './geometry.ts'
import { ashlar, granite } from './hall-craft.ts'

export const timber = 0x382f2c
export const iron = 0x29292d
export const cedar = 0x70513b
export const brass = 0xb18952
export const linen = 0xd6c09e
export const fire = new Color(3.4, 0.53, 0.061)
export const amber = new Color(2.37, 0.414, 0.057)

export function lantern(g: Shapes, x: number, y: number, z: number) {
  g.box(x, y + 0.103, z, 0.205, 0.134, 0.205, amber)
  g.box(x, y - 0.067, z, 0.205, 0.206, 0.205, fire)
  for (const s of [-1, 1]) {
    g.box(x, y + s * 0.188, z, 0.288, 0.05, 0.288, iron)
    for (const t of [-1, 1]) g.box(x + s * 0.106, y, z + t * 0.106, 0.022, 0.35, 0.022, iron)
  }
  g.box(x, y + 0.23, z, 0.18, 0.072, 0.18, 0x7e5e3e)
}

function lamp(g: Shapes) {
  g.shade(0, 0, 0, 1.4)
  const drop = g.footing(0, 0, 0.23)
  g.block(0, 0.16 - drop / 2, 0, 0.46, 0.32 + drop, 0.46, 0x817d76)
  g.box(0, 1.57, 0, 0.194, 2.58, 0.194, timber)
  for (const h of [0.38, 0.72, 2.61, 2.87]) g.box(0, h, 0, 0.215, 0.086, 0.215, iron)
  g.box(0, 2.945, 0, 0.16, 0.069, 0.16, 0x956839)
  g.box(0, 2.743, 0.169, 0.119, 0.134, 0.788, timber)
  g.beam([0, 2.26, 0.044], [0, 2.7, 0.303], 0.073, iron)
  g.box(0, 2.61, 0.431, 0.038, 0.23, 0.038, iron)
  lantern(g, 0, 2.26, 0.431)
}

function fence(g: Shapes, links?: Tile[]) {
  g.shade(0, 0, 0, 1.016)
  g.box(0, 0.516, 0, 0.165, 1.03, 0.175, tint(cedar))
  g.box(0, 1.045, 0, 0.193, 0.064, 0.2, 0x987854)
  g.box(0, 0.218, 0, 0.188, 0.11, 0.193, iron)
  const directions = links?.length ? links : [{ x: -1, z: 0 }, { x: 1, z: 0 }]
  for (const { x, z } of directions) {
    const reach = Math.hypot(x, z) / 2
    g.local(0, 0, 0, -Math.atan2(z, x), () => {
      for (const y of [0.36, 0.8]) g.box((reach + 0.064) / 2, y, 0, reach - 0.064, 0.131, 0.103, tint(0x604635))
    })
  }
}

function sign(g: Shapes) {
  g.shade(0, 0, 0, 1.34)
  const drop = g.footing(0, 0, 0.09)
  g.box(0, 1.02 - drop / 2, 0, 0.177, 2.05 + drop, 0.172, timber)
  g.box(0, 2.067, 0, 0.22, 0.07, 0.22, iron)
  for (const side of [-1, 1]) {
    const y = 1.605 + side * 0.18
    g.box(side * 0.036, y, 0.112, 0.89, 0.302, 0.078, tint(cedar))
    g.box(side * 0.44, y, 0.11, 0.21, 0.21, 0.076, cedar, 0, 0, Math.PI / 4)
    g.box(side * 0.08, y, 0.153, 0.54, 0.041, 0.02, linen)
    for (const d of [-1, 1]) {
      g.box(side * 0.28, y + d * 0.056, 0.162, 0.16, 0.043, 0.024, linen, 0, 0, -d * side * 0.71)
      g.box(-side * 0.31, y + d * 0.08, 0.157, 0.045, 0.045, 0.02, iron)
    }
  }
}

export function barrel(g: Shapes) {
  g.shade(0, 0, 0, 1.5)
  const ring = (y: number, radius: number): Point[] => Array.from({ length: 10 }, (_, i) => {
    const a = i * TAU / 10
    return [Math.sin(a) * radius, y, Math.cos(a) * radius]
  })
  const base = ring(-g.footing(0, 0, 0.32), 0.32)
  const belly = ring(0.46, 0.391)
  const cap = ring(0.914, 0.32)
  for (let i = 0; i < 10; i++) {
    const j = (i + 1) % 10
    const color = tint(cedar, 0.28)
    g.face([base[i], base[j], belly[j], belly[i]], color)
    g.face([belly[i], belly[j], cap[j], cap[i]], color)
    for (const h of [0.096, 0.46, 0.818]) {
      const a = (i + 0.5) * TAU / 10
      const r = h === 0.46 ? 0.37 : 0.326
      g.box(Math.sin(a) * r, h, Math.cos(a) * r, r * 0.673, 0.062, 0.029, iron, a)
    }
  }
  g.face(cap, tint(0x936e47))
  g.box(0.118, 0.942, 0.107, 0.098, 0.03, 0.098, timber)
}

export function crate(g: Shapes) {
  g.shade(0, 0, 0, 1.74)
  g.box(0, 0.399, 0, 0.815, 0.78, 0.815, tint(cedar))
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      g.box(0.373 * s, 0.415, 0.373 * t, 0.109, 0.819, 0.109, 0x966e48)
      g.box(0, 0.415 + 0.36 * s, 0.392 * t, 0.716, 0.107, 0.099, 0x866343)
      g.box(0.395 * t, 0.413 + 0.36 * s, 0, 0.099, 0.107, 0.716, 0x73533b)
    }
    g.box(0, 0.415, 0.413 * s, 0.093, 0.826, 0.048, 0x926840, 0, 0, s * 0.79)
    g.box(0.411 * s, 0.415, 0, 0.05, 0.819, 0.093, 0x976b46, 0, s * 0.78)
    g.box(0, 0.806, s * 0.236, 0.846, 0.043, 0.069, iron)
  }
}

function bench(g: Shapes) {
  g.shade(0, 0, 0, 2.0, 1.27)
  for (const s of [-1, 1]) {
    const drop = g.footing(0.394 * s, 0, 0.234)
    g.box(0.394 * s, 0.217 - drop / 2, 0, 0.144, 0.433 + drop, 0.468, timber)
    g.box(0.394 * s, 0.657, -0.225, 0.092, 0.614, 0.11, timber, 0, -0.123)
    g.box(0, 0.465, s * 0.111, 1, 0.081, 0.206, tint(cedar))
  }
  g.box(0, 0.845, -0.181, 1, 0.207, 0.077, 0x806445, 0, -0.123)
}

export function woodpile(g: Shapes) {
  g.shade(0, 0, 0, 1.85, 1.48)
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4 - i; j++) {
      const x = 0.234 * (j - 1.5 + i / 2)
      const y = 0.126 + i * 0.206
      const r = rand(0.113, 0.126)
      const angle = rand(0.01, 0.76)
      const ring = (z: number, radius: number): Point[] => Array.from({ length: 8 }, (_, k) => {
        const t = k * TAU / 8 + angle
        return [x + radius * Math.sin(t), y + radius * Math.cos(t), z]
      })
      const a = rand(-0.477, -0.397)
      const b = rand(0.396, 0.476)
      const bark = ring(a, r)
      const cut = ring(b, r)
      for (let k = 0; k < 8; k++) {
        const next = (k + 1) % 8
        g.face([bark[k], bark[next], cut[next], cut[k]], tint(0x533c2e, 0.31))
      }
      g.face(bark, tint(0xb5814d, 0.23))
      g.face(cut, tint(0xc18b54, 0.24))
      g.face(ring(b + 0.006, r * 0.58), tint(0x946035, 0.23))
    }
  }
  for (const s of [-1, 1]) {
    g.box(0, 0.865, s * 0.276, 0.16, 0.028, 0.052, linen)
    for (const d of [-1, 1]) g.beam([d * 0.076, 0.867, s * 0.276], [d * 0.482, 0.122, s * 0.276], 0.026, linen, 0.052)
  }
}

function cart(g: Shapes) {
  g.shade(0, 0, 0, 1.92, 2.08)
  g.box(0, 0.45, -0.124, 0.72, 0.109, 0.83, timber)
  for (const s of [-1, 1]) {
    g.box(s * 0.25, 0.42, 0.152, 0.061, 0.081, 0.872, cedar, 0, 0.27)
    for (const y of [0.568, 0.744]) {
      g.box(0.333 * s, y, -0.124, 0.065, 0.151, 0.814, tint(cedar))
      g.box(0, y, -0.124 + 0.39 * s, 0.635, 0.149, 0.063, tint(cedar))
    }
    g.local(0.429 * s, 0.354, -0.159, 0, () => {
      for (let i = 0; i < 10; i++) {
        const a = (i * TAU) / 10
        g.box(0, Math.cos(a) * 0.341, Math.sin(a) * 0.341, 0.092, 0.062, 0.23, iron, 0, a)
        if (i < 5) g.box(0, 0, 0, 0.05, 0.042, 0.681, 0x946649, 0, a)
      }
      g.box(0, 0, 0, 0.214, 0.142, 0.142, iron)
    })
  }
  for (const z of [-0.306, 0.057]) {
    g.rock(0, 0.779, z, 0.347, 0.397, 0.252, tint(0x987d5d))
    g.box(0, 1.114, z, 0.122, 0.092, 0.115, timber)
    g.rock(0, 1.177, z, 0.122, 0.079, 0.115, 0xaa906f)
  }
}

export function awning(g: Shapes, w: number, d: number, dye: number, strips: number) {
  const width = w / strips
  const fall = d * 0.391
  const path = (x: number, t: number): Point => [x, -fall * t - d * 0.058 * Math.sin(t * Math.PI), d * t]
  const hem = (x: number, drop: number): Point => [x, -fall - drop, d + 0.017]
  for (let i = 0; i < strips; i++) {
    const x = i * width - w / 2
    const end = x + width
    const color = tint(dye, 0.155)
    for (const t of [0, 0.5]) g.face([path(x, t), path(end, t), path(end, t + 0.5), path(x, t + 0.5)], color)
    const drop = rand(0.147, 0.224)
    g.face([path(x, 1), path(end, 1), hem(end, drop), hem(x + width / 3, drop + 0.06), hem(x, drop * 0.93)], color)
    g.face([hem(x, 0.048), hem(end, 0.048), hem(end, 0.074), hem(x, 0.074)], 0xb28754)
  }
  g.box(0, -fall / 2 - d * 0.099, d / 2, w - 0.04, 0.057, d * 1.026, dye, 0, 0.372)
  for (const s of [-1, 1]) g.beam([s * (w / 2 - 0.058), -0.072, 0], [s * (w / 2 - 0.058), -fall - 0.072, d], 0.064, timber)
}

export function goods(g: Shapes, bread: boolean) {
  g.box(0, 0.084, 0, 0.766, 0.168, 0.566, tint(cedar))
  for (const s of [-1, 1]) {
    g.box(0, 0.175, s * 0.253, 0.789, 0.065, 0.069, 0x97704a)
    g.box(s * 0.347, 0.175, 0, 0.076, 0.068, 0.512, 0x97704a)
  }
  const color = pick([0x943127, 0xc27632, 0x717138, 0x573345])
  for (const x of [-0.21, 0, 0.21]) {
    if (bread) g.rock(x, 0.235, 0, 0.115, 0.119, 0.265, tint(0xd59752), 0.2)
    else for (const z of [-0.125, 0.104]) g.rock(x, 0.221, z, 0.121, 0.119, 0.127, tint(color, 0.2))
  }
}

export function fabrics(g: Shapes) {
  for (const [i, shade] of [0x38504a, 0x914936, 0x646432].entries()) {
    g.box(0, 0.045 + i * 0.089, 0, 0.617 - i * 0.029, 0.083, 0.382, tint(shade), i * 0.063)
  }
  for (const side of [-1, 1]) {
    g.rock(side * 0.098, 0.343, 0, 0.113, 0.121, 0.139, side > 0 ? linen : 0x987443)
  }
}

export function sacks(g: Shapes) {
  for (const s of [-1, 1]) {
    const h = s > 0 ? 0.31 : 0.245
    const x = 0.208 * s
    g.rock(x, h, 0, 0.255, h, 0.288, tint(0xb49870, 0.21))
    g.box(x, 2 * h, 0, 0.144, 0.076, 0.134, timber)
    g.rock(x, 2 * h + 0.087, 0, 0.153, 0.101, 0.13, linen)
  }
}

function stall(g: Shapes) {
  const trade = pick(['bread', 'produce', 'cloth'] as const)
  g.shade(0,0,0,4.2,3.8)
  canopy(g, { bread: 0x853729, produce: 0x445837, cloth: 0x344c60 }[trade], trade === 'produce')
  g.local(.28, 0, -.73, 0, () => trade === 'produce' ? bushels(g) : sacks(g))
  for(const s of [-1,1]) {
    g.box(1.4*s,1.62,-1.46,.093,3.24,.098,timber)
    g.box(1.4*s,1.324,-.11,.093,2.648,.098,timber)
    g.beam([1.4*s,3.18,-1.46],[1.4*s,2.59,-.11],.087,timber)
    g.box(1.4*s,.45,.961,.159,.9,.151,timber)
    g.box(1.4*s,.45,.36,.159,.9,.151,timber)
    g.box(0,s<0?2.61:3.18,s<0?-.11:-1.46,3.08,.086,.083,timber)
  }
  for(let i=0;i<3;i++) {
    g.box(0,.918,.38+i*.27,3.03,.093,.26,tint(0x825a38))
    g.box(0,.327+i*.221,.978,2.812,.214,.085,tint(0x583922))
  }
  for (const x of [-.9, 0, .9]) {
    g.local(x, .962, .68, 0, () => {
      if (trade === 'cloth') fabrics(g)
      else goods(g, trade === 'bread')
    })
  }
  g.local(-.99,0,-.43,0,()=>barrel(g))
  if (trade === 'cloth') {
    for (const [i, color] of [0x384a60, 0x893f30, 0x69703d].entries()) {
      const x = .48 * i - 1.07
      const h = 1.12 + .11 * i
      g.box(x, 2.58 - h / 2, -.035, .424, h, .066, color)
      g.box(x, 2.68 - h, .003, .424, .046, .014, linen)
    }
    return
  }
  g.beam([.841,2.61,-.11],[.841,2.61,.92],.047,timber)
  g.box(.841,2.15,.92,.027,.92,.027,iron)
  g.box(.841,1.689,.92,.62,.021,.023,brass)
  for (const s of [-1,1]) {
    const x=.841+.27*s
    for(const k of [-1,1]) g.beam([x,1.69,.92],[x+k*.118,1.404,.92],.011,brass)
    g.rock(x,1.385,.92,.163,.033,.128,brass)
  }
}

function oldcrossing(g: Shapes) {
  const drop = g.footing(0, 0, .52)
  g.shade(0, 0, 0, 2.1)
  ashlar(g, 0, -.16 - drop, .08, 1.19, .31 + drop, .95, granite, .073)
  for (const side of [-1, 1]) {
    const x = side * .436
    const top = side > 0 ? .83 : .42
    ashlar(g, x, .131, .27, .304, top - .13, .534, 0x56565a, .067, .036)
    ashlar(g, x, top, .26, .326, .121, .556, 0x848079, .061)
    g.box(x, top + .124, .28, .148, .026, .144, iron)
  }
  g.beam([-.436, .53, .28], [.436, .94, .28], .103, timber, .142)
}

function bridgebrace(g: Shapes) {
  g.shade(0, 0, 0, 2.65, 1.75)
  g.local(0, 0, 0, -Math.PI / 4, () => {
    for (const x of [-.36, .36]) {
      for (const s of [-1, 1]) {
        g.beam(g.groundPoint(x, -.012, s * .309), [x, .674, s * .139], .115, cedar)
      }
      g.box(x, .218, 0, .09, .11, .605, timber)
      g.box(x, .649, 0, .15, .114, .63, cedar)
    }
    g.box(-.19, .811, 0, .916, .211, .218, 0xa87746)
    g.box(.565, .811, 0, .262, .211, .218, 0xa87746)
    g.box(.351, .755, 0, .166, .099, .218, 0xc29662)
    g.box(.703, .811, 0, .014, .204, .211, 0xd2a874)
    g.box(-.49, .811, 0, .142, .236, .246, iron)
    g.box(-.49, .811, 0, .073, .073, .287, brass, 0, 0, Math.PI / 4)
    g.box(-.698, .809, 0, .101, .109, .111, 0xbe925f)
  })
}

export const furnishings = { bench, crate, barrel, sign, lamp, cart, woodpile, fence, stall, oldcrossing, bridgebrace }
