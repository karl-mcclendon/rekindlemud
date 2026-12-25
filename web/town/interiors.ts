import { barrel, brass, cedar, crate, fabrics, goods, iron, lantern, linen, sacks, timber } from './furnishings.ts'
import { pick, rand, tint, type Shapes } from './geometry.ts'
import { houses, type House } from './houses.ts'
import { footprint } from '../world.ts'
import { furnace, toolRack } from './smithy.ts'
import { doorHinge, steps } from './village.ts'
import { floorHeight, ground } from '../stairs.ts'
import { indoorStations } from '../stations.ts'
import { dryingHide, vat, workshop as station } from './workshops.ts'
import { tradeStock } from './trade-stock.ts'

const sides = [-1, 1]
const honey = 0x966e4b
const seam = 0x302823
function floor(g: Shapes, kind: House, dye: number, radius: number, rear: number, depth: number, center: number) {
  const stone = kind === 'forge' || kind === 'bank' || kind === 'bakery'
  g.block(0, -0.24, center, 2 * radius + 0.362, 0.32, depth + 0.262, 0x736d64)
  g.box(0, -0.057, center, 2 * radius + 0.327, 0.07, depth + 0.215, timber)
  const rows = Math.ceil(depth * (stone ? 1.9 : 3.41))
  const columns = stone ? 4 * radius : radius
  const wood = kind === 'lodge' ? 0x7e593d : 0x8a6648
  for (let j = 0; j < rows; j++) {
    const z = rear - 0.081 + ((depth + 0.162) * (j + 0.5)) / rows
    for (let i = !stone && j % 2 ? -0.5 : 0; i < columns; i++) {
      const a = Math.max(0, i)
      const b = Math.min(columns, i + 1)
      const x = (radius + 0.105) * ((a + b) / columns - 1)
      const tile = kind === 'forge' ? 0x6b6663 : kind === 'bakery' ? 0x8d5f46 : (i + j) % 2 ? 0x9a9486 : 0x687079
      g.block(
        x,
        -0.032,
        z,
        ((2 * radius + 0.21) * (b - a)) / columns,
        0.04,
        (depth + 0.162) / rows,
        tint(stone ? tile : wood, 0.17)
      )
    }
  }
  if (stone && kind !== 'bank') return
  g.local(0, 0, -0.12, 0, () => {
    g.box(0, -0.009, 0, 1.76, 0.01, 2.43, dye)
    for (const d of sides) {
      g.box(0, -0.004, d * 1.048, 1.52, 0.006, 0.052, brass)
      g.box(d * 0.74, -0.003, 0, 0.049, 0.006, 2.052, brass)
      for (let j = -4; j <= 4; j++) g.box(j * 0.192, -0.008, d * 1.254, 0.124, 0.007, 0.084, linen)
    }
    for (const i of [-1, 0, 1]) {
      const side = i ? 0.153 : 0.58
      g.box(0, -0.004, i * 0.705, side, 0.004, side, brass, Math.PI / 4)
    }
    g.box(0, -0.001, 0, 0.445, 0.004, 0.445, dye, Math.PI / 4)
  })
}

function wall(g: Shapes, kind: House, length: number, high: boolean) {
  const h = high ? 2.12 : 0.266
  const stone = kind === 'bank'
  const wood = stone ? 0x797267 : timber
  g.box(0, h / 2, 0, length, h, 0.16, houses[kind].wall)
  if (high) {
    for (let i = 0; i < 3; i++) {
      g.block(0, 0.113 + i * 0.218, 0.086, length, 0.218, 0.029, tint(stone ? wood : cedar))
    }
    g.box(0, 0.66, 0.1, length, 0.08, 0.09, wood)
    for (const d of sides) {
      g.beam([d * (length / 2 - 0.046), h - 0.47, 0.085], [d * (length / 2 - 0.52), h, 0.085], 0.119, wood)
      g.box(d * (length / 2 - 0.147), h, 0.093, 0.183, 0.167, 0.109, iron)
      g.box(d * (length / 2 - 0.147), h, 0.155, 0.066, 0.066, 0.041, brass, 0, 0, Math.PI / 4)
    }
  }
  g.box(0, 0.062, 0.086, length, 0.125, 0.09, wood)
  g.box(0, h, 0, length, 0.112, 0.232, wood)
  g.box(0, h + 0.065, 0, length, 0.027, 0.185, stone ? 0x998e78 : honey)
}

