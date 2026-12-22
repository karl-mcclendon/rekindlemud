import type { Color } from 'three/webgpu'
import { heightAt } from '../elevation.ts'
import { isSite, type MapObject, type SiteKind, type WorldMap } from '../world.ts'
import { fireplaces, type Station } from '../stations.ts'
import { cedar, iron, timber } from './furnishings.ts'
import { rand, tint, TAU, type Point, type Shapes } from './geometry.ts'
import type { Projection } from './projection.ts'
import type { RegisterResource } from './resources.ts'

const sides = [-1, 1]
const oak = 0x78583f
const steel = 0x686f77
const edge = 0xa8a69a
const cord = 0x998057
const linen = 0xab9d82

function drum(g: Shapes, y: number, h: number, bottom: number, top: number, color: number | Color) {
  const ring = (r: number, level: number): Point[] => Array.from({ length: 10 }, (_, i) =>
    [Math.sin(i * TAU / 10) * r, level, Math.cos(i * TAU / 10) * r])
  const base = ring(bottom, y)
  const lid = ring(top, y + h)
  for (let i = 0; i < 10; i++) {
    const j = (i + 1) % 10
    g.face([base[i], base[j], lid[j], lid[i]], tint(color, .19))
  }
  g.face(lid, color)
}

function trestle(g: Shapes, height: number) {
  for (const side of sides) {
    const x = .39 * side
    for (const s of sides) {
      g.beam([x, 0, s * .34], [x, height, s * .21], .126, cedar)
      g.box(x, .06, s * .33, .148, .095, .149, iron)
      g.beam([x, height * .51, s * .264], [x * .27, height, s * .208], .083, timber)
    }
    g.box(x, .23, 0, .123, .11, .709, timber)
    g.box(x, height - .058, 0, .139, .115, .768, timber)
  }
  g.box(0, .222, 0, 1.054, .12, .091, cedar)
  for (let i = -1; i <= 1; i++) g.box(0, height + .05, .26 * i, 1.204, .112, .252, tint(oak, .23))
  for (const x of sides) g.box(x * .461, height + .048, 0, .074, .127, .804, iron)
}

function sawbench(g: Shapes) {
  trestle(g, .72)
  for (let i = 0; i < 3; i++) {
    g.box(.027 * i, .336 + .067 * i, .01, 1.191 - i * .071, .064, .258, tint(oak), .033 * i)
  }
  g.box(-.042, .909, .036, 1.242, .174, .212, 0x986943)
  g.box(.579, .905, .036, .008, .163, .206, 0xc39a67)
  for (const s of sides) {
    g.box(s * .472, 1.225, .115, .085, .68, .09, 0x542b20, 0, 0, -s * .102)
    g.box(s * .449, 1.023, .115, .104, .12, .107, iron)
    g.box(s * .449, 1.029, .178, .052, .052, .031, steel)
    g.beam([s * .508, 1.511, .115], [0, 1.448, .115], .022, cord)
  }
  g.box(0, 1.236, .115, .97, .079, .09, cedar)
  g.box(0, 1.039, .115, .899, .085, .031, steel)
  g.box(0, 1.008, .136, .82, .023, .02, edge)
  g.box(0, 1.392, .115, .052, .298, .046, timber, 0, 0, -.168)
  g.box(.269, .876, .303, .304, .1, .106, iron)
  g.box(.304, .939, .303, .082, .126, .103, steel, 0, 0, .398)
  for (let i = 0; i < 6; i++) g.box(rand(-.48, .03), .835, rand(.22, .35), .098, .019, .035, cord, rand(0, 3))
}

function frame(g: Shapes) {
  for (const s of sides) {
    g.box(s * .521, .076, 0, .141, .155, .896, timber)
    g.box(s * .521, 1.025, -.032, .131, 2.063, .136, 0x5e4636, 0, -.105)
    for (const d of sides) g.beam([s * .521, .1, d * .391], [s * .521, .586, .01], .096, cedar)
    for (const h of [.346, 1.863]) {
      const z = .077 - h * .106
      g.box(s * .521, h, z, .136, .189, .154, iron)
      g.box(s * .521, h, z + .09, .058, .058, .051, steel)
    }
  }
  for (const h of [.346, 1.863]) g.box(0, h, .077 - h * .106, 1.228, .119, .136, oak)
}

