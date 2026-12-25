import type { Arm, Leg } from './gear.ts'
import type { Joint, Point } from './rig.ts'

const finishes = {
  leather: { hide: 0x965939, edge: 0xb07a50, facing: 0x7e452e, hard: false },
  hardened: { hide: 0x573830, edge: 0x93603f, facing: 0x704535, hard: true },
}
type Leather = typeof finishes.leather
const binding = 0x3e2924
const brass = 0xb8925b

function helm(head: Joint, { hide, edge, facing, hard }: Leather) {
  head.loft(hide, 0, [
    [1.76, .216, .219, .036], [1.832, .211, .211, .034],
    [1.933, .139, .142, .031], [hard ? 1.999 : 1.967, .058, .06, .025],
  ], 10)
  head.loft(binding, 0, [[1.752, .229, .231, .033], [1.803, .222, .225, .032]], 10)
  head.loft(edge, 0, [[1.787, .227, .231, .034], [1.807, .224, .228, .034]], 10)
  head.loft(facing, 0, [[1.569, .173, .079, -.089], [1.776, .204, .114, -.075]])
  for (const side of [-1, 1]) {
    const x = .191 * side
    head.loft(facing, x, [
      [1.539, .027, .048, .061, -.046 * side], [1.622, .055, .106, .05, -.019 * side],
      [1.76, .045, .121, .034],
    ], 6)
    head.gem(brass, x, 1.701, .144, .014)
  }
  if (hard) {
    const seam = (x: number): Point[] => [
      [x, 1.757, .266], [x, 1.833, .248], [x, 1.946, .18], [x, 2.012, .08],
      [x, 2.012, -.038], [x, 1.947, -.12], [x, 1.82, -.183],
    ]
    head.strip(edge, seam(-.022), seam(.022), false)
    head.box(facing, 0, 1.755, .261, .05, .08, .019)
  }
}

function gorget(chest: Joint, { hide, edge, facing, hard }: Leather) {
  chest.loft(hide, 0, [
    [1.392, .237, .221, .011], [1.467, .205, .193, .019],
    [1.524, .156, .159, .021], [1.556, .141, .131, .023],
  ], 10)
  chest.loft(edge, 0, [[1.539, .156, .148, .024], [1.561, .147, .138, .024]], 10)
  const tip: Point = [0, hard ? 1.333 : 1.35, .248]
  for (const s of [-1, 1]) {
    chest.polygon(s < 0 ? hide : facing, [[0, 1.441, .223], [.108 * s, 1.423, .186], [.122 * s, 1.389, .196], tip])
  }
  chest.gem(brass, 0, 1.394, .237, .016)
}

function spaulder({ arm, side }: Arm, { hide, edge, facing, hard }: Leather, tapered: boolean) {
  const x = .3 * side
  const width = tapered ? .119 : .143
  arm.loft(facing, x, [
    [1.217, width - .01, .151], [1.355, width, .165], [1.457, .089, .11, 0, -.053 * side],
  ])
  arm.loft(hide, x, [
    [hard ? 1.294 : 1.236, width + .013, .17], [1.368, width + .006, .169],
    [1.451, width - .034, .132, 0, -.042 * side], [1.47, .077, .087, 0, -.065 * side],
  ])
  arm.loft(edge, x, [[1.21, width, .158], [1.236, width + .004, .164]])
  arm.gem(brass, x + .05 * side, 1.333, .156, .015)
}

function cuirass(chest: Joint, { hide, edge, facing, hard }: Leather, tapered: boolean) {
  const waist = tapered ? .196 : .254
  const ribs = tapered ? .269 : .318
  chest.loft(facing, 0, [
    [.926, waist + .011, .179], [1.055, waist, .17],
    [1.219, ribs - .006, .203, .008], [1.315, ribs, .201, .012],
  ], 12)
  chest.loft(hide, 0, [
    [hard ? 1.187 : 1.077, hard ? ribs - .008 : waist + .018, hard ? .211 : .182, .006],
    [1.275, ribs + .008, .222, .013], [1.331, ribs + .004, .211, .015],
    [1.404, ribs - .007, .189], [1.451, ribs - .066, .14],
  ], 12)
  chest.loft(binding, 0, [[.933, waist + .016, .184], [.958, waist + .014, .182]], 12)
  if (hard) {
    for (const y of [1.046, 1.117]) {
      const w = waist + (y - 1.01) * (ribs - waist) * 5.4
      const d = .186 + (y - 1.046) * .23
      chest.loft(hide, 0, [[y, w, d], [y + .063, w + .018, d + .012]], 12)
      chest.loft(edge, 0, [[y, w + .002, d + .004], [y + .012, w + .006, d + .005]], 12)
    }
  }
  for (const s of [-1, 1]) {
    const x = s * (tapered ? .145 : .177)
    chest.box(binding, x, 1.432, .011, .069, .062, .237, -.18 * s)
    chest.box(facing, x, 1.367, .148, .069, .146, .04, -.18 * s, -.58)
    chest.gem(brass, x - .008 * s, 1.335, .195, .015)
    chest.polygon(s === 1 ? facing : edge, [[0, 1.218, .233], [s * .156, 1.294, .215], [0, 1.242, .236]])
  }
}

