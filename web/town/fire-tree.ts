import type { boughs } from './boughs.ts'
import { pick, rand, resetSeed, TAU, tint, type Point, type Shapes } from './geometry.ts'

type Knot = [number, number, number, number]
const char = 0x241f20

function limb(g: Shapes, knots: Knot[], wound = 0) {
  const colors = [0x3c312c, 0x2b2726, 0x493831, char, 0x302823, 0x312a28]
  let previous: Point[] = []
  for (let k = 0; k < knots.length; k++) {
    const [x, y, z, r] = knots[k]
    const a = knots[Math.max(0, k - 1)], b = knots[Math.min(knots.length - 1, k + 1)]
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
    const ring = colors.map((_, i): Point => {
      const phase = TAU * i / colors.length + .08 * k
      const u = r * Math.cos(phase)
      return [x + u * Math.sin(angle), y - u * Math.cos(angle), z + r * Math.sin(phase)]
    })
    if (k > 0) {
      for (const [i, color] of colors.entries()) {
        const j = (i + 1) % colors.length
        const split = k <= 2 && (wound < 0 && i === 0 || wound > 0 && i === 2)
        g.face([previous[i], previous[j], ring[j], ring[i]], split ? 0x945834 : tint(color, .16))
      }
    }
    previous = ring
  }
  g.face(previous, 0x967251)
}

export function fireLeaves(leaves: ReturnType<typeof boughs>, u: number, base: number, v: number) {
  resetSeed(u, v, 184)
  const point = (x: number, y: number, z: number): Point =>
    [u + (x + z) * Math.SQRT1_2, base + y, v + (z - x) * Math.SQRT1_2]
  function spray(x: number, y: number, z: number, span: number, angle: number) {
    const start = point(x, y, z)
    for (let i = 0; i < 10; i++) {
      const a = angle + (i - 4.5) * .37
      const dx = Math.cos(a), dy = Math.sin(a)
      const size = span * rand(.82, 1.46)
      const depth = rand(-.33, .35)
      const leaf = (t: number, side: number, lift = 0) => point(
        x + size * (t * dx - side * dy),
        y + size * (t * dy * .66 + side * dx + lift),
        z + t * (depth - .34 * dy) - .48 * size * side * dx,
      )
      const end = leaf(1, 0)
      const ridge = leaf(.61, 0, .17)
      const color = pick([0x586e43, 0x80905b, 0x435943, 0x667e50, 0x465d43])
      for (const s of [-1, 1]) {
        const wing = leaf(.56, s * rand(.17, .245))
        leaves.face(start, [start, ridge, wing], tint(0x304a39, .2))
        leaves.face(start, [ridge, end, wing], tint(color, .26))
      }
    }
  }
  spray(-2.42, 3.4, .41, .72, 2.69)
  spray(-2.16, 3.53, .21, .55, 2.05)
  spray(-1.67, 3.09, .13, .51, 3.23)
  spray(-2.13, 4.13, -.18, .83, 1.85)
  spray(-1.6, 4.19, .28, .71, 1.63)
  spray(-1.68, 4.6, .24, .52, 1.31)
  spray(-.95, 3.8, -.33, .63, 1.41)
  spray(-1.08, 3.36, -.23, .48, 2.57)
}

export function fireTree(g: Shapes) {
  g.shade(0, 0, 0, 3.13, 2.2)
  for (let i = 0; i < 7; i++) {
    const a = TAU * i / 7
    const r = rand(.93, 1.49)
    const root = (t: number, h: number, w: number, bend = 0): Knot =>
      [...g.groundPoint(r * t * Math.cos(a + bend), h, r * t * Math.sin(a + bend)), w]
    limb(g, [root(.09, .52, .22), root(.37, .14, .17), root(.71, .054, .089, .21), root(1, -.022, .02)])
  }
  const base = -.1 - g.footing(0, 0, .42)
  limb(g, [[-.1, base, 0, .41], [-.17, .73, 0, .29], [-.38, 1.82, -.03, .232],
    [-.84, 2.52, -.04, .19], [-1.62, 3.02, .06, .14], [-2.06, 3.64, 0, .1], [-2.15, 4.19, -.2, .04]], -1)
  limb(g, [[.13, base, 0, .37], [.255, .78, .11, .26], [.39, 1.61, .16, .214],
    [.62, 2.35, .06, .18], [1.25, 2.83, .16, .14], [1.68, 3.55, .12, .089], [1.72, 4.21, .07, .028]], 1)
  limb(g, [[.34, 1.54, .14, .14], [.31, 2.58, -.07, .098], [.54, 3.25, -.16, .01]])
  limb(g, [[.33, 2.31, -.06, .071], [.14, 2.84, .03, .008]])
  limb(g, [[1.14, 2.74, .17, .109], [1.08, 3.36, .08, .06], [.83, 3.85, .12, .012]])
  limb(g, [[1.46, 3.18, .14, .076], [1.92, 3.48, .31, .045], [2.11, 3.96, .37, .009]])
  limb(g, [[1.87, 3.39, .27, .044], [2.13, 3.29, .47, .01]])
  limb(g, [[.6, 2.32, .06, .091], [1.07, 2.51, .54, .046], [1.37, 2.39, .7, .013]])
  limb(g, [[-.8, 2.41, -.04, .137], [-1, 3.26, -.24, .097], [-.89, 3.92, -.39, .038]])
  limb(g, [[-1.53, 2.98, .07, .106], [-2.24, 3.17, .4, .061], [-2.58, 3.54, .41, .019]])
  limb(g, [[-1.93, 3.46, 0, .096], [-1.55, 4.22, .27, .043], [-1.72, 4.65, .25, .017]])
}
