import type { Group } from 'three/webgpu'
import { bridgeTiles } from '../bridges.ts'
import type { WorldMap } from '../world.ts'
import { rand, resetSeed, Shapes, tint } from './geometry.ts'
import { stonePier } from './sentinel.ts'
import { bronze, iron, oak, tar } from './hall-craft.ts'

const sides = [-1, 1]
export const railOffset = 1.781

function deck(g: Shapes, length: number) {
  for (const z of [-1.48, -0.63, 0.63, 1.48]) {
    g.box(0, -0.243, z, length + 0.16, 0.286, 0.224, tar)
  }
  const count = Math.ceil(length / 0.322)
  const width = length / count
  for (let i = 0; i < count; i++) {
    const x = (i + 0.5) * width - length / 2
    const y = rand(0.021, 0.029)
    const plank = tint(i % 13 === 4 ? 0x886246 : 0x756454, 0.231)
    g.box(x, y - 0.073, 0, width - 0.009, 0.146, rand(3.43, 3.52), plank)
    for (const side of sides) {
      const edge = side * 1.54
      g.box(x, y, edge, 0.044, 0.01, 0.045, iron, Math.PI / 4)
      const split = x + rand(-0.104, 0.104)
      g.face([[split, y + 0.002, edge], [split + 0.025, y + 0.002, edge],
        [split - 0.018, y + 0.002, side * rand(0.17, 1.31)]], tar)
    }
  }
}

function trestle(g: Shapes, end: boolean) {
  g.box(0, -0.421, 0, 0.313, 0.238, 4.237, oak)
  for (const side of sides) {
    g.local(0, 0, side * railOffset, side === 1 ? 0 : Math.PI, () => {
      const height = 0.931
      const breadth = 0.304
      if (end) return g.local(0, 0, .334, 0, () => stonePier(g, side < 0))
      g.box(0, -1.06, 0, 0.373, 1.26, 0.371, tar)
      g.beam([0, -1.211, 0], [0, -0.446, -0.927], 0.203, oak)
      g.box(0, height / 2 - 0.247, 0, breadth, height + 0.494, breadth, tint(oak))
      g.box(0, height, 0, breadth + 0.065, 0.114, breadth + 0.065, iron)
      g.box(0, height + 0.064, 0, breadth - 0.041, 0.046, breadth - 0.041, 0x575254)
      for (const y of [-0.175, height - 0.224]) {
        g.box(0, y, 0, breadth + 0.035, 0.14, breadth + 0.035, iron)
        g.box(0, y, 0, 0.077, 0.077, breadth + 0.071, bronze, 0, 0, Math.PI / 4)
      }
    })
  }
}

export type Pier = { x: number; z: number; vertical: boolean }

function span(g: Shapes, length: number, pier: (offset: number) => void) {
  deck(g, length)
  const run = length - 0.636
  const bays = Math.ceil(run / 2.49)
  const bay = run / bays
  for (let i = 0; i <= bays; i++) {
    const x = i * bay - run / 2
    if (i && i < bays) pier(x)
    g.local(x, 0, 0, 0, () => trestle(g, i === 0 || i === bays))
    if (i === bays) continue
    for (const side of sides) {
      const z = side * railOffset
      const mid = x + bay / 2
      g.box(mid, 0.742, z, bay, 0.168, 0.222, tint(0x5c493c))
      g.box(mid, 0.057, z, bay, 0.22, 0.206, tar)
      for (const d of sides) {
        const u = mid + d * bay / 2
        g.beam([mid, 0.104, z], [u, 0.739, z], 0.145, oak, 0.131)
        g.beam([u, -1.114, z], [mid, -0.094, z], 0.174, oak)
        const brace = z + side * 0.095
        g.beam([u, -0.741, brace], [mid, 0.102, brace], 0.095, iron, 0.04)
      }
      g.box(mid, 0.083, z, 0.232, 0.232, 0.25, iron, 0, 0, Math.PI / 4)
      g.box(mid, 0.083, z, 0.064, 0.064, 0.288, bronze)
    }
  }
}

export function bridges(group: Group, map: WorldMap, piers: Pier[] = []): Set<number> {
  const g = new Shapes('water')
  const tiles = bridgeTiles(map.terrain, (start, across, vertical, length) => {
    resetSeed(start, across, 391)
    const center = start + (length - 1) / 2
    const x = vertical ? across : center, z = vertical ? center : across
    g.local(x, 0, z, vertical ? Math.PI / 2 : 0, () => span(g, length, offset => {
      piers.push({ x: vertical ? x : x + offset, z: vertical ? z - offset : z, vertical })
    }))
  })
  g.finish(group)
  return tiles
}