function tannery(g: Shapes) {
  frame(g)
  const outline = [[.129, 1.731], [.147, 1.617], [.38, 1.724], [.415, 1.607], [.295, 1.439],
    [.35, 1.184], [.302, .932], [.279, .804], [.415, .51], [.332, .474], [.116, .648], [0, .602]]
  const center: Point = [0, 1.117, .016]
  for (const s of sides) {
    const skin = outline.map(([x, y]): Point => [x * s, y, .109 - y * .104])
    for (let i = 1; i < skin.length; i++) {
      g.face([skin[i - 1], skin[i], center], tint(0x946242, .22))
    }
    g.face([skin[0], [0, 1.73, -.071], center], 0x80472e)
    for (const i of [0, 2, 3, 5, 7, 8, 9]) {
      const [x, y] = skin[i]
      const end = i < 3 ? 1.858 : i > 7 ? .346 : y
      g.beam(skin[i], [i < 3 || i > 7 ? x : .526 * s, end, .155 - end * .106], .023, cord)
    }
  }
  g.local(-.358, 0, .274, 0, () => {
    drum(g, 0, .382, .183, .234, cedar)
    for (const h of [.083, .342]) drum(g, h, .031, .201 + h * .118, .207 + h * .118, iron)
    drum(g, .384, .01, .205, .205, 0x4e2719)
    g.beam([0, .397, 0], [.234, .717, .081], .053, oak)
  })
}

function loom(g: Shapes) {
  frame(g)
  for (let i = -6; i <= 6; i++) g.beam([.065 * i, .496, .215], [.065 * i, 1.878, -.045], .018, linen)
  for (const y of [.583, 1.314]) g.box(0, y, .394 - .24 * y, 1.034, .074, .112, oak)
  g.box(0, .856, .219, .846, .851, .054, 0x414e53, 0, -.23)
  for (const y of [.58, .665]) g.box(0, y, .454 - y * .23, .846, .033, .018, 0x867d6b, 0, -.23)
  for (const s of sides) g.box(s * .45, .445, .276, .087, .143, .158, iron)
  g.box(0, .453, .327, 1.069, .107, .114, 0x754432)
  for (let i = -5; i <= 5; i++) {
    const length = rand(.113, .19)
    g.box(i * .068, .4 - length / 2, .339, .034, length, .032, tint(linen, .29))
  }
}

function firebed(g: Shapes, kind: 'hearth' | 'oven', y: number) {
  const spread = kind === 'hearth' ? .273 : .132
  for (let i = 0; i < 9; i++) {
    const a = i * TAU / 9
    const r = spread * rand(.42, .87)
    const x = Math.sin(a) * r, z = Math.cos(a) * r
    g.rock(x, y, z, .121, .065, .116, tint(0xd34113))
  }
  g.flame(kind, 0, y, 0)
}

function hearth(g: Shapes) {
  for (let i = 0; i < 10; i++) {
    const a = i * TAU / 10
    g.rock(Math.sin(a) * .464, .119, Math.cos(a) * .464, .211, rand(.148, .213), .166, tint(0x685958, .39), a)
  }
  drum(g, .041, .072, .436, .411, 0x3a2621)
  for (const s of sides) {
    g.box(0, .156, s * .138, .693, .116, .126, 0x632d1b, s * .36)
    g.beam([s * .549, .04, .283], [-s * .069, 1.628, -.046], .071, timber)
  }
  g.beam([.007, 0, -.566], [.007, 1.649, .035], .073, cedar)
  g.box(0, 1.51, -.012, .199, .134, .196, cord)
  firebed(g, 'hearth', .219)
  g.box(0, 1.18, 0, .042, .594, .042, iron)
  for (const s of sides) g.beam([s * .267, .772, 0], [0, .998, 0], .027, steel)
  drum(g, .474, .12, .177, .289, iron)
  drum(g, .594, .163, .289, .235, 0x383a40)
  drum(g, .757, .054, .253, .265, steel)
  drum(g, .812, .009, .223, .222, 0x813a1e)
}

function anvil(g: Shapes) {
  drum(g, 0, .529, .425, .352, cedar)
  for (const h of [.095, .412]) drum(g, h, .069, .43 - h * .13, .429 - h * .13, iron)
  g.box(0, .577, 0, .634, .12, .553, iron)
  g.box(0, .731, 0, .319, .225, .31, 0x393a3e)
  g.box(-.041, .892, 0, .841, .176, .388, 0x4c5058)
  g.box(-.041, .988, 0, .841, .039, .394, steel)
  for (const s of sides) {
    g.box(s * .192, .713, 0, .093, .282, .329, iron, 0, 0, s * .511)
    g.face([[.378, .841, .161 * s], [.378, 1.009, .158 * s], [.653, .987, 0]], steel)
  }
  g.face([[.379, 1.009, .158], [.379, 1.009, -.158], [.653, .987, 0]], edge)
  g.box(.155, 1.046, .018, .107, .064, .552, 0x7c3927, .326)
  g.box(.221, 1.046, .212, .105, .063, .157, 0xbf5023, .326)
  g.box(-.179, 1.074, .154, .074, .078, .609, oak, -.373)
  g.box(-.091, 1.102, -.076, .353, .201, .145, 0x35393d, -.373)
  g.box(.052, 1.106, -.013, .059, .205, .149, edge, -.373)
}

