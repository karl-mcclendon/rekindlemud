import type { Group } from 'three/webgpu'
import { localTile, type MapObject, type WorldMap } from '../world.ts'
import { railOffset, type Pier } from './bridges.ts'
import { rand, resetSeed, Shapes, tint, type Point } from './geometry.ts'
import { ashlar, bronze, granite, iron, oak, tar } from './hall-craft.ts'
import type { riverField } from './river-field.ts'
import type { currents } from './river-flow.ts'

const noseLength = 2.61
const ruinsAngle = .29

function stairs(g: Shapes) {
  for (let i = 0; i < 8; i++) {
    const y = .119 - .201 * i
    const width = .876 - .024 * i
    const cut = i === 5 ? .413 : rand(.013, .107)
    const joint = rand(-.31, .23)
    const z = .702 + .337 * i
    for (const [left, right] of [[-width + cut, joint], [joint, width]]) {
      const sink = i > 2 && left < 0 ? rand(.046, .118) : 0
      ashlar(g, (left + right) / 2 - i * .072, -1.59, z, right - left - .016, y + 1.59 - sink,
        .356, i < 4 ? 0x827f75 : granite, rand(.041, .103))
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < (s > 0 ? 3 : 2); i++) {
      ashlar(g, s * .974 - .133 * i, -1.56, .89 + i * .629, .322, 1.86 - .485 * i, .638, 0x51555a, .092, .042)
    }
  }
}

function pile(g: Shapes, h: number) {
  const tall = h > 1
  const lean = tall ? .09 : -.2
  const width = tall ? .29 : .26
  const corner = (x: number, y: number, z: number): Point =>
    [x * width + lean * y, y, z * width - y * .071]
  const rim = [[-1, 1], [-.43, 1], [.47, 1], [1, 1], [1, -.3], [1, -1], [.14, -1], [-1, -1], [-1, .18]]
  const breaks = tall ? [-.136, .257, -.034, .08, -.2, .224, -.08, .039, -.112]
    : [.12, -.14, -.09, -.06, .05, -.06, .124, .33, -.12]
  const core = corner(.09, h - .125, .07)
  for (let i = 0; i < rim.length; i++) {
    const j = (i + 1) % rim.length
    const at = (n: number, y: number) => corner(rim[n][0], y, rim[n][1])
    const a = at(i, h + breaks[i]), b = at(j, h + breaks[j])
    const low = at(i, h - .24 - .32 * Math.abs(breaks[i]))
    const high = at(j, h - .24 - .32 * Math.abs(breaks[j]))
    g.face([at(i, -.47), at(j, -.47), high, low], tint(i % 3 === 2 ? 0x604939 : 0x493830, .24))
    g.face([low, high, b, a], tint(i % 3 ? 0x695141 : 0x856247, .29))
    g.face([a, b, core], tint(0xbb8957, .26))
  }
  const band = h * .57
  g.local(lean * band, band, -.071 * band, 0, () => {
    g.box(0, 0, 0, 2 * width + .054, .142, 2 * width + .053, iron, 0, -.071, -lean)
    g.box(0, 0, 0, .081, .081, 2 * width + .103, bronze, 0, 0, Math.PI / 4)
  })
  if (tall) {
    g.beam([.18, .13, .01], [.89, .74, -.07], .192, oak)
    g.beam([.74, .71, -.07], [1.021, .95, -.09], .067, 0x886241, .135)
    g.box(.116, 1.13, .206, .152, .146, .061, 0x231e1c)
  }
}

function cutwater(g: Shapes) {
  const nose: Point = [0, -1.062, noseLength]
  const foot: Point = [0, -1.66, noseLength]
  const ridge: Point = [0, .148, 0]
  for (const s of [-1, 1]) {
    const edge: Point = [s * .482, -.381, 0]
    g.face([edge, nose, foot, [edge[0], -1.66, 0]], tar)
    g.face([edge, ridge, nose], 0x76543c)
    g.beam(edge, nose, .094, iron)
    g.beam([s * .379, -.521, .53], [s * .086, -.942, 2.12], .056, 0x86674a)
  }
  g.beam(ridge, nose, .165, 0x575558)
  g.beam(foot, nose, .16, iron)
  g.beam([-.394, -.47, .481], [.394, -.47, .481], .112, iron)
  g.beam([-.26, -.69, 1.26], [.26, -.69, 1.26], .097, iron)
}