function windowFrame(g: Shapes, x: number) {
  g.box(x, 1.377, 0.1, 0.826, 1.037, 0.106, timber)
  g.box(x, 1.377, 0.159, 0.675, 0.897, 0.044, 0x99acb8)
  for (const s of sides) g.box(x + s * 0.112, 1.377, 0.19, 0.055, 0.937, 0.038, timber)
  g.box(x, 1.48, 0.198, 0.749, 0.062, 0.044, timber)
  g.box(x, 0.857, 0.138, 0.926, 0.106, 0.16, honey)
}

export function chest(g: Shapes) {
  g.box(0, 0.227, 0.328, 0.881, 0.456, 0.447, cedar)
  g.box(0, 0.465, 0.328, 0.912, 0.127, 0.466, honey)
  for (const d of sides) g.box(d * 0.328, 0.299, 0.328, 0.071, 0.488, 0.488, iron)
  g.box(0, 0.423, 0.573, 0.117, 0.156, 0.048, brass)
}

function bed(g: Shapes, dye: number) {
  g.box(0, 0.193, 0.33, 2.08, 0.343, 0.554, timber)
  g.box(0, 0.417, 0.33, 1.941, 0.161, 0.527, linen)
  g.box(0.231, 0.449, 0.33, 1.423, 0.167, 0.557, dye)
  g.box(-0.36, 0.523, 0.33, 0.145, 0.056, 0.571, linen)
  g.box(-0.721, 0.53, 0.33, 0.32, 0.121, 0.443, 0xdeccb1, 0, 0, -0.13)
  for (const d of sides) g.box(d * 1.008, 0.333, 0.345, 0.103, 0.666, 0.579, cedar)
}

function hearth(g: Shapes, bakery: boolean) {
  const brick = bakery ? 0x975137 : 0x766f6a
  g.box(0, 1.02, 0.179, 1.359, 2.06, 0.269, 0x382022)
  for (const d of sides) {
    for (let j = 0; j < 5; j++) g.block(d * 0.553, 0.139 + j * 0.278, 0.302, 0.27, 0.278, 0.451, tint(brick, 0.26))
  }
  for (let j = 0; j < 3; j++) g.block(0, 1.499 + j * 0.22, 0.219, 1.38, 0.22, 0.302, tint(brick))
  g.block(0, 1.323, 0.308, 1.511, 0.165, 0.507, 0xbeae95)
  const ledge = bakery ? 0.632 : 0.163
  g.block(0, ledge / 2, 0.339, 1.463, ledge, 0.481, brick)
  g.box(0, ledge, 0.344, 1.402, 0.081, 0.493, iron)
  for (const d of [-1, 0, 1]) {
    g.rock(d * 0.213, ledge + 0.077, 0.433, 0.159, 0.067, 0.123, d ? 0x422923 : 0x8a2910)
  }
  g.flame(bakery ? 'oven' : 'lodge', 0, ledge + 0.081, 0.466)
  g.box(0, 1.144, 0.371, 0.912, 0.219, 0.23, iron)
}

export function shelf(g: Shapes, kind: House) {
  const books = kind === 'hall' || kind === 'cabin'
  const bakery = kind === 'bakery'
  g.box(0, 0.908, 0.143, 1.412, 1.799, 0.167, seam)
  for (const d of sides) g.box(d * 0.649, 0.9, 0.311, 0.104, 1.8, 0.419, cedar)
  for (let row = 0; row < 4; row++) {
    const y = 0.55 + row * 0.431
    g.box(0, y, 0.319, 1.449, 0.083, 0.463, row === 3 ? honey : cedar)
    if (row === 3) break
    for (let i = -2; i <= 2; i++) {
      const x = i * 0.229
      const color = pick([0x3a605f, 0x924534, 0x696947, 0x946132, 0x3e5061])
      if (books) {
        const h = rand(0.226, 0.347)
        g.box(x, y + 0.044 + h / 2, 0.347, 0.206, h, 0.228, color)
        g.box(x, y + 0.13, 0.467, 0.171, 0.046, 0.034, brass)
      } else if (bakery) {
        g.rock(x, y + 0.159, 0.377, 0.126, 0.137, 0.209, tint(0xd89c59, 0.27), 0.22)
      } else {
        g.rock(x, y + 0.17, 0.343, 0.119, 0.142, 0.12, color)
        g.box(x, y + 0.296, 0.343, 0.092, 0.119, 0.092, color)
        g.box(x, y + 0.357, 0.343, 0.106, 0.046, 0.106, brass)
      }
    }
  }
  for (const d of sides) {
    g.box(d * 0.285, 0.283, 0.352, 0.555, 0.44, 0.323, tint(honey))
    g.box(d * 0.116, 0.315, 0.529, 0.069, 0.062, 0.061, brass)
  }
}