function oven(g: Shapes) {
  g.block(0, .319, 0, 1.109, .64, .923, 0x625857)
  g.box(0, .687, .062, 1.198, .106, 1.011, 0x98806c)
  g.box(0, 1.089, -.095, .998, .704, .682, 0x342527)
  g.block(0, 1.556, -.049, .909, .213, .814, 0x8a604e)
  g.block(-.13, 1.826, -.192, .436, .368, .445, 0x665454)
  g.box(-.13, 2.037, -.192, .518, .098, .526, 0x343137)
  g.box(-.13, 2.093, -.192, .31, .032, .316, 0x161419)
  for (const s of sides) g.block(.474 * s, .956, .019, .194, .437, .793, 0x825a46)
  for (let i = -3; i <= 3; i++) {
    const a = i * .419
    g.box(.46 * Math.sin(a), 1.094 + .46 * Math.cos(a), .02, .179, .244, .84, tint(0x996546, .21), 0, 0, -a)
  }
  g.box(0, 1.038, .265, .736, .574, .026, 0x5c1e15)
  g.local(0, .76, .367, 0, () => firebed(g, 'oven', 0))
  g.box(.266, .758, .441, .381, .04, .246, oak, -.074)
  g.rock(.265, .833, .444, .169, .085, .111, 0xa56938)
}

function mill(g: Shapes) {
  trestle(g, .506)
  drum(g, .616, .148, .456, .453, 0x625850)
  drum(g, .771, .106, .423, .406, 0x989084)
  drum(g, .877, .044, .235, .235, iron)
  g.box(0, 1.147, 0, .197, .51, .197, cedar)
  for (const s of sides) {
    g.box(.423 * s, 1.071, -.21, .087, .936, .091, timber)
    g.beam([.431 * s, 1.127, -.204], [.258 * s, 1.366, .023], .09, cedar)
    g.box(.42 * s, 1.465, -.208, .115, .1, .106, iron)
  }
  drum(g, 1.095, .403, .138, .446, oak)
  drum(g, 1.498, .074, .451, .457, timber)
  drum(g, 1.572, .018, .392, .377, 0x86633b)
  for (let i = 0; i < 18; i++)
    g.rock(rand(-.23, .23), 1.591, rand(-.21, .21), .051, .023, .046, tint(0xb9975c))
  g.box(.235, .955, .161, .625, .076, .081, iron, -.59)
  g.box(.499, 1.082, .34, .082, .252, .083, oak)
  g.box(0, .627, .411, .242, .049, .336, oak, 0, .358)
  g.local(.262, 0, .341, .38, () => {
    drum(g, 0, .308, .154, .171, linen)
    drum(g, .308, .108, .172, .075, 0xb19a78)
    drum(g, .416, .073, .075, .113, linen)
  })
}

function wheat(g: Shapes) {
  for (let row = -1; row <= 1; row++) {
    g.fixed(() => g.rock(row * .293, -.036, 0, .261, .121, .531, tint(0x604329, .45)))
    for (let i = -2; i <= 2; i++) {
      const x = row * .295 + rand(-.068, .068)
      const z = i * .198 + rand(-.042, .042)
      const h = rand(.53, .854)
      const a = rand(-.136, .097)
      const color = tint(0x9c783b, .43)
      g.fixed(() => g.box(x, .089, z, .039, .173, .039, color))
      g.beam([x, .172, z], [x + a, h, z], .026, color)
      g.face([[x - .042, .028, z - .049], [x + .08, .092, z + .063], [x - a * 1.56, h * .861, z - .157]], tint(0x927538))
      g.face([[x, .028, z + .049], [x + a, h * .535, z], [x + a + .17, h * .893, z + .089]], tint(0xb98734))
      const husk = tint(0xca9e55, .35)
      g.beam([x + a, h, z], [x + a * 1.48, h + .164, z + .057], .065, husk, .051)
      for (const s of sides) g.face([[x + a, h - .052, z], [x + a + s * .058, h + .078, z + .016],
        [x + a * 1.644 + s * .059, h + .271, z + .071]], husk)
    }
  }
}