function bracer({ elbow, side }: Arm, { hide, edge, facing, hard }: Leather, tapered: boolean) {
  const x = .289 * side
  const width = tapered ? .087 : .11
  elbow.loft(hide, x, [[.869, .079, .085], [.954, width, .105], [1.071, width, .112]])
  elbow.loft(binding, x, [[.889, .092, .099], [.918, .098, .101]])
  elbow.loft(edge, x, [[1.047, width + .004, .116], [1.079, width + .01, .119]])
  if (hard) elbow.box(facing, x + side * width * .9, .999, .011, .036, .178, .102)
}

function glove({ elbow, side }: Arm, { hide, edge, facing, hard }: Leather, tapered: boolean) {
  const x = .289 * side
  const w = tapered ? .067 : .081
  elbow.loft(hide, x, [
    [tapered ? .718 : .701, w - .018, .066, .016],
    [.797, w, tapered ? .079 : .094, .021], [.856, .064, .079, .006],
  ])
  elbow.gem(facing, x - .045 * side, .81, .068, .047, .061, .037, -.23 * side)
  elbow.loft(edge, x, [[.84, .074, .085, .012], [.88, .078, .082]])
  if (hard) elbow.loft(facing, x, [[.744, w + .006, .092, .024], [.786, w + .008, .099, .025]])
}

function cuisse({ leg, side }: Leg, { hide, edge, facing, hard }: Leather, tapered: boolean) {
  const x = .124 * side
  const w = tapered ? .142 : .124
  leg.loft(hide, x, [[.539, .109, .11], [.673, w, .132, -.012], [.761, w + .004, .154, -.008]])
  leg.loft(binding, x, [[.552, .114, .117], [.584, .12, .122]])
  leg.loft(edge, x, [[.732, w + .008, .161, -.008], [.765, w + .008, .161, -.008]])
  if (hard) leg.loft(facing, x, [[.621, w, .137], [.712, w + .007, .155, -.01]])
}

function greave({ knee, side }: Leg, { hide, edge, facing, hard }: Leather) {
  const x = .124 * side
  knee.loft(hide, x, [
    [.209, .101, .103], [.326, .115, .128, -.012], [.451, .104, .112], [.491, .102, .104],
  ])
  knee.loft(binding, x, [[.23, .108, .114], [.257, .112, .121]])
  knee.loft(edge, x, [[.43, .112, .12], [.465, .114, .12]])
  if (hard) {
    for (const s of [-1, 1]) {
      knee.polygon(s < 0 ? facing : hide, [[x, .212, .109], [x + .071 * s, .393, .092],
        [x + .067 * s, .479, .091], [x, .507, .118], [x, .346, .14]])
    }
  }
}

function boot({ knee, foot, side }: Leg, { hide, edge, facing, hard }: Leather) {
  const x = .124 * side
  knee.loft(hide, x, [[.079, .088, .093], [.225, .092, .096], [.306, .091, .105, -.014]])
  knee.loft(binding, x, [[.148, .098, .107], [.192, .097, .109]])
  knee.box(brass, x + side * .054, .168, .09, .036, .035, .023)
  foot.loft(0x2c2120, x, [[.004, .103, .17, .06], [.044, .106, .175, .059]])
  foot.loft(hide, x, [[.041, .103, .17, .059], [.104, .099, .166, .056], [.153, .087, .097, .009]])
  foot.loft(facing, x, [[.043, .095, .078, .158], [.099, .091, .079, .155], [.124, .071, .044, .141]])
  if (hard) foot.box(edge, x, .123, .134, .151, .024, .041, 0, .41)
}

export function armorPieces(chest: Joint, head: Joint, arms: Arm[], legs: Leg[], tapered: boolean) {
  const pieces: Record<string, (p: Leather) => void> = {
    helm: p => helm(head, p),
    gorget: p => gorget(chest, p),
    spaulders: p => arms.forEach(a => spaulder(a, p, tapered)),
    cuirass: p => cuirass(chest, p, tapered),
    bracers: p => arms.forEach(a => bracer(a, p, tapered)),
    gloves: p => arms.forEach(a => glove(a, p, tapered)),
    cuisses: p => legs.forEach(l => cuisse(l, p, tapered)),
    greaves: p => legs.forEach(l => greave(l, p)),
    boots: p => legs.forEach(l => boot(l, p)),
  }
  const entries: [string, () => void, string][] = []
  for (const [material, palette] of Object.entries(finishes)) {
    for (const [piece, draw] of Object.entries(pieces)) {
      entries.push([material + '_' + piece, () => draw(palette), piece])
    }
  }
  return entries
}