function vault(g: Shapes) {
  g.box(0, 0.96, 0.24, 1.52, 1.923, 0.341, iron)
  g.box(0, 0.979, 0.422, 1.31, 1.666, 0.114, 0x687780)
  for (const d of sides) {
    g.box(-0.574, 0.971 + d * 0.555, 0.487, 0.212, 0.184, 0.131, brass)
    g.box(0.461, 0.971 + d * 0.661, 0.479, 0.102, 0.096, 0.091, brass)
  }
  for (let i = 0; i < 3; i++) g.box(0, 0.979, 0.514, 0.751, 0.064, 0.066, brass, 0, 0, (i * Math.PI) / 3)
  g.box(0, 0.979, 0.562, 0.193, 0.193, 0.054, iron, 0, 0, Math.PI / 4)
}

function banner(g: Shapes, x: number, dye: number, clinic: boolean) {
  g.box(x, 1.275, 0.125, 0.689, 1.276, 0.111, dye)
  for (const d of sides) {
    g.box(x, 1.298 + d * 0.59, 0.183, 0.741, 0.073, 0.095, brass)
    g.box(x, 1.306, 0.2, 0.13, 0.537, 0.054, linen, 0, 0, d < 0 ? Math.PI / 2 : 0)
    if (!clinic) g.box(x, 1.306, 0.217, 0.093, 0.407, 0.051, brass, 0, 0, (d * Math.PI) / 4)
  }
}

function sideWall(g: Shapes, kind: House, dye: number) {
  if (kind === 'joinery' || kind === 'tanyard' || kind === 'weavery') {
    tradeStock(g, kind)
    for (const side of sides) {
      g.local(side * 2.61, 0, 0, 0, () => {
        if (kind === 'tanyard') {
          g.local(0, 0, 0.47, 0, () => vat(g))
          g.local(0.88 * side, 0, 0.42, 0, () => vat(g))
        } else {
          chest(g)
          if (kind === 'weavery') {
            g.local(0, 0.53, 0.33, 0, () => fabrics(g))
            g.local(side * 0.96, 0, 0.38, 0, () => sacks(g))
          }
        }
      })
    }
    return
  }
  if (kind === 'bank') vault(g)
  else if (kind === 'forge') {
    furnace(g, false)
    for (const side of sides) g.local(side * 2.32, 0, 0, 0, () => chest(g))
    return
  } else if (kind === 'bakery') hearth(g, true)
  else shelf(g, kind)
  if (kind === 'hall' || kind === 'clinic') {
    for (const d of sides) banner(g, d * 1.122, dye, kind === 'clinic')
  } else {
    lantern(g, -1.081, 1.527, 0.238)
    g.box(-1.081, 1.945, 0.238, 0.058, 0.356, 0.058, iron)
    g.local(1.066, 0, 0, 0, () => chest(g))
  }
}

function teller(g: Shapes, dye: number) {
  g.shade(0, 0, -1, 3.3, 1.34)
  g.local(0, 0, -1.32, 0, () => counter(g, 'bank', dye))
  for (const d of sides) {
    g.block(d * 1.05, .4, -.992, .153, .8, .54, timber)
    g.box(d * 1.05, .114, -.992, .182, .16, .568, iron)
    g.box(d * 1.05, .655, -.708, .11, .064, .028, brass)
  }
  g.box(0, .5, -.817, .52, .391, .046, dye)
  for (const d of sides) g.box(.083 * d, .493, -.788, .047, .253, .026, brass, 0, 0, -d * .73)
  g.box(-.875, 1.015, -1.096, .116, .18, .112, iron)
  g.box(-.912, 1.212, -1.096, .032, .355, .026, linen, 0, 0, .32)
  g.box(-.96, 1.343, -1.096, .082, .221, .025, 0xb8ac91, 0, 0, .32)
  g.box(.62, .954, -.99, .673, .058, .437, cedar)
  for (const d of sides) g.box(.62 + d * .316, 1.011, -.99, .039, .108, .44, iron)
}

