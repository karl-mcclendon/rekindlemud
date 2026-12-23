import { floorHeight, ground } from '../stairs.ts'
import { amber, brass, cedar, iron, lantern, linen, timber } from './furnishings.ts'
import { tint, type Shapes } from './geometry.ts'
import { carvedPost, emblem, postBase, storyPanel } from './carving.ts'
import { goods } from './furnishings.ts'
import { TAU, rand, type Point } from './geometry.ts'
import { wings } from './hall-craft.ts'
import { houses } from './houses.ts'
import { chest, shelf } from './interiors.ts'
import { hall, hallSteps } from './great-hall.ts'
import { doorHinge } from './village.ts'

const sides = [-1, 1]
const cloth = 0x53633e
const midnight = 0x243023
const oak = 0x95704f
const walnut = 0x44342b
const stone = 0x8a8479
const half = 6.91

function deck(g: Shapes, x1: number, x2: number, z1: number, z2: number) {
  const w = x2 - x1
  const d = z2 - z1
  g.box(x1 + w / 2, -floorHeight / 2 - ground, z1 + d / 2, w, floorHeight, d, walnut)
  g.box(x1 + w / 2, -ground / 2 - 0.022, z1 + d / 2, w, ground, d, walnut)
  const columns = Math.ceil(w / 2.35)
  const rows = Math.ceil(d / 0.34)
  for (let j = 0; j < rows; j++) {
    for (let i = j % 2 ? -0.5 : 0; i < columns; i++) {
      const a = (Math.max(i, 0) * w) / columns
      const b = (Math.min(i + 1, columns) * w) / columns
      const color = 0x805f46
      g.block(x1 + (a + b) / 2, -0.034, z1 + ((j + 0.5) * d) / rows, b - a, 0.038, d / rows, tint(color, 0.11))
    }
  }
}

function compass(g: Shapes, x: number, z: number, radius: number) {
  for (let i = 0; i < 8; i++) {
    g.local(x, 0, z, (i * Math.PI) / 4, () => {
      const length = i % 2 ? radius * 0.69 : radius
      for (const d of sides) {
        g.face(
          [
            [0, 0, length],
            [d * radius * 0.131, 0, radius * 0.265],
            [0, 0, 0],
          ],
          d > 0 ? brass : linen
        )
      }
    })
  }
  g.box(x, 0.003, z, radius * 0.29, 0.006, radius * 0.29, brass, Math.PI / 4)
}

function rug(g: Shapes, w: number, d: number) {
  g.box(0, -0.013, 0, w, 0.011, d, midnight)
  g.box(0, -0.009, 0, w - 0.2, 0.01, d - 0.2, cloth)
  for (const s of sides) {
    g.box(s * (w / 2 - 0.094), -0.005, 0, 0.052, 0.006, d - 0.14, brass)
    g.box(0, -0.004, s * (d / 2 - 0.094), w - 0.14, 0.006, 0.052, brass)
    const tufts = Math.ceil(w / 0.21)
    for (let i = 0; i < tufts; i++) {
      g.box(w * ((i + 0.5) / tufts - 0.5), -0.011, s * (d / 2 + 0.036), 0.115, 0.006, 0.08, linen)
    }
  }
}

const moss = 0x364f3b
function wainscot(g: Shapes, length: number, high: boolean) {
  const h = high ? 3.84 : 0.33
  g.box(0, h / 2, 0, length, h, 0.32, timber)
  const boards = Math.round(length / 0.32)
  for (let i = 0; i < boards; i++) {
    const x = length * ((i + 0.5) / boards - 0.5)
    g.box(x, h / 2, 0.161, length / boards - 0.012, h, 0.063, tint(0x4f3423, 0.22))
  }
  g.box(0, h, 0, length + 0.12, 0.14, 0.47, cedar)
  g.box(0, 0.078, 0, length, 0.16, 0.45, stone)
  const bays = Math.ceil(length / 4)
  for (let i = 0; i <= bays; i++) {
    const x = length * (i / bays - 0.5)
    g.box(x, h / 2, 0.177, 0.31, h + 0.16, 0.374, cedar)
    if (!high) continue
    const freestanding = i > 0 && i < bays && (x !== 0 || length > 13)
    if (freestanding) {
      postBase(g, x, 0.21, 0.574)
      carvedPost(g, x, 0.244, 1.063, h - 0.203, 0.424)
    }
    for (const s of sides) {
      if ((i === 0 && s < 0) || (i === bays && s > 0)) continue
      g.beam([x, h - 1, 0.213], [x + s * 0.9, h, 0.213], 0.171, oak)
    }
    if (freestanding) {
      g.box(x, 2.61, 0.441, 0.081, 0.082, 0.453, iron)
      lantern(g, x, 2.35, 0.61)
    }
  }
}

