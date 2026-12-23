import { pick, rand, TAU, tint, type Point, type Shapes } from './geometry.ts'

const profile = [
  [-1.45, .54, .62, .59],
  [-1.07, .89, .82, .86],
  [-.59, 1.04, .85, .98],
  [-.23, 1.12, .89, 1.06],
  [.06, 1.11, .73, 1.13],
  [.28, 1.13, .99, 1.19],
  [.68, 1.15, .96, 1.21],
  [.74, 1.21, 1.04, 1.25],
  [.97, 1.2, 1.02, 1.24],
  [1.04, 1.13, .93, 1.19],
  [1.39, .88, .73, .94],
  [1.59, .56, .42, .61],
]

function effigy(g: Shapes) {
  const height = rand(.27, 1.48)
  const slope = rand(-1, 1)
  const fallen = Math.abs(slope) > .58
  const tilt = fallen ? 1.12 : .56 + .29 * slope
  const lean = fallen ? slope * 1.32 : rand(-.41, .41)
  const width = rand(.92, 1.08)
  const stone = pick([0x83827b, 0x8f8878, 0x747879])
  const recessed = 0x504f4b
  const p = (x: number, y: number, z: number): Point => {
    if (fallen) y *= .875
    const across = x * width * Math.cos(lean) - y * Math.sin(lean)
    const up = y * Math.cos(lean) + x * width * Math.sin(lean)
    return [across, height + up * Math.cos(tilt) + z * Math.sin(tilt), z * Math.cos(tilt) - up * Math.sin(tilt)]
  }
  const rings = profile.map(([y, w, front, back]) => {
    const half = (s: number) => [
      p(s * .61 * w, y, front * .93), p(s * .88 * w, y, front * .61),
      p(s * w, y, .025), p(s * w * .86, y, -.68 * back), p(s * w * .48, y, -.94 * back),
    ]
    return [p(0, y, front), ...half(1), p(0, y, -back), ...half(-1).reverse()]
  })
  g.face(rings.at(-1)!, tint(stone))
  g.face(rings[0], stone)
  for (let row = 1; row < rings.length; row++) {
    const a = rings[row - 1], b = rings[row]
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length
      const undercut = row === 5 && (i < 2 || j > 10 || j === 0)
      g.face([a[i], a[j], b[j], b[i]], tint(undercut ? recessed : stone, .14))
    }
  }

  const nose = fallen ? 1.125 : rand(1.23, 1.44)
  for (const side of [-1, 1]) {
    const q = (x: number, y: number, z: number) => p(x * side, y, z)
    const plane = (points: Point[], color = stone) => g.face(points, tint(color, .11))
    const brow = q(.21, .21, 1.112)
    const bridge = q(.107, .252, 1.08)
    const tip = q(.129, -.431, nose)
    const ala = q(.305, -.475, 1.01)
    const cheek = q(.711, -.246, .86)
    plane([p(0, .37, .98), q(.57, .39, .929), q(.929, .288, .66), brow])
    plane([brow, q(.929, .288, .66), q(.636, .095, .77), q(.14, .058, .749)], recessed)
    plane([brow, bridge, q(.144, .02, .739)])
    plane([p(0, .37, .98), brow, bridge, p(0, .267, 1.102)])
    plane([p(0, .267, 1.102), bridge, tip, p(0, -.434, nose)])
    plane([bridge, q(.144, .02, .739), ala, tip])
    plane([tip, ala, q(.188, -.556, .879), p(0, -.539, .933), p(0, -.434, nose)], recessed)
    plane([q(.144, .02, .739), cheek, ala])
    plane([cheek, q(.996, -.252, .503), q(.48, -.821, .799), ala])
    const inner = q(.19, -.042, .878)
    const outer = q(.76, .038, .734)
    const lid = q(.44, -.074, .94)
    plane([inner, q(.47, .088, .889), outer, lid])
    plane([inner, lid, outer, q(.43, -.134, .882)], 0x393b3c)
    plane([q(.43, -.134, .882), outer, cheek, q(.24, -.267, .879)])
    const lip = q(.423, -.816, .838)
    plane([p(0, -.637, .841), q(.121, -.682, .944), lip, p(0, -.768, .993)])
    plane([p(0, -.768, .993), lip, p(0, -.842, .944)], recessed)
    plane([p(0, -.842, .944), lip, q(.193, -.923, .912), p(0, -.938, .921)])
    if (width > 1 && !fallen) {
      for (let i = 0; i < 4; i++) {
        const x = .52 + i * .129
        const y = -.51 - (3 - i) * .092
        const z = .824 - i * .067
        const ridge = q(x - .019, y - .177, z + .105)
        const end = q(x * .58, -1.614 + .114 * i, .874 - i * .042)
        plane([ridge, q(x, y, z), q(x - .11, y - .091, z + .074), end])
        plane([ridge, q(x, y, z), q(x + .088, y, z - .082), end], 0x67665d)
      }
    }
    plane([q(1.011, -.469, .108), q(1.252, -.096, .175), q(1.222, .17, .132), q(1.079, .164, -.214)])
    plane([q(1.011, -.469, .108), q(1.033, -.364, -.248), q(1.079, .164, -.214)], recessed)
    plane([p(0, .556, 1.001), q(.281, .79, 1.04), p(0, .865, 1.136)])
    plane([p(0, 1.136, .934), q(.281, .79, 1.04), p(0, .865, 1.136)], 0xa3937b)
    if (!fallen || side > 0) {
      for (let i = 0; i < 3; i++) {
        const x = .223 + .175 * i
        const z = 1.04 - x * .101
        plane([q(x, .77, z + .031), q(x + .072, .968, z + .002),
          q(x + .212, 1.018, z - .043), q(x + .141, .824, z + .046)], 0x948979)
      }
    }
  }

  const side = pick([-1, 1])
  const moss = pick([0x56643b, 0x667449, 0x4f5f37])
  const start = pick([4, 5, 7, 9])
  for (let row = 11; row >= start; row--) {
    const edge = rings[row]
    const span = row === 11 ? 6 : row > 8 ? 4 : 2
    for (let i = 0; i < span; i++) {
      const [x, y, z] = edge[(edge.length + side * (i + 1)) % edge.length]
      const r = rand(.101, .226)
      for (let j = 0; j < 3; j++) {
        const a = j * TAU / 3
        g.rock(x + r * .54 * Math.cos(a), y + rand(-.049, .026), z + r * .54 * Math.sin(a),
          r * .73, r * .365, r, tint(moss, .42), a)
      }
    }
  }
}

export function stoneHead(g: Shapes) {
  g.shade(0, 0, 0, 4.9)
  g.local(0, 0, 0, rand(0, .85), () => effigy(g))
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4
    const x = 1.09 * Math.cos(a), z = 1.09 * Math.sin(a)
    const y = g.groundPoint(x, 0, z)[1]
    const r = rand(.16, .457)
    g.rock(x, y, z, r, r * .83, r * .84, tint(0x717364, .23), a)
    g.rock(x, y + r * .569, z, r * .915, r * .39, r * .765, tint(0x556438, .28), a)
  }
}
