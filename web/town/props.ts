import { firLight, firShade } from './fir.ts'
import type { Kind } from '../world.ts'
import { broadleafCrown, broadleafPalettes, sprayColors } from './garden.ts'
import { fireTree } from './fire-tree.ts'
import { pick, rand, TAU, tint, type Point, type Shapes } from './geometry.ts'

export const cutHeight = 0.7

function trunk(g: Shapes, height: number, width: number, bark: number, lean = 0) {
  const axis = (y: number): Point => {
    const x = lean * (y + 0.11) / (height + 0.11)
    return [x, y, -x]
  }
  const cut = axis(cutHeight)
  g.fixed(() => {
    const root = axis(lean ? -0.11 : 0)
    root[1] = Math.min(root[1], -g.footing(0, 0, width / 2))
    g.beam(root, cut, width, bark)
    g.beam(cut, axis(cutHeight + 0.014), width * 0.84, 0xedc383)
    g.beam(axis(cutHeight + 0.014), axis(cutHeight + 0.02), width * 0.48, 0xc88a50)
  })
  g.beam(cut, axis(height), width, bark)
}

function tree(g: Shapes) {
  const bark = pick([0x5e4936, 0x685145, 0x504138])
  const leaf = pick([0x354f40, 0x425b45, 0x3d593e, 0x2e4c40])
  const lean = pick([-0.217, 0.217])
  const crown = rand(3.65, 4.09)
  g.shade(0, 0, 0, 3.049)
  trunk(g, 1.53, 0.351, bark, lean)
  const turn = rand(0, TAU)
  for (let i = 0; i < 4; i++) {
    const a = turn + (i * TAU) / 4
    const dx = 0.611 * Math.sin(a)
    const dz = 0.611 * Math.cos(a)
    g.fixed(() => g.beam(g.groundPoint(dx * 0.76, 0.014, dz * 0.76), [0.05 * lean, 0.424, -0.05 * lean], 0.148, bark))
  }
  const stem = (t: number): Point => [lean - 0.31 * t * t, 1.53 + t * (crown - 0.98), -lean + 0.42 * t * t]
  for (let i = 0; i < 5; i++) g.beam(stem(i / 5), stem((i + 1) / 5), 0.24 - i * 0.048, bark)
  broadleafCrown(g, stem, crown, bark, (root, span) => {
    g.leaves(root, span, [0x233730, leaf, pick([0x61744e, 0x576e48, 0x526c50, 0x637448])])
  })
}

function bush(g: Shapes) {
  const palette = pick(broadleafPalettes)
  const turn = rand(0, TAU)
  const height = rand(.82, 1.08)
  g.shade(0, 0, 0, 1.72)
  for (let i = 0; i < 7; i++) {
    const a = turn + i * 2.4
    const reach = .09 + i * .057
    const x = reach * Math.cos(a), z = reach * Math.sin(a)
    const y = height * (.88 - i * .086) * rand(.88, 1.08)
    const base = g.groundPoint(x * .28, -.045, z * .28)
    const fork: Point = [x * .63, y * .48, z * .63]
    const tip: Point = [x, y, z]
    g.beam(base, fork, .046, palette.bark)
    g.beam(fork, tip, .026, palette.bark)
    g.leaves(tip, rand(.21, .29), sprayColors(palette))
    if (i < 4) {
      const side: Point = [x - .23 * Math.sin(a), y * .72, z + .23 * Math.cos(a)]
      g.beam(fork, side, .022, palette.bark)
      g.leaves(side, rand(.15, .22), sprayColors(palette))
    }
  }
}

function rock(g: Shapes) {
  const stone = pick([0x888580, 0x7d7d77, 0x777b7c])
  const turn = rand(0, TAU)
  g.shade(0, 0, 0, 1.83)
  g.rock(0, 0.223, 0, 0.526, rand(0.421, 0.649), 0.481, stone, turn)
  for (let i = 0; i < 4; i++) {
    const a = turn + (i * TAU) / 4
    const r = 0.263 - 0.059 * i
    g.rock(0.427 * Math.sin(a), r * 0.411, 0.427 * Math.cos(a), r, r * 0.86, r * 0.878, tint(stone, 0.194), a)
  }
}