export function trestle(g: Shapes, length: number, benchOffset = 0) {
  g.shade(0, 0, 0, 2.89, length + 0.57)
  for (const i of [-1, 0, 1]) g.box(i * 0.34, 0.798, 0, 0.335, 0.104, length, tint(0x94643b, 0.19))
  for (const s of sides) {
    const z = s * (length / 2 - 0.34)
    for (const d of sides) g.beam([d * 0.42, 0, z], [d * 0.21, 0.76, z], 0.125, cedar)
    g.box(0, 0.691, z, 1.04, 0.11, 0.158, timber)
    if (benchOffset) {
      g.box(s * benchOffset, 0.459, 0, 0.382, 0.089, length - 0.12, tint(oak))
      for (const t of sides) g.box(s * benchOffset, 0.211, t * z, 0.307, 0.427, 0.131, cedar)
    }
  }
  g.box(0, 0.308, 0, 0.103, 0.141, length - 0.34, cedar)
  g.box(0, 0.857, 0, 0.365, 0.016, length + 0.018, moss)
  for (const s of sides) {
    g.box(s * 0.142, 0.87, 0, 0.022, 0.014, length, brass)
    for (let i = 0; i < 4; i++) {
      const z = ((i - 1.5) * length) / 4 + rand(-0.074, 0.074)
      g.rock(s * 0.34, 0.868, z, 0.166, 0.031, 0.17, tint(0xc9ad85, 0.22))
      g.rock(s * 0.35, 0.921, z + 0.26, 0.061, 0.093, 0.062, 0x895431)
    }
  }
  g.local(0, 0.88, 0, Math.PI / 2, () => goods(g, !!benchOffset))
  for (const s of sides) {
    const z = s * length * 0.317
    g.box(0, 0.895, z, 0.173, 0.068, 0.173, brass)
    g.box(0, 1.022, z, 0.074, 0.244, 0.074, linen)
    g.flame('candle', 0, 1.144, z)
  }
}

function garland(g: Shapes, span: number) {
  const at = (t: number): Point => [
    (t - 0.5) * span,
    3.812 - 0.393 * Math.sin(t * Math.PI),
    0.384 + 0.047 * Math.sin(4.71 * t),
  ]
  for (let i = 0; i < 18; i++) {
    const [x, y, z] = at(i / 18)
    g.beam([x, y, z], at((i + 1) / 18), 0.028, 0x60412b)
    for (let j = 0; j < 5; j++) {
      const a = (TAU * j) / 5 + 0.235 * i
      const hue = j % 2 ? 0x6d793b : 0x475d37
      g.face(
        [
          [x, y, z],
          [x + 0.085, y - 0.134, z + 0.082],
          [x + 0.245, y + Math.cos(a) * 0.181, z + 0.183 * Math.sin(a)],
        ],
        tint(hue, 0.344)
      )
    }
    if (i % 3 === 0) g.rock(x, y - 0.083, z + 0.069, 0.093, 0.099, 0.091, 0xb85422)
  }
}