function counter(g: Shapes, kind: House, dye: number) {
  g.box(0, 0.352, 0.265, 2.231, 0.704, 0.375, cedar)
  for (let i = -4; i <= 4; i++) g.box(i * 0.242, 0.387, 0.46, 0.228, 0.515, 0.058, tint(honey, 0.25))
  g.box(0, 0.789, 0.319, 2.373, 0.172, 0.528, timber)
  g.box(0, 0.896, 0.319, 2.391, 0.053, 0.544, honey)
  g.local(0, 0.925, 0.34, 0, () => {
    if (kind === 'bakery' || kind === 'store') {
      for (let i = -3; i <= 3; i++) {
        if (kind === 'bakery') g.rock(i * 0.278, 0.115, 0, 0.144, 0.116, 0.233, tint(0xd89c59), 0.3)
        else {
          const color = i < -1 ? 0x943127 : i < 1 ? 0x717138 : 0xc27632
          for (const d of sides) g.rock(i * 0.26, 0.121, d * 0.105, 0.135, 0.142, 0.143, tint(color))
          g.rock(i * 0.26, 0.245, 0, 0.131, 0.121, 0.127, tint(color))
        }
      }
    } else if (kind === 'forge') {
      g.box(0, 0.061, 0, 0.135, 0.078, 0.493, cedar, 0.37)
      g.box(0.079, 0.102, 0.141, 0.486, 0.193, 0.162, iron, 0.37)
      for (const d of sides) g.block(0.695 * d, 0.099, 0, 0.358, 0.198, 0.26, 0xbcc5cb)
    } else if (kind === 'weavery') {
      fabrics(g)
      for (const d of sides) g.local(d * 0.736, 0, 0, 0, () => fabrics(g))
    } else {
      g.box(-0.441, 0.024, 0, 0.652, 0.048, 0.406, dye, 0.08)
      for (const d of sides) g.box(-0.441 + 0.152 * d, 0.061, 0, 0.279, 0.046, 0.367, linen, 0.08, 0, d * 0.09)
      for (let j = 0; j < 3; j++) g.box(0.432 + j * 0.18, 0.054 + j * 0.037, 0, 0.159, 0.108 + j * 0.074, 0.148, brass)
    }
  })
}

function loft(g: Shapes, kind: House) {
  if (kind === 'lodge') {
    for (const d of sides) {
      for (const z of [-2, 0, 2]) {
        g.local(2.34 * d, 0, z + d * 0.33, d > 0 ? Math.PI : 0, () => bed(g, z ? 0x42544e : 0x743e32))
      }
    }
    g.box(0, -0.008, 0, 1.62, 0.012, 7.31, 0x723e35)
    for (const d of sides) g.box(d * 0.706, 0, 0, 0.044, 0.012, 7.31, brass)
  } else {
    for (const x of [-1, 0, 1]) g.local(x, 0, 0, 0, () => crate(g))
    g.local(-0.967, 0.824, 0, 0.05, () => crate(g))
    g.local(0, 0.83, 0, 0, () => fabrics(g))
    g.local(1, 0.83, 0, 0, () => sacks(g))
  }
}

function provisions(g: Shapes, upstairs: boolean) {
  for (const d of sides) {
    g.local(d * 2.28, 0, 0.47, 0, () => d > 0 ? barrel(g) : sacks(g))
    g.local(d * 1.36, 0, 0.44, 0, () => {
      crate(g)
      if (upstairs) g.local(0, 0.828, 0, 0, () => d > 0 ? fabrics(g) : sacks(g))
      else g.local(0, 0.828, 0, 0, () => goods(g, d > 0))
    })
  }
  g.local(0, 0, 0.348, 0, () => sacks(g))
}