function evergreen(g: Shapes, tall: boolean) {
  const height = tall ? rand(5.2, 8.3) : rand(2.3, 4.3)
  const radius = height * rand(0.18, 0.25)
  const bark = pick([0x564136, 0x493731, 0x694732])
  const lean = height * rand(0.049, 0.122)
  const base = 0.36
  const stem = (t: number): Point => [-t * t * lean, height * (base + (1 - base) * t), t * t * lean * 0.66]
  const width = Math.max(0.12, radius * 0.19)
  g.shade(0, 0, 0, 3.1 * radius)
  trunk(g, height * base, width, bark)
  for (let i = 0; i < 5; i++) g.beam(stem(i / 5), stem((i + 1) / 5), width * (0.83 - 0.16 * i), bark)
  const tiers = Math.floor(7 + height * 0.67)
  for (let i = 0; i < tiers; i++) {
    const t = Math.min(1, (i + rand(-0.16, 0.16)) / (tiers - 1))
    const span = radius * (0.14 + 0.86 * Math.pow(1 - t, 0.81)) * rand(0.85, 1.1)
    const drop = span * rand(0.48, 0.72) + height * 0.018
    g.boughs(stem(t), span, drop, pick(firShade), pick(firLight))
  }
}

function snag(g: Shapes) {
  const h = rand(3.1, 5.6)
  const bark = pick([0x282123, 0x332a28, 0x231f21])
  const lean = rand(-.28, .28)
  g.shade(0, 0, 0, 1.95)
  trunk(g, h, .24, bark, lean)
  for (let i = 0; i < 8; i++) {
    const t = .32 + i * .089
    const u = t * lean
    const a = i * 2.4, r = rand(.22, .84)
    const end: Point = [u + r * Math.cos(a), h * t + rand(-.28, .21), -u + r * Math.sin(a)]
    g.beam([u, h * t, -u], end, .084, tint(bark))
    if (r > .58) g.beam(end, [end[0] + .21 * Math.cos(a), end[1] + .25, end[2] + .21 * Math.sin(a)], .05, bark)
  }
  for (const side of [-1, 1]) {
    g.beam([lean + side * .058, h, -lean], [lean + side * .076, h + rand(.09, .47), -lean], .071, 0x704332, .15)
  }
}

function aspen(g: Shapes) {
  const height = rand(3.86, 4.72)
  const palette = pick(broadleafPalettes)
  const { bark } = palette
  const lean = height * rand(0.03, 0.058)
  const stem = (t: number): Point => {
    const bend = Math.max(0, (t - 0.25) / 0.75) ** 2
    return [lean - height * 0.093 * bend, t * height, -lean + height * 0.128 * bend]
  }
  g.shade(0, 0, 0, height * 0.55)
  trunk(g, height / 4, height * 0.062, bark, lean)
  for (let i = 2; i < 8; i++) g.beam(stem(i / 8), stem((i + 1) / 8), height * (0.062 - i * 0.0076), bark)
  broadleafCrown(g, t => stem(0.27 + t * 0.73), height * 0.73, bark, (root, span) => {
    g.leaves(root, span, sprayColors(palette))
  })
  const leaves = pick(palette.body)
  for (let i = 0; i < 4; i++) {
    const angle = rand(0, TAU)
    const r = rand(0.25, 1.18)
    const x = Math.cos(angle) * r
    const z = Math.sin(angle) * r
    g.face([g.groundPoint(x - 0.06, 0.012, z), g.groundPoint(x, 0.027, z + 0.05), g.groundPoint(x + 0.08, 0.018, z - 0.03)],
      tint(leaves, 0.5))
  }
}

export function prop(g: Shapes, kind: Exclude<Kind, 'wall'>, x: number, z: number) {
  g.local(x, 0, z, 0, () => {
    if (kind === 'tree') return tree(g)
    if (kind === 'firetree') return g.local(0, 0, 0, Math.PI / 4, () => fireTree(g))
    if (kind === 'snag') return snag(g)
    if (kind === 'bush') return bush(g)
    if (kind === 'fir' || kind === 'spruce') return evergreen(g, kind === 'fir')
    if (kind === 'aspen') return aspen(g)
    if (kind === 'stump') {
      const angle = rand(0, TAU)
      const drop = g.footing(0, 0, 0.28)
      g.shade(0, 0, 0, 1.5)
      g.box(0, 0.22 - drop / 2, 0, 0.56, 0.46 + drop, 0.56, 0x624434, angle)
      g.box(0, 0.455, 0, 0.44, 0.02, 0.44, 0xb79261, angle)
      return
    }
    if (kind === 'boulder') {
      g.shade(0, 0, 0, 2.9)
      g.rock(0, 0.39, 0, 0.89, rand(0.76, 1.41), 0.81, tint(0x72787b, 0.22), rand(0, TAU))
      g.rock(0.45, 0.23, 0.37, 0.5, 0.57, 0.61, tint(0x8a8b86), rand(0, TAU))
      return
    }
    rock(g)
  })
}