function runner(g: Shapes) {
  for (const s of sides) {
    for (let i = 0; i < 4; i++) {
      const z = 4.94 - 2.66 * i
      for (const d of sides) {
        g.beam([0, 0.035, z], [d * 0.461, 0.035, z + s * 0.491], 0.038, 0xb37943)
        g.beam([d * 0.461, 0.035, z + s * 0.491], [0, 0.035, z + s * 0.945], 0.038, 0xb37943)
      }
      g.box(0, 0.038, z + s * 0.447, 0.129, 0.012, 0.129, brass, Math.PI / 4)
    }
  }
}

function dais(g: Shapes) {
  g.box(0, 0.124, 0, 5.82, 0.246, 2.43, timber)
  for (let i = -4; i <= 4; i++) g.box(0, 0.25, i * 0.319, 5.79, 0.069, 0.314, tint(oak))
  g.box(0, 0.081, 1.492, 5.66, 0.163, 0.392, cedar)
  g.local(0, 0.284, 0.481, Math.PI / 2, () => trestle(g, 4.62))
  for (const x of [-1.41, 0, 1.41]) {
    g.box(x, 0.53, -0.55, 0.677, 0.51, 0.549, timber)
    g.box(x, 0.808, -0.55, 0.71, 0.094, 0.575, 0x6a3022)
    g.box(x, 1.129, -0.823, 0.66, 1.24, 0.09, cedar)
    for (const s of sides) g.box(x + s * 0.333, 1.15, -0.821, 0.084, 1.498, 0.109, oak)
  }
  g.box(0, 2.59, -1.184, 2.33, 2.362, 0.097, moss)
  g.box(0, 3.82, -1.239, 2.684, 0.089, 0.128, brass)
  for (const s of sides) g.box(s * 1.066, 2.6, -1.129, 0.036, 2.36, 0.032, brass)
  g.local(0, 2.804, -1.093, 0, () => emblem(g, 0.959))
}

function assembly(g: Shapes, far: number, frontNear: boolean, front: number) {
  g.local(0, 0, -half, 0, () => wainscot(g, 2 * half, frontNear))
  g.local(0, 0, -half + 1.45, 0, () => dais(g))
  g.box(0, 0.014, 1.394, 2.609, 0.028, 10.68, 0x692c21)
  runner(g)
  for (const s of sides) {
    g.box(s * 1.18, 0.032, 1.394, 0.066, 0.013, 10.68, brass)
    g.box(s * 1.066, 0.032, 1.394, 0.029, 0.013, 10.68, 0xb2864a)
    for (let i = 0; i < 13; i++) g.box(s * 0.935, 0.032, 6.2 - i * 0.827, 0.108, 0.013, 0.108, brass, Math.PI / 4)
    g.local(s * 3, 0, 0, 0, () => trestle(g, 4.82, 0.937))
    g.local(s * half, 0, 0, (-s * Math.PI) / 2, () => wainscot(g, 2 * half, s === far))
    g.local((s * (half + 1.67)) / 2, 0, front, Math.PI, () => wainscot(g, half - 1.67, !frontNear))
    if (frontNear) {
      g.local(s * 2.254, 2.217, -half + 0.272, 0, () => storyPanel(g, s > 0))
      g.local(s * 5, 0, -half + 0.22, 0, () => shelf(g, 'hall'))
      for (const x of [1.7275, 5.1825]) g.local(s * x, 0, -half, 0, () => garland(g, half / 2))
    }
    for (const z of [s * 1.72, s * 5.17]) {
      g.local(far * half, 0, z, (-far * Math.PI) / 2, () => {
        garland(g, half / 2)
        windowBay(g, 0)
      })
    }
  }
}