export function crossings(
  group: Group, map: WorldMap, spans: ReadonlySet<number>, piers: Pier[],
  field: ReturnType<typeof riverField>, current: ReturnType<typeof currents>, level: (x: number, z: number) => number
) {
  const width = map.terrain[0].length
  const clear = new Set<number>()
  const g = new Shapes('water')
  function water(x: number, z: number) {
    return map.terrain[z]?.[x] === 'w' && !spans.has(z * width + x)
  }
  function reserve(x: number, z: number, radius: number) {
    for (let v = Math.ceil(z - radius); v <= z + radius; v++) {
      for (let u = Math.ceil(x - radius); u <= x + radius; u++) {
        if (water(u, v)) clear.add(v * width + u)
      }
    }
  }
  function wake(site: Pick<MapObject, 'x' | 'z' | 'facing'>, outline: Point[], r: number) {
    const { x, z } = site
    const surface = level(Math.round(x), Math.round(z))
    const points = outline.map(([u, y, v]): Point => {
      const p = localTile(site, u, v)
      return [p.x, surface + y, p.z]
    })
    field.silhouette(points, surface)
    field.obstacle(x, z, r, current(x, z))
  }

  const landings: MapObject[] = []
  for (const site of map.objects) {
    if (site.kind !== 'oldcrossing') continue
    const angle = (site.facing ?? 0) * Math.PI / 2
    const wet = (u: number, v: number) => {
      const { x, z } = localTile(site, u, v)
      return water(x, z)
    }
    if (![1, 2, 3].every(v => [-1, 0, 1].every(u => wet(u, v)))) continue
    landings.push(site)
    resetSeed(site.x, site.z, 461)
    g.local(site.x, 0, site.z, angle, () => stairs(g))
    const foot = { ...site, ...localTile(site, -.42, 2.61) }
    const bank = localTile(site, 0, 1.61)
    reserve(bank.x, bank.z, 1.55)
    wake(foot, [[-.67, 0, .17], [.69, 0, .17], [1.32, .97, -2.1], [-.53, .97, -2.1]], .62)
    for (const [d, h] of [[4.74, 1.54], [7.14, .93]]) {
      const across = -d * Math.tan(ruinsAngle)
      if (![Math.floor(d), Math.ceil(d)].every(v => wet(Math.floor(across), v) && wet(Math.ceil(across), v))) break
      const { x, z } = localTile(site, across, d)
      const y = level(Math.round(x), Math.round(z))
      g.local(x, y, z, angle - Math.PI / 2 - ruinsAngle, () => pile(g, h))
      reserve(x, z, 2.1)
      wake({ ...site, x, z }, [[-.29, 0, -.29], [.29, 0, -.29], [.29, h, .29], [-.29, h, .29]], .49)
    }
  }

  for (const pier of piers) {
    if (!landings.some(r => Math.hypot(r.x - pier.x, r.z - pier.z) < 11)) continue
    const flow = current(pier.x, pier.z)[pier.vertical ? 0 : 1]
    if (Math.abs(flow) < .5) continue
    const facing = (pier.vertical ? 1 : 0) + (flow > 0 ? 2 : 0)
    const site = { ...pier, facing }
    const base = localTile(site, 0, railOffset)
    const tip = localTile(site, 0, railOffset + noseLength)
    if (![2, 3, 4].every(d => {
      const p = localTile(site, 0, d)
      return water(Math.round(p.x), Math.round(p.z))
    })) continue
    g.local(base.x, 0, base.z, facing * Math.PI / 2, () => cutwater(g))
    reserve(tip.x, tip.z, 1.68)
    const bow = localTile(site, 0, railOffset + noseLength - .43)
    wake({ ...bow, facing }, [[-.48, .87, -2.18], [.48, .87, -2.18], [0, .19, .43]], .445)
  }
  g.finish(group)
  return clear
}