export function interior(g: Shapes, kind: House, facing: number, level: number) {
  const radius = (footprint(kind) - 1) / 2
  const hinge = doorHinge(kind)
  const rear = -radius - 0.066
  const depth = hinge.z - rear
  const center = (hinge.z + rear) / 2
  const far = facing === 0 || facing === 3 ? -1 : 1
  const frontNear = facing < 2
  const stairs = kind === 'lodge' || kind === 'store'
  const stock = kind === 'weavery' || kind === 'joinery' || kind === 'tanyard'
  const dye = kind === 'cabin' ? pick([0x764138, 0x374556, 0x384943]) : houses[kind].paint
  g.shade(0, 0, center, radius * 4.46, depth * 2)
  steps(g, kind)
  g.local(0, ground + level * floorHeight, 0, 0, () => {
    if (level) {
      loft(g, kind)
      g.local(0, 0, hinge.z, Math.PI, () => wall(g, kind, 1.25, !frontNear))
    } else {
      floor(g, kind, dye, radius, rear, depth, center)
      if (kind === 'bank') teller(g, dye)
      for (const site of indoorStations({ kind, x: 0, z: 0 })) station(g, site.kind, site.x, site.z)
    }
    g.local(0, 0, rear, 0, () => {
      wall(g, kind, 2 * radius + 0.076, frontNear)
      if (frontNear && (kind !== 'lodge' || level)) {
        for (const d of sides) windowFrame(g, d * 1.004)
        lantern(g, 0, 1.596, 0.224)
        g.box(0, 1.97, 0.224, 0.054, 0.311, 0.054, iron)
      }
      if (kind === 'store') {
        if (!level) counter(g, kind, dye)
        else g.local(0, 0, 0.355, 0, () => sacks(g))
        for (const d of sides) g.local(d * 2.34, 0, 0.066, 0, () => shelf(g, kind))
        return
      }
      if (level) {
        for (const d of sides) g.local(d * 1.98, 0, 0, 0, () => chest(g))
        return
      }
      if (kind === 'cabin' || kind === 'clinic') bed(g, dye)
      else if (kind === 'lodge') hearth(g, false)
      else if (kind !== 'bank') counter(g, kind, dye)
      if (kind === 'forge') {
        g.local(-2.91, 0, 0.22, 0, () => toolRack(g))
        g.local(2.96, 0, 0.04, 0, () => shelf(g, kind))
      } else if (stock) {
        for (const d of sides) {
          g.local(d * 2.94, 0, 0, 0, () => {
            if (d > 0 && kind !== 'weavery') g.local(0, 0, 0.23, 0, () => toolRack(g))
            else if (kind === 'tanyard') {
              for (const x of [-0.52, 0.52]) {
                g.box(x, 1.916, 0.182, 0.976, 0.094, 0.108, cedar)
                g.box(x, 0.347, 0.19, 0.976, 0.094, 0.108, cedar)
                g.local(x, 0, 0.253, 0, () => dryingHide(g))
              }
            } else if (kind === 'weavery') {
              g.local(0, 0, 0.421, 0, () => crate(g))
              g.local(0, 0.832, 0.421, 0, () => fabrics(g))
              g.local(d * 0.993, 0, 0.416, 0, () => sacks(g))
            } else chest(g)
            g.box(-d * 1.24, 1.93, 0.314, 0.061, 0.06, 0.54, iron)
            lantern(g, -d * 1.24, 1.661, 0.535)
          })
        }
      } else if (kind === 'bakery' || kind === 'lodge') {
        for (const d of sides) g.local(2.96 * d, 0, 0.034, 0, () => shelf(g, kind))
      }
    })
    for (const d of sides) {
      g.local(d * (radius + 0.02), 0, center, (-d * Math.PI) / 2, () => {
        wall(g, kind, depth, d === far)
        if (stairs && d === far) {
          for (const x of [-1.5, 1.5]) windowFrame(g, x)
          return
        }
        if (kind === 'store') provisions(g, !!level)
        else if (d === far) sideWall(g, kind, dye)
        else {
          g.local(-0.71, 0, 0, 0, () => chest(g))
          g.box(0.603, 0.165, 0.303, 1.33, 0.334, 0.424, cedar)
          g.box(0.603, 0.358, 0.303, 1.361, 0.107, 0.438, dye)
        }
      })
      g.local(((radius + 0.64) / 2) * d, 0, hinge.z, Math.PI, () => {
        wall(g, kind, radius - 0.6, !frontNear)
        if (!frontNear) windowFrame(g, 0)
      })
      for (const side of sides) {
        const high = d === far || (side < 0 ? frontNear : !frontNear)
        const h = high ? 2.29 : 0.486
        const z = side < 0 ? rear : hinge.z
        g.box((radius + 0.02) * d, h / 2, z, 0.223, h, 0.223, timber)
        g.box((radius + 0.02) * d, h, z, 0.251, 0.065, 0.251, honey)
      }
      const h = frontNear ? 0.494 : 2.189
      g.box(0.562 * d, h / 2, hinge.z, 0.134, h, 0.24, timber)
      g.box(0.562 * d, h, hinge.z, 0.168, 0.064, 0.254, brass)
    }
  })
}