function council(g: Shapes) {
  rug(g, 4.224, 4.284)
  for (const d of sides) {
    compass(g, 0, d * 1.253, 0.55)
    for (const z of sides) g.box(d * 1.601, 0, z * 1.614, 0.204, 0.007, 0.204, brass, Math.PI / 4)
    g.box(d * 1.05, 0.411, 0, 0.238, 0.823, 0.582, timber)
    for (const y of [0.094, 0.705]) g.box(d * 1.05, y, 0, 0.401, 0.169, 0.739, cedar)
  }
  g.box(0, 0.313, 0, 2.16, 0.146, 0.132, walnut)
  g.box(0, 0.775, 0, 2.681, 0.133, 0.769, timber)
  g.box(0, 0.845, 0, 2.738, 0.059, 0.813, brass)
  g.box(0, 0.919, 0, 2.851, 0.104, 0.886, cedar)
  g.local(0, 0.978, 0, -0.044, () => {
    g.box(0, 0, 0, 1.86, 0.022, 0.705, linen)
    for (const d of sides) g.box(d * 0.883, 0.047, 0, 0.102, 0.1, 0.741, stone, 0, 0, 0.41)
    for (let i = -2; i <= 2; i++) {
      const x = i * 0.273
      const z = Math.sin(i * 1.51) * 0.121
      g.box(x, 0.016 + i * 0.001, z, 0.352, 0.01, 0.082, 0x469298, Math.cos(i * 1.51) * -0.55)
      g.rock(x + 0.05, 0.029, z - 0.152, 0.092, 0.115, 0.093, tint(0x708767, 0.32))
    }
    for (const d of sides) {
      const x = d * 0.461
      g.box(x, 0.139, 0.14, 0.027, 0.265, 0.026, walnut)
      g.box(x + 0.076, 0.206, 0.14, 0.151, 0.104, 0.045, d < 0 ? 0xb5382a : cloth)
    }
  })
  g.box(-1.167, 1.016, 0, 0.317, 0.11, 0.451, midnight, -0.13)
  g.box(-1.177, 1.108, 0, 0.306, 0.088, 0.439, 0x9c4031, 0.16)
  g.box(-1.177, 1.157, 0, 0.108, 0.016, 0.108, brass, 0.94)
  g.box(1.169, 1.002, 0, 0.267, 0.056, 0.261, brass)
  g.box(1.169, 1.177, 0, 0.119, 0.311, 0.117, linen)
  g.flame('candle', 1.169, 1.332, 0)
}

function stairs(g: Shapes, x: number, upper: boolean) {
  const side = Math.sign(x)
  for (let i = 0; i < 20; i++) {
    const z = 1.4 - i * 0.2
    const y = (floorHeight * (i + 0.5)) / 20
    g.box(x, y / 2 - 0.026, z, 1.07, y, 0.201, timber)
    g.box(x, y - 0.025, z, 1.086, 0.047, 0.211, tint(oak))
    g.box(x, y - 0.021, z + 0.094, 1.085, 0.033, 0.035, brass)
    g.box(x, y - 0.007, z, 0.598, 0.021, 0.209, cloth)
    g.box(x, y - 0.086, z + 0.104, 0.598, 0.156, 0.014, midnight)
  }
  for (const d of sides) {
    const post = x + d * 0.537
    const level = (t: number) => floorHeight * (upper ? 1 : t)
    for (let i = 0; i <= 8; i++) {
      const end = i === 0 || i === 8
      const w = end ? 0.129 : 0.062
      const z = 1.5 - i / 2
      const y = level(i / 8)
      g.box(post, y + 0.229, z, w, 0.736, w, timber)
      if (end) {
        g.box(post, y + 0.598, z, 0.166, 0.085, 0.166, brass)
        g.rock(post, y + 0.718, z, 0.081, 0.092, 0.081, amber)
      }
    }
    g.beam([post, level(0) + 0.538, 1.5], [post, level(1) + 0.538, -2.5], 0.093, cedar)
    g.beam([post, level(0) + 0.598, 1.5], [post, level(1) + 0.598, -2.5], 0.048, brass)
  }
  if (upper) return
  const face = x - side * 0.535
  g.beam([face, 2.97, -2.478], [face, 0.104, 1.107], 0.109, oak)
  for (let i = 0; i < 4; i++) {
    const h = 2.403 - i * 0.64
    g.local(face, 0, -2.1 + i * 0.8, (-side * Math.PI) / 2, () => {
      for (const s of sides) {
        g.box(s * 0.183, h / 2 + 0.09, 0.009, 0.341, h, 0.031, cedar)
        g.box(s * 0.183, h / 2 + 0.09, 0.024, 0.235, h - 0.139, 0.018, tint(0x76472d))
        g.box(s * 0.081, Math.min(0.976, h * 0.62), 0.042, 0.067, 0.087, 0.037, brass)
      }
    })
  }
}

