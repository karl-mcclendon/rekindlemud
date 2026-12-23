import { pick, rand, TAU, tint, type Point, type Shapes } from './geometry.ts'

function ridge(g: Shapes, x: number, width: number) {
  g.fixed(() => g.rock(x, -.04, 0, width, .13, .57, tint(0x604329, .29)))
}

export function wheat(g: Shapes) {
  const grain = pick([0xbba261, 0xc5a357, 0xb4a35e])
  for (const row of [-.375, -.125, .125, .375]) {
    ridge(g, row, .232)
    for (let i = 0; i < 6; i++) {
      const x = row + rand(-.077, .077)
      const z = (i - 2.5) / 6 + rand(-.058, .058)
      const h = rand(.66, .805)
      const lean = rand(-.129, .095)
      const straw = tint(0x938443, .29)
      g.fixed(() => g.box(x, .089, z, .039, .173, .039, straw))
      g.beam([x, .172, z], [x + lean, h, z], .024, straw)
      const husk = tint(grain, .23)
      const tip: Point = [x + lean * 1.47, h + .177, z + .062]
      g.beam([x + lean, h, z], tip, .071, husk, .059)
      for (const s of [-1, 1]) {
        const leaf = tint(pick([0x878545, 0xa59857, 0xba9a55]))
        g.face([[x, .055, z], [x + lean * .65 + s * .046, h * .59, z + s * .05],
          [x + s * .198, h * rand(.86, 1.08), z + s * .12], [x + s * .041, .141, z - .034]], leaf)
        g.face([[x + lean, h - .036, z], [x + lean + s * .049, h + .073, z + .017],
          [tip[0] + s * .057, h + .254, z + .071]], husk)
      }
    }
  }
}

export function corn(g: Shapes) {
  g.shade(0, 0, 0, 2, 1.9)
  for (const row of [-.24, .24]) {
    ridge(g, row, .315)
    for (let i = -1; i <= 1; i++) {
      const x = row + rand(-.041, .041)
      const z = i * .31 + rand(-.038, .038)
      const h = rand(.82, .975)
      const turn = rand(0, TAU)
      g.beam([x, .018, z], [x, h, z], .046, 0x68733a)
      for (let j = 0; j < 7; j++) {
        const a = turn + j * 2.876
        const dx = Math.cos(a), dz = Math.sin(a)
        const y = h * (.18 + j * .108)
        const reach = rand(.384, .461) - j * .025
        const p = (r: number, w: number, rise: number): Point => [
          x + dx * reach * r - w * dz, y + rise, z + dz * reach * r + w * dx,
        ]
        const base = p(0, 0, 0)
        const rib = p(.49, 0, .252)
        const tip = p(1, 0, .026 + .038 * j)
        const green = pick(j < 3 ? [0x475f32, 0x536b37] : [0x738b47, 0x85994a, 0x688438])
        for (const side of [-1, 1]) {
          const edge = p(.48, side * .097, .214)
          g.face([rib, base, edge, tip], tint(green, .21))
        }
      }
      for (const side of [-1, 0, 1]) {
        g.face([[x, h - .081, z], [x + .022 + side * .032, h + .037, z],
          [x + side * .085, h + .15 - Math.abs(side) * .042, z + .031]], tint(0xb8a263))
      }
    }
  }
}
