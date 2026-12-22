import type { Joint, Point } from './rig.ts'

export function axe(joint: Joint, x = 0, y = 0, z = 0) {
  function band(color: number, lo: number, hi: number, radius: number) {
    joint.loft(color, x, [
      [y + lo, radius, radius * 1.18, z],
      [y + hi, radius, radius * 1.18, z],
    ])
  }
  const copper = 0xae6444
  joint.loft(0x88603f, x, [
    [y - 0.23, 0.036, 0.045, z + 0.022],
    [y - 0.14, 0.028, 0.034, z],
    [y + 0.12, 0.026, 0.034, z],
    [y + 0.41, 0.031, 0.04, z - 0.022],
    [y + 0.612, 0.036, 0.038, z],
  ])
  band(0x4e3629, -0.174, 0.106, 0.031)
  for (const h of [-0.184, 0.092, 0.418]) band(copper, h, h + 0.021, 0.036)
  joint.box(0x6a4132, x, y + 0.52, z - 0.034, 0.106, 0.153, 0.177)
  joint.box(copper, x, y + 0.52, z - 0.126, 0.11, 0.14, 0.022)
  for (const side of [-1, 1]) {
    joint.gem(copper, x + side * 0.052, y + 0.52, z, 0.019, 0.023, 0.024)
    const line = (width: number, ...profile: [number, number][]): Point[] =>
      profile.map(([u, v]) => [x + side * width, y + v, z + u])
    const neck = line(0.053, [0.054, 0.595], [0.054, 0.527], [0.054, 0.445])
    const bevel = line(0.021, [0.185, 0.614], [0.216, 0.497], [0.171, 0.357])
    const edge = line(0, [0.232, 0.639], [0.265, 0.482], [0.214, 0.291])
    joint.strip(copper, neck, bevel, false)
    joint.strip(0xe2b182, bevel, edge, false)
    for (const i of [0, 2]) {
      const center = (p: Point): Point => [x, p[1], p[2]]
      joint.polygon(i ? 0x624033 : 0xcc8e65, [
        neck[i], bevel[i], edge[i], center(bevel[i]), center(neck[i]),
      ])
    }
  }
}