function windowBay(g: Shapes, x: number) {
  g.box(x, 1.487, 0.104, 1.016, 1.66, 0.118, timber)
  g.box(x, 1.535, 0.162, 0.815, 1.375, 0.053, 0xaddce1)
  g.box(x, 2.044, 0.176, 0.863, 0.321, 0.043, amber)
  g.box(x, 1.554, 0.201, 0.069, 1.463, 0.047, cedar)
  for (const y of [1.28, 1.874]) g.box(x, y, 0.208, 0.869, 0.066, 0.057, cedar)
  g.box(x, 0.811, 0.179, 1.151, 0.114, 0.172, oak)
  g.box(x, 2.313, 0.145, 1.163, 0.101, 0.134, walnut)
  g.box(x, 2.334, 0.207, 0.181, 0.181, 0.09, brass, 0, 0, Math.PI / 4)
}

function tapestry(g: Shapes) {
  g.box(0, 1.449, 0.119, 1.882, 2.164, 0.106, midnight)
  g.box(0, 1.461, 0.173, 1.655, 1.892, 0.041, cloth)
  g.box(0, 2.538, 0.142, 2.136, 0.093, 0.121, brass)
  for (const d of sides) {
    g.box(d * 0.849, 1.446, 0.191, 0.043, 2.092, 0.044, brass)
    g.beam([0, 1.057, 0.221], [d * 0.673, 1.369, 0.221], 0.069, brass)
  }
  wings(g, 0, 1.611, 0.224, 0.393)
  g.box(0, 2.118, 0.213, 0.154, 0.154, 0.05, linen, 0, 0, Math.PI / 4)
  for (let i = -4; i <= 4; i++) g.box(i * 0.205, 0.352, 0.137, 0.111, 0.153, 0.103, brass)
}

function wall(g: Shapes, length: number, high: boolean) {
  const h = high ? 2.817 : 0.315
  g.box(0, h / 2, 0, length, h, 0.168, high ? houses.greathall.wall : cedar)
  if (high) {
    for (const y of [0.159, 0.466]) g.block(0, y, 0.073, length, 0.307, 0.093, tint(stone))
    g.box(0, 0.651, 0.095, length, 0.116, 0.124, cedar)
    for (const d of sides) {
      const x = d * (length / 2 - 0.064)
      g.beam([x, h - 0.657, 0.101], [x - d * 0.657, h, 0.101], 0.126, timber)
    }
  }
  g.box(0, 0.067, 0.098, length, 0.141, 0.117, walnut)
  g.box(0, h, 0, length, 0.145, 0.214, timber)
  g.box(0, h + 0.082, 0, length, 0.048, 0.184, oak)
}

function pillar(g: Shapes, x: number, z: number, high: boolean) {
  const h = high ? 2.973 : 0.469
  g.box(x, h / 2, z, 0.237, h, 0.237, timber)
  g.box(x, 0.149, z, 0.295, 0.32, 0.295, stone)
  g.box(x, h - 0.044, z, 0.299, 0.114, 0.299, oak)
  g.box(x, h + 0.029, z, 0.263, 0.046, 0.263, brass)
}

function sconce(g: Shapes, x: number) {
  g.box(x, 1.924, 0.132, 0.139, 1.676, 0.15, timber)
  g.box(x, 2.336, 0.239, 0.096, 0.091, 0.367, iron)
  g.box(x, 2.219, 0.344, 0.043, 0.242, 0.043, iron)
  lantern(g, x, 1.847, 0.344)
}

function archive(g: Shapes, x: number) {
  g.local(x, 0, 0, 0, () => shelf(g, 'hall'))
  g.box(x, 1.952, 0.329, 1.541, 0.155, 0.481, timber)
  g.box(x, 2.049, 0.324, 1.617, 0.074, 0.534, oak)
  g.box(x, 1.959, 0.573, 0.318, 0.082, 0.047, brass)
}