function sheep(g: Shapes) {
  const fleece = [
    [-.493, .628, .163, .149], [-.352, .659, .296, .297],
    [.034, .63, .305, .317], [.264, .658, .284, .3], [.419, .683, .191, .21],
  ].map(([x, y, width, height]) => Array.from({ length: 8 }, (_, i): Point => {
    const a = (i + .5) * TAU / 8
    return [x + rand(-.022, .022), y + Math.cos(a) * height + rand(-.021, .021), Math.sin(a) * width]
  }))
  g.face(fleece[0], 0x887e6a)
  g.face(fleece[4], 0x938b7a)
  for (let i = 1; i < fleece.length; i++) {
    const a = fleece[i - 1], b = fleece[i]
    for (let j = 0; j < a.length; j++) {
      const k = (j + 1) % a.length
      const wool = j < 2 || j > 5 ? 0xb8af99 : 0x8a806c
      g.face([a[j], a[k], b[k], b[j]], tint(wool, .184))
    }
  }
  g.rock(-.465, .524, 0, .089, .164, .079, 0x877966)
  g.fixed(() => shornSheep(g))
}

function shornSheep(g: Shapes) {
  for (const s of sides) for (const d of sides) {
    const hoof = g.groundPoint(d * .283 + s * .042, .037, s * .153)
    const hock: Point = [d * .316, .217 + .5 * (hoof[1] - .037), .14 * s]
    g.rock(.286 * d, .483, .119 * s, .125, .215, .098, 0x8e7a60)
    g.beam([d * .263, .474, .126 * s], hock, .093, 0x463c34)
    g.beam(hock, hoof, .064, 0x302923)
    g.box(hoof[0] + .015, hoof[1], hoof[2], .109, .073, .076, iron)
  }
  g.rock(0, .603, 0, .486, .244, .239, 0x9c876e)
  g.rock(.246, .627, 0, .23, .219, .224, 0x86755e)
  g.rock(-.234, .601, 0, .19, .204, .212, 0x87745c)
  g.rock(.391, .709, .029, .175, .197, .179, 0x756755)
  g.local(.492, .728, .061, -.26, () => {
    g.rock(.037, .017, 0, .155, .19, .142, 0x382e29)
    g.beam([.067, .012, 0], [.219, -.202, 0], .132, 0x2b2625, .137)
    for (const s of sides) {
      g.beam([0, .101, s * .086], [-.063, .038, s * .241], .054, 0x503e35, .089)
      g.rock(.114, .026, s * .098, .021, .014, .018, 0x171312)
    }
  })
}

const sites = {
  sawbench: [sawbench, .61, .41, 1.54],
  tannery: [tannery, .589, .31, 2.01],
  loom: [loom, .57, .36, 2.012],
  anvil: [anvil, .56, .38, 1.12],
  hearth: [hearth, .469, .462, 1.37],
  mill: [mill, .57, .411, 1.541],
  oven: [oven, .564, .493, 2.03],
  wheat: [wheat, .45, .45, 1.029],
  sheep: [sheep, .624, .347, .97],
} as const

export function workshop(g: Shapes, kind: SiteKind, x: number, z: number, facing = 0, register?: RegisterResource) {
  g.local(x, 0, z, facing * Math.PI / 2, () => {
    g.shade(0, 0, 0, 2.175, 1.811)
    const resource = kind === 'wheat' || kind === 'sheep'
    if (!resource) g.foundation(0, 0)
    const draw = () => sites[kind][0](g)
    if (register && resource) register({ x, z }, g.section(draw))
    else draw()
  })
}

export function sitePicker(map: WorldMap, view: Projection) {
  const targets = map.objects.flatMap(site => {
    if (!isSite(site.kind)) return []
    const [, w, d, h] = sites[site.kind]
    const turned = (site.facing ?? 0) % 2
    const y = heightAt(map, site.x, site.z)
    return [{ site, rx: turned ? d : w, rz: turned ? w : d, y, rise: h * Math.SQRT1_2 }]
  })
  const fires = fireplaces(map)
  return (point: { x: number; y: number }, room?: MapObject): Station | undefined => {
    const floor = view.groundAt(point.x, point.y)
    for (const fire of fires) {
      if (fire.room !== room) continue
      const x = room ? fire.x + Math.sign(fire.x - room.x) * .6 : fire.x
      const z = room ? fire.z + Math.sign(fire.z - room.z) * .6 : fire.z
      const y = heightAt(map, fire.x, fire.z) + (room ? .97 : 1.15)
      const center = view.project(x, y, z)
      if (Math.hypot(point.x - center.x, point.y - center.y) < 21 * view.camera.zoom &&
          !view.occluded(point.x, point.y, y)) return fire
    }
    if (room) return
    let nearest: MapObject | undefined
    let depth = -Infinity
    for (const { site, rx, rz, y, rise } of targets) {
      const x = site.x - floor.x
      const z = site.z - floor.z
      const base = (y - floor.y) * Math.SQRT1_2
      const near = Math.max(0, base, x - rx, z - rz)
      const far = Math.min(base + rise, x + rx, z + rz)
      if (near <= far && far > depth) {
        nearest = site
        depth = far
      }
    }
    return nearest
  }
}