function bench(g: Shapes, x: number) {
  g.box(x, 0.206, 0.297, 1.696, 0.376, 0.455, timber)
  g.box(x, 0.404, 0.296, 1.739, 0.091, 0.484, oak)
  g.box(x, 0.488, 0.302, 1.531, 0.109, 0.477, cloth)
  for (const d of sides) g.box(x + d * 0.594, 0.546, 0.302, 0.054, 0.019, 0.471, brass)
}

function walls(g: Shapes, far: number, frontNear: boolean, front: number, edge: number) {
  g.local(0, 0, -edge, 0, () => {
    wall(g, 2 * edge, frontNear)
    if (frontNear) {
      tapestry(g)
      for (const d of sides) {
        sconce(g, d * 1.325)
        archive(g, d * 2.554)
      }
    } else {
      chest(g)
      for (const d of sides) bench(g, 2.339 * d)
    }
  })
  for (const d of sides) {
    g.local(d * edge, 0, (front - edge) / 2, (-d * Math.PI) / 2, () => {
      wall(g, edge + front, d === far)
      if (d === far) {
        if (frontNear) windowBay(g, 0)
        else tapestry(g)
        for (const s of sides) {
          sconce(g, s * 1.245)
          archive(g, s * 2.418)
        }
      } else {
        chest(g)
        for (const s of sides) bench(g, s * 2.223)
      }
    })
    pillar(g, d * edge, -edge, d === far || frontNear)
    pillar(g, d * edge, front, d === far || !frontNear)
    const middle = edge / 2
    g.local(d * middle, 0, front, Math.PI, () => {
      wall(g, edge, !frontNear)
      if (!frontNear) g.local(0, 0, -0.054, 0, () => windowBay(g, 0))
    })
  }
  if (!frontNear) g.local(0, 0, front, Math.PI, () => tapestry(g))
}

export function stairwell(g: Shapes, x: number, upper: boolean, extent: number, front: number) {
  g.local(0, ground, 0, 0, () => stairs(g, x, upper))
  if (upper) g.local(0, ground + floorHeight, 0, 0, () => {
    deck(g, -extent, extent, -extent, -2.5)
    deck(g, -extent, extent, 1.5, front)
    deck(g, -extent, x - 0.55, -2.5, 1.5)
    deck(g, x + 0.55, extent, -2.5, 1.5)
  })
}

export function hallInterior(g: Shapes, facing: number, floor: number) {
  const far = facing === 0 || facing === 3 ? -1 : 1
  const upper = floor === 1
  const edge = upper ? half + 0.14 : half
  const front = doorHinge('greathall').z + (upper ? 0.14 : 0)
  hallSteps(g, upper ? hall.front : half)
  g.shade(0, 0, 0, 22, 21)
  if (upper) {
    for (const s of sides)
      g.local(0, 0, s * half, s > 0 ? 0 : Math.PI, () => {
        for (let i = -3; i <= 3; i++) g.local(i * 1.73, 0, 0, 0, () => windowBay(g, 0))
      })
  }
  stairwell(g, 6 * far, upper, edge + 0.128, front + 0.128)
  g.local(0, ground + floorHeight * floor, 0, 0, () => {
    if (upper) {
      council(g)
      walls(g, far, facing < 2, front, edge)
    } else {
      const boards = 40
      for (let i = 0; i < boards; i++) {
        for (let j = 0; j <= 4; j++) {
          const a = Math.max(0, j - (i % 2) * 0.5),
            b = Math.min(4, j + 1 - (i % 2) * 0.5)
          if (b > a)
            g.box(
              half * ((2 * (i + 0.5)) / boards - 1),
              -0.21,
              -half + ((a + b) * half) / 4,
              (2 * half) / boards - 0.009,
              0.42,
              ((b - a) * half) / 2 - 0.009,
              tint(0x79553e, 0.217)
            )
        }
      }
      assembly(g, far, facing < 2, front)
    }
  })
}
