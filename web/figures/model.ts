import { dyes, garments, starterClothes, type Garment } from '../clothing.ts'
import type { Appearance, Clothes } from '../protocol'
import { Joint, Rig, shade, type Point } from './rig.ts'
import { makeHead } from './head.ts'
import { kneel, makeGear, type Swing } from './gear.ts'

export const cloaks = dyes.cloak.map(dye => dye.color)
export const skins = ['#f1c8a6', '#daa27a', '#b67b50', '#865135', '#593628']

const leather = 0x50372a
const trim = 0x83583b
const boots = 0x382b27
const brass = 0xbd945e
const linen = 0xece9de
const uniforms: Record<string, number> = {
  Tutor: 0x854036,
  Keeper: 0x718688,
  Gatewarden: 0x4a6046,
  Scribe: 0x3c5861,
  Porter: 0x885735,
  Weaver: 0x97703f,
}

function makeLeg(hips: Joint, side: number) {
  const x = side * 0.124
  const leg = new Joint(hips, x, 0, 0)
  const panel = new Joint(hips, x, 0, 0)
  const knee = new Joint(leg, 0, -0.39, 0)
  const foot = new Joint(knee, 0, -0.39, 0)
  return { leg, panel, knee, foot, side, elevation: 0, pitch: 0 }
}

type Leg = ReturnType<typeof makeLeg>

function legwear(
  { leg, knee, foot, side }: Leg, skin: number, tapered: boolean, tucked: boolean,
  pants?: number, boots?: number, armor?: Set<string>,
) {
  const x = side * 0.124
  const cloth = pants ?? skin
  const thigh = tapered ? 0.136 : 0.112
  const kneeWidth = tapered ? 0.077 : 0.092
  leg.loft(cloth, x, [
    [0.471, kneeWidth, 0.089],
    [0.554, kneeWidth + 0.008, 0.094],
    [0.673, thigh - 0.014, 0.11, tucked ? -0.024 : 0],
    [tucked ? 0.723 : 0.753, thigh, tucked ? 0.099 : 0.132, tucked ? -0.023 : -0.008],
    [tucked ? 0.762 : 0.838, tucked ? 0.085 : thigh - 0.014, tucked ? 0.084 : 0.112],
  ])
  if (pants === undefined) {
    leg.loft(linen, x, [
      [tucked ? 0.715 : 0.748, thigh + 0.004, tucked ? 0.104 : 0.141, tucked ? -0.027 : -0.008],
      [tucked ? 0.73 : 0.807, thigh + 0.005, tucked ? 0.102 : 0.143, tucked ? -0.027 : -0.009],
      [tucked ? 0.771 : 0.868, tucked ? 0.093 : thigh - 0.025, tucked ? 0.072 : 0.12],
    ])
  }
  knee.loft(shade(cloth, 0.94), x, [
    [0.3, 0.085, 0.091, -0.013],
    [0.456, 0.078, 0.079],
    [0.54, 0.092, 0.097],
  ])
  if (armor?.has('boots')) return
  if (boots === undefined) {
    knee.loft(cloth, x, [
      [0.08, 0.052, 0.059],
      [0.217, 0.07, 0.075],
      [0.305, 0.085, 0.095, -0.013],
    ])
    if (pants !== undefined) {
      knee.loft(shade(pants, 0.74), x, [[0.098, 0.065, 0.07], [0.148, 0.068, 0.074]])
    }
    foot.loft(skin, x, [
      [0.005, 0.075, 0.138, 0.063],
      [0.055, 0.081, 0.141, 0.065],
      [0.093, 0.067, 0.089, 0.024],
      [0.139, 0.052, 0.055],
    ])
    return
  }
  const band = shade(boots, 1.37)
  if (armor?.has('greaves')) {
    knee.loft(boots, x, [[0.085, 0.083, 0.083], [0.31, 0.085, 0.092, -0.012]])
  } else {
    const top = tapered ? 0.387 : 0.447
    knee.loft(boots, x, [
      [0.085, 0.083, 0.083],
      [0.304, 0.101, 0.113, -0.015],
      [top - 0.022, 0.092, 0.099],
    ])
    knee.loft(band, x, [
      [top - 0.082, 0.108, 0.113, -0.009],
      [top - 0.006, 0.119, 0.122],
    ])
    knee.loft(shade(boots, 1.95), x, [
      [top - 0.023, 0.119, 0.122],
      [top, 0.121, 0.122],
    ])
  }
  knee.loft(band, x, [
    [0.148, 0.095, 0.092],
    [0.203, 0.096, 0.105, -0.009],
  ])
  knee.box(brass, x + side * 0.052, 0.177, 0.077, 0.036, 0.041, 0.029)
  foot.loft(boots, x, [
    [0.038, 0.099, 0.162, 0.056],
    [0.093, 0.095, 0.154, 0.055],
    [0.15, 0.081, 0.085, 0.004],
  ])
  foot.loft(0x2b2121, x, [
    [0.004, 0.098, 0.16, 0.058],
    [0.044, 0.102, 0.165, 0.058],
  ])
}

function plant(limb: Leg, floor: Height, reach: number, offset: number) {
  const x = limb.leg.position.x + offset
  const z = limb.side * reach
  const across = (floor(x + 0.11, z) - floor(x - 0.11, z)) / 0.22
  const forward = (floor(x, z + 0.22) - floor(x, z - 0.11)) / 0.33
  limb.foot.rotation.z = Math.atan(across)
  limb.pitch = -Math.atan(forward)
  let y = floor(x, z)
  for (const dx of [-0.1, 0.1]) {
    for (const dz of [-0.1, 0.06, 0.23]) {
      y = Math.max(y, floor(x + dx, z + dz) - across * dx - forward * dz)
    }
  }
  limb.elevation = y + 0.014
}

function guardShield(elbow: Joint) {
  const shield = new Joint(elbow, 0, -0.297, 0.007)
  const outline = [
    [-0.307, 0.302], [0, 0.355], [0.307, 0.302], [0.281, 0.011],
    [0.177, -0.2], [0, -0.368], [-0.177, -0.2], [-0.281, 0.011],
  ]
  const point = (x: number, y: number, z: number): Point => [0.38 + x, 0.799 + y, 0.153 + z]
  const rim = outline.map(([x, y]) => point(x, y, 0))
  const back = outline.map(([x, y]) => point(x, y, -0.048))
  const face = outline.map(([x, y]) => point(x * 0.905, y * 0.905, 0.023))
  shield.polygon(leather, back)
  shield.strip(0x42474c, back, rim)
  shield.strip(0x999789, rim, face)
  shield.polygon(0x344642, face)
  for (const side of [-1, 1]) {
    shield.polygon(0xc8b78d, [point(0, 0.07, 0.026), point(0.222 * side, 0.21, 0.026),
      point(0.158 * side, 0.095, 0.026), point(0, -0.067, 0.026)])
  }
  shield.polygon(0xab9561, [point(-0.054, -0.05, 0.027), point(0.054, -0.05, 0.027), point(0, -0.217, 0.027)])
  shield.gem(0x8c9290, 0.38, 0.799, 0.197, 0.076, 0.081, 0.039)
  shield.box(leather, 0.29, 0.799, 0.062, 0.037, 0.147, 0.135)
  return shield
}

function sleeve({ arm, elbow, side }: Arm, skin: number, cloth: number | undefined, role: string | null, tapered: boolean) {
  const x = side * 0.289
  const color = cloth ?? linen
  const width = tapered ? 0.079 : 0.11
  const cap = role === 'Gatewarden'
  arm.loft(color, x, [
    [cloth === undefined ? 1.213 : 1.056, width * 0.81, 0.092],
    [1.261, width, 0.116],
    [1.354, width * 1.02, 0.118],
    [cap ? 1.387 : tapered ? 1.406 : 1.428, width * 0.73, 0.093, 0, -side * 0.028],
  ])
  if (cloth === undefined) {
    arm.loft(shade(linen, 0.78), x, [[1.205, width, 0.113], [1.231, width * 1.02, 0.117]])
    arm.loft(skin, x, [[1.054, width * 0.7, 0.072], [1.226, width * 0.84, 0.099]])
  }
  const wrist = cloth === undefined || role === 'Porter' ? skin : shade(color, 0.9)
  elbow.loft(wrist, x, [
    [0.851, 0.057, 0.062],
    [1.025, width * 0.83, 0.089],
    [1.127, width * 0.76, 0.081],
  ])
  if (cloth !== undefined) {
    elbow.loft(leather, x, [[0.855, 0.068, 0.073], [0.96, width * 0.89, 0.089]])
    elbow.loft(trim, x, [[0.939, width * 0.9, 0.09], [0.964, width * 0.91, 0.092]])
    arm.loft(shade(cloth, 1.25), x, [[1.154, width * 0.94, 0.109], [1.186, width * 0.97, 0.113]])
  }
}

type Arm = ReturnType<typeof makeArm>

function makeArm(chest: Joint, side: number, skin: number, role: string | null, tapered: boolean) {
  const x = side * 0.289
  const arm = new Joint(chest, x, 0.444, 0)
  const elbow = new Joint(arm, 0, -0.296, 0)
  elbow.loft(skin, x, [
    [tapered ? 0.731 : 0.713, tapered ? 0.039 : 0.049, 0.058, 0.016],
    [0.798, tapered ? 0.057 : 0.069, tapered ? 0.068 : 0.082, 0.021],
    [0.876, 0.055, 0.058],
  ])
  elbow.gem(shade(skin, 0.86), x - 0.044 * side, 0.814, 0.064, tapered ? 0.026 : 0.036, 0.044, 0.03)
  if (role === 'Scribe' && side === 1) {
    elbow.box(0xe0c79b, x, 0.766, 0.081, 0.094, 0.272, 0.204)
    for (const s of [-1, 1]) elbow.box(0x754234, x + s * 0.052, 0.766, 0.081, 0.014, 0.299, 0.219)
    elbow.box(brass, x, 0.756, 0.081, 0.126, 0.037, 0.231)
  }
  if (role === 'Tutor' && side === 1) {
    elbow.loft(0xfae6ac, x, [
      [0.611, 0.071, 0.071, 0.092],
      [1.021, 0.071, 0.071, 0.092],
    ])
    elbow.loft(0xa23e32, x, [
      [0.844, 0.08, 0.08, 0.092],
      [0.895, 0.08, 0.08, 0.092],
    ])
    elbow.gem(brass, x, 0.868, 0.16, 0.043, 0.044, 0.026)
  }
  if (role === 'Gatewarden') {
    arm.loft(0x646e73, x, [
      [1.249, 0.119, 0.136],
      [1.363, 0.123, 0.139],
      [1.443, 0.08, 0.102, 0, -side * 0.042],
    ])
    arm.loft(0x9c9e99, x, [
      [1.239, 0.121, 0.137],
      [1.267, 0.121, 0.141],
    ])
  }
  const shield = role === 'Gatewarden' && side === 1 ? guardShield(elbow) : null
  return { arm, elbow, side, shield }
}

function makeCape(chest: Joint) {
  const cape = new Joint(chest, 0, 0.479, -0.127)
  const pleats = new Joint(cape, 0, -0.331, -0.15)
  const hem = new Joint(pleats, 0, -0.334, -0.132)
  return { chest, cape, pleats, hem }
}

function capePanels({ chest, cape, pleats, hem }: ReturnType<typeof makeCape>, dye: number, torn: boolean, tapered: boolean) {
  const depths = [0, 0.044, 0.027, 0.074, 0.102, 0.081, 0.04, 0.005, 0.022, 0.061, 0.102, 0.067, 0.019, 0.064, 0.056, 0]
  const tears = [0.21, 0.042, 0.389, 0.153, 0.197, 0, 0.139, 0.148, 0.374, 0.147, 0.09, 0.045, 0.313, 0.133, 0.192, 0.228]
  function row(t: number) {
    return depths.map((fold, i): Point => {
      const u = 2 * i / (depths.length - 1) - 1
      const drop = t === 1 ? 1 - (torn ? tears[i] : 0.137 * u * u) : t
      return [
        u * (tapered ? 0.226 + 0.208 * drop : 0.271 + 0.233 * drop) + (torn ? 0.229 : 0.072) * drop * drop,
        1.452 - 1.126 * drop + 0.044 * Math.cos(u * Math.PI) * (1 - drop),
        -0.154 - 0.403 * drop + 0.127 * u * u - fold * (0.221 + drop),
      ]
    })
  }
  const panels = [0.92, 0.56, 0.71, 0.96, 1, 1.14, 1.09, 0.78, 0.58, 0.72, 0.94, 1.12, 0.76, 0.9, 0.98]
  const rows = [row(0), row(0.33), row(0.59), row(1)]
  const bones = [chest, cape, pleats, hem]
  for (let layer = 0; layer < 3; layer++) {
    const a = rows[layer]
    const b = rows[layer + 1]
    for (let i = 0; i < panels.length; i++) {
      const tint = shade(dye, panels[i] * (1.04 - 0.08 * layer))
      bones[layer].strip(tint, [a[i], a[i + 1]], [b[i], b[i + 1]], false, bones[layer + 1])
    }
  }
}

function tunic(hips: Joint, legs: Leg[], cloth: number, dye: number, robe: boolean, tapered: boolean) {
  for (const { panel, side } of legs) {
    const arc = (y: number, w: number, d: number) =>
      Array.from({ length: 7 }, (_, i): Point => {
        const a = (i * Math.PI) / 6
        return [side * w * Math.sin(a), y, d * Math.cos(a)]
      })
    const edge = arc(robe ? 0.2 : 0.785, robe ? 0.397 : tapered ? 0.313 : 0.298, robe ? 0.283 : 0.247)
    if (!robe) {
      edge[0][1] -= 0.014
      edge[1][1] -= 0.011
      edge[2][1] -= 0.012
      edge[5][1] -= 0.024
    }
    const top = arc(0.985, tapered ? 0.181 : 0.23, 0.156)
    const hip = arc(0.927, tapered ? 0.209 : 0.246, 0.169)
    hips.strip(cloth, top, hip, false)
    hips.strip(cloth, hip.slice(1), edge.slice(1), false, panel)
    hips.strip(dye, hip.slice(0, 2), edge.slice(0, 2), false, panel)
    const border = edge.map(([x, y, z]): Point => [x, y - 0.02, z])
    panel.strip(shade(dye, 0.63), edge, border, false)
    if (robe) panel.polygon(shade(cloth, 0.42), border)
  }
}

function apron(hips: Joint, chest: Joint, color: number) {
  chest.box(color, 0, 1.172, 0.177, 0.319, 0.373, 0.029, 0, 0.055)
  for (const s of [-1, 1]) {
    chest.box(color, 0.133 * s, 1.38, 0.15, 0.052, 0.166, 0.054, -0.31 * s, -0.58)
    chest.box(color, 0.143 * s, 1.443, 0, 0.057, 0.037, 0.27)
    chest.box(color, 0.093 * s, 1.221, -0.158, 0.053, 0.464, 0.054, -0.3 * s)
    chest.gem(brass, 0.131 * s, 1.315, 0.211, 0.017)
  }
  const edge = (y: number, z: number): Point[] => [
    [-0.187, y, z - 0.054],
    [-0.115, y, z - 0.009],
    [0, y, z],
    [0.115, y, z - 0.009],
    [0.187, y, z - 0.054],
  ]
  hips.strip(color, edge(0.905, 0.184), edge(0.593, 0.249), false)
  hips.strip(shade(color, 0.52), edge(0.593, 0.249), edge(0.568, 0.251), false)
  hips.box(shade(color, 0.74), 0, 0.758, 0.228, 0.185, 0.118, 0.033, 0, -0.18)
  hips.box(shade(color, 1.27), 0, 0.821, 0.228, 0.197, 0.027, 0.029)
}

type Profile = [height: number, width: number, depth: number, offset: number][]

function strap(chest: Joint, profile: Profile, tapered: boolean) {
  const rows = profile.slice(1, -1).map(([y, w, d, offset]) => {
    const center = Math.max(0.05 - w, Math.min(w - 0.05, (y - 1.163) * (tapered ? 0.493 : 0.611)))
    const edge = (x: number, thickness: number): Point => [
      x, y, offset + d * Math.sqrt(1 - (x / w) ** 2) + thickness,
    ]
    const l = center - 0.045
    const r = center + 0.045
    return [edge(l, -0.012), edge(l, 0.012), edge(center, 0.012), edge(r, 0.012), edge(r, -0.012)]
  })
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1]
    const b = rows[i]
    chest.strip(i === 3 ? brass : leather, a.slice(0, 4), b.slice(0, 4), false)
    chest.strip(trim, a.slice(3), b.slice(3), false)
  }
  const [, left, , right] = rows.at(-1)!
  const fold: Point[] = [[left[0], 1.476, 0.022], [right[0], 1.435, 0.027]]
  chest.strip(leather, [left, right], fold, false)
  chest.strip(leather, fold, [[left[0], 1.415, -0.1], [right[0], 1.416, -0.069]], false)
}

function torso(
  hips: Joint, chest: Joint, legs: Leg[], cloth: number | undefined, pants: number | undefined,
  dye: number, role: string | null, tapered: boolean, cuirass: boolean,
) {
  const formal = role === 'Tutor' || role === 'Keeper'
  const robe = role === 'Scribe' || role === 'Weaver' || formal
  const waist = tapered ? 0.169 : 0.228
  const hip = tapered ? 0.266 : 0.27
  const base = pants ?? linen
  hips.loft(base, 0, [
    [0.746, 0.114, 0.104],
    [0.791, cloth === undefined ? 0.228 : 0.194, cloth === undefined ? 0.134 : 0.114],
    [0.837, cloth === undefined ? hip : 0.182, cloth === undefined ? 0.162 : 0.117],
    [0.872, cloth === undefined ? hip * 0.975 : 0.169, cloth === undefined ? 0.157 : 0.123],
    [0.945, waist + (cloth === undefined ? 0.019 : 0), 0.144],
    [0.972, waist - 0.006, 0.134],
  ], 12)
  if (pants === undefined && cloth === undefined) {
    hips.loft(shade(linen, 0.79), 0, [[0.933, waist + 0.032, 0.149], [0.973, waist + 0.006, 0.139]], 12)
  }
  const profile: Profile = [
    [0.852, waist * 0.975, 0.13, 0],
    [0.876, waist * 0.972, 0.133, 0],
    [0.971, waist, 0.136, 0],
    [1.035, waist + 0.004, 0.142, 0],
    [1.063, waist + 0.009, 0.146, 0],
    [1.146, tapered ? 0.2 : 0.261, 0.159, 0],
    [1.22, tapered ? 0.229 : 0.281, tapered ? 0.182 : 0.172, 0.009],
    [1.274, tapered ? 0.245 : 0.298, tapered ? 0.194 : 0.182, tapered ? 0.018 : 0.007],
    [1.322, tapered ? 0.241 : 0.3, tapered ? 0.192 : 0.18, 0.012],
    [1.392, tapered ? 0.225 : 0.294, 0.162, 0],
    [1.425, tapered ? 0.206 : 0.254, 0.143, 0],
    [1.483, tapered ? 0.111 : 0.139, 0.112, 0],
  ]
  chest.loft(cloth ?? linen, 0, profile, 12)
  if (cloth !== undefined) {
    tunic(hips, legs, cloth, role ? dye : shade(cloth, 0.79), robe, tapered)
    if (!role && !cuirass) {
      chest.polygon(linen, [[-0.087, 1.46, 0.119], [0, 1.352, 0.191], [0.087, 1.46, 0.119]])
      for (const side of [-1, 1]) {
        chest.polygon(shade(cloth, 0.63), [[0.092 * side, 1.459, 0.121], [0, 1.345, 0.193], [0.134 * side, 1.387, 0.151]])
      }
    }
  } else {
    chest.loft(shade(linen, 0.84), 0, [[1.462, tapered ? 0.154 : 0.188, 0.13], [1.489, tapered ? 0.112 : 0.134, 0.113]])
  }
  if (role === 'Weaver' || role === 'Porter') {
    apron(hips, chest, role === 'Porter' ? 0x663d2b : 0xc1a479)
  } else if (formal) {
    const stole = role === 'Tutor' ? 0xa67842 : 0x456775
    for (const side of [-1, 1]) {
      chest.box(stole, side * 0.094, 1.153, 0.186, 0.084, 0.341, 0.023, -0.18 * side, 0.098)
    }
  } else if (cloth !== undefined && !cuirass) {
    strap(chest, profile, tapered)
  }
  if (pants === undefined) return
  hips.loft(boots, 0, [
    [0.907, waist + 0.061, 0.19],
    [1.012, waist + 0.017, 0.165],
  ], 12)
  hips.loft(leather, 0, [
    [0.914, waist + 0.062, 0.194],
    [1.004, waist + 0.022, 0.17],
  ], 12)
  hips.box(brass, 0, 0.962, 0.184, 0.116, 0.075, 0.028)
  hips.box(boots, 0, 0.962, 0.201, 0.087, 0.045, 0.01)
  hips.box(brass, 0.036, 0.962, 0.209, 0.071, 0.012, 0.01)
  const pouch = tapered ? 0.169 : 0.218
  hips.loft(leather, pouch, [
    [0.792, 0.054, 0.047, 0.161],
    [0.832, 0.071, 0.073, 0.155],
    [0.959, 0.064, 0.069, 0.135],
  ])
  hips.box(trim, pouch, 0.928, 0.197, 0.133, 0.066, 0.043)
  hips.gem(brass, pouch, 0.91, 0.219, 0.015)
  if (role === 'Gatewarden') {
    for (let i = 0; i < 3; i++) {
      const x = -0.167 + i * 0.027
      hips.box(0xd5ae70, x, 0.847, 0.197, 0.016, 0.192, 0.019)
      hips.box(0xd5ae70, x - 0.01, 0.764, 0.2, 0.027, 0.035, 0.018)
    }
  }
}

function mantle(chest: Joint, dye: number, role: string | null, tapered: boolean, gorget: boolean) {
  if (gorget) {
    chest.loft(dye, 0, [
      [1.396, tapered ? .278 : .331, .135, -.065],
      [1.46, tapered ? .255 : .303, .138, -.051],
      [1.519, .165, .138, -.035],
    ], 10)
    return
  }
  if (role === 'Porter' || role === 'Weaver') {
    chest.loft(shade(dye, 0.66), 0, [
      [1.436, 0.198, 0.137],
      [1.473, 0.217, 0.156],
      [1.526, 0.139, 0.12, 0.016],
    ])
    return
  }
  const width = tapered ? 0.279 : 0.341
  chest.loft(dye, 0, [
    [1.383, width, 0.202],
    [1.445, width * 0.97, 0.207],
    [1.524, 0.179, 0.134],
  ], 10)
  chest.loft(shade(dye, 1.14), 0, [
    [1.437, width * 0.88, 0.219, 0.006],
    [1.481, width * 0.75, 0.195, 0.016],
    [1.531, 0.16, 0.144, 0.022],
  ], 10)
  const fold: Point[] = [[-0.129, 1.443, 0.211], [0.111, 1.394, 0.224], [-0.07, 1.305, 0.216]]
  chest.polygon(shade(dye, 0.8), fold)
  chest.polygon(dye, [[width * 0.87, 1.386, 0.108], [0.087, 1.325, 0.226], fold[1]])
  chest.polygon(shade(dye, 0.94), [fold[1], fold[2], [0.087, 1.325, 0.226]])
  chest.gem(brass, 0.097, 1.405, 0.227, 0.045, 0.045, 0.016)
  if (role === 'Tutor' || role === 'Keeper') {
    chest.box(brass, 0, 1.334, 0.23, 0.102, 0.102, 0.023, Math.PI / 4)
    chest.gem(shade(dye, 0.64), 0, 1.334, 0.242, 0.042)
  }
}

function color(clothes: Clothes, item: Garment) {
  const index = clothes[item]
  return index === undefined ? undefined : parseInt(dyes[item][index].color.slice(1), 16)
}

export type Height = (x: number, z: number) => number

export function makeModel(look: Appearance, role: string | null, floor?: Height) {
  const starting = starterClothes(look)
  const chosen = parseInt(cloaks[look.cloak].slice(1), 16)
  const dye = role ? uniforms[role] ?? shade(chosen, 0.63) : chosen
  const skin = parseInt(skins[look.skin].slice(1), 16)
  const tapered = !role && look.figure === 1
  const rig = new Rig()
  const hips = new Joint(rig, 0, 0.89, 0)
  const chest = new Joint(hips, 0, 0.052, 0)
  chest.loft(skin, 0, [
    [1.396, tapered ? 0.143 : 0.177, 0.119],
    [1.492, tapered ? 0.098 : 0.133, 0.104],
    [1.538, tapered ? 0.068 : 0.088, 0.088],
    [1.634, tapered ? 0.073 : 0.091, 0.087, 0.021],
  ])
  const { head, eyes, headwear } = makeHead(chest, skin, dye, look, role)
  const legs = [-1, 1].map(side => makeLeg(hips, side))
  const cloth = !role || role === 'Gatewarden' || role === 'Tutor' ? makeCape(chest) : null
  const arms = [-1, 1].map(side => makeArm(chest, side, skin, role, tapered))
  const gear = role ? null : makeGear(hips, chest, head, arms, legs, tapered)
  const fixed = gear ? rig.geometry() : undefined
  let worn = starting
  function dress(clothes: Clothes) {
    const shirt = role === 'Porter' ? 0xb69b76 : role === 'Keeper' ? 0xd8ccb2 : role ? shade(dye, 0.62) : color(clothes, 'shirt')
    const pants = role ? 0x433e3b : color(clothes, 'pants')
    const footwear = role ? boots : color(clothes, 'boots')
    const cloak = role ? dye : color(clothes, 'cloak')
    if (gear && !gear.armor.has('helm')) headwear(cloak)
    for (const leg of legs) legwear(leg, skin, tapered, shirt !== undefined, pants, footwear, gear?.armor)
    for (const arm of arms) sleeve(arm, skin, role ? dye : shirt, role, tapered)
    torso(hips, chest, legs, shirt, pants, dye, role, tapered, !!gear?.armor.has('cuirass'))
    if (cloak !== undefined) {
      mantle(chest, cloak, role, tapered, !!gear?.armor.has('gorget'))
      if (cloth) capePanels(cloth, cloak, !role, tapered)
    }
  }
  dress(starting)
  const model = rig.mesh(fixed)
  hips.scale.set(0.87, 1, 0.973)
  if (tapered) {
    head.scale.set(0.699, 0.703, 0.678)
    for (const { arm, side } of arms) arm.position.x = 0.243 * side
    for (const { knee } of legs) knee.scale.set(0.82, 1, 0.903)
  } else head.scale.set(0.731, 0.735, 0.708)
  head.position.y = role ? 0.636 : 0.608
  const ground = floor && ((x: number, z: number) => floor(x * hips.scale.x, z * hips.scale.z))
  const original = model.geometry
  const radius = model.boundingSphere!.radius
  function setGear(ids: string[], clothes = starting) {
    if (!gear) return false
    const changed = garments.some(item => clothes[item] !== worn[item])
    if (!gear.set(ids, changed)) return false
    if (model.geometry !== original) model.geometry.dispose()
    if (changed) worn = garments.every(item => clothes[item] === starting[item]) ? starting : { ...clothes }
    const base = worn === starting && !gear.armor.size ? original : fixed
    if (base !== original) dress(worn)
    gear.draw()
    model.geometry = rig.positions.length ? rig.geometry(base) : original
    model.boundingSphere!.radius = ids.includes('spear') ? 2.32 : ids.includes('axe') || ids.includes('pickaxe') || ids.includes('sword') || ids.includes('knife') || ids.includes('shears') ? 1.86 : radius
    if (model.boundingBox) model.computeBoundingBox()
    return true
  }
  function dispose() {
    if (model.geometry !== original) model.geometry.dispose()
    original.dispose()
    fixed?.dispose()
    model.material.dispose()
    model.skeleton.dispose()
  }
  let speed = 0
  let run = 0
  let phase = 0
  const offset = floor ? Math.random() * 13 : 0
  function update(dt: number, time: number, moving: boolean, running: boolean, swing?: Swing, attack?: number) {
    const t = time + offset
    const ease = 1 - Math.exp(-dt * 18)
    speed += (Number(moving) - speed) * ease
    run += (Number(moving && running) - run) * ease
    phase += dt * speed * (7.2 + run * 3.1)
    const stride = Math.cos(phase) * speed
    const breath = Math.sin(t * 2.31)
    const reach = stride * (0.358 + run * 0.104)
    const rest = tapered ? 1 - speed : 0
    hips.position.x = -0.041 * rest
    hips.rotation.z = -0.035 * rest
    for (const limb of legs) {
      limb.leg.position.x = limb.side * (tapered ? 0.111 + (1 - speed) * 0.009 : 0.124 + (1 - speed) * 0.039)
      limb.leg.rotation.z = rest * (limb.side === 1 ? 0.096 : 0.019)
      if (ground) plant(limb, ground, reach, hips.position.x + 0.89 * Math.sin(hips.rotation.z + limb.leg.rotation.z))
    }
    hips.position.y = 0.89 - 0.005 * rest - reach * reach * 0.698 + run * 0.048 + Math.min(legs[0].elevation, legs[1].elevation)
    const low = swing?.skinning ? kneel(swing.elapsed) : 0
    hips.position.y -= 0.37 * low
    hips.rotation.y = -0.115 * stride
    chest.position.y = 0.12 + 0.008 * breath
    chest.rotation.set(
      0.036 + speed * 0.061 + run * 0.092,
      stride * 0.246 + Math.sin(t * 1.36) * 0.026 - 0.061 * rest,
      0.012 * breath + 0.082 * rest
    )
    head.rotation.set(
      0.014 * breath - 0.102 * speed,
      Math.sin(t * 1.033) * 0.091 - stride * 0.107,
      0.021 * Math.sin(t * 1.33)
    )
    eyes.scale.y = Math.min(1, Math.abs((t % 5.23) - 4.31) * 17 + 0.055)
    for (const { leg, panel, knee, foot, side, elevation, pitch } of legs) {
      const lift = Math.max(0, -side * Math.sin(phase)) * speed
      const tilt = hips.rotation.z + leg.rotation.z
      const shift = Math.sin(hips.rotation.z) * leg.position.x
      const height = (hips.position.y + shift - 0.11 - elevation - lift * (0.185 + run * 0.145)) / Math.cos(tilt)
      if (tapered) foot.rotation.z = (ground ? foot.rotation.z : 0) - tilt
      const bend = Math.acos(Math.min(1, Math.hypot(reach, height) / 0.78))
      leg.rotation.x = -Math.atan2(side * reach, height) - bend
      if (low) leg.rotation.x += ((side < 0 ? -0.14 : -1.55) - leg.rotation.x) * low
      panel.rotation.x = role ? leg.rotation.x * 0.769 : Math.max(-0.53, leg.rotation.x * 0.46)
      knee.rotation.x = 2 * bend * (1 - low) + (side < 0 ? 1.72 : 1.52) * low
      foot.rotation.x = -leg.rotation.x - knee.rotation.x + 0.246 * lift + pitch + (side < 0 ? 1.35 * low : 0)
    }
    for (const { arm, elbow, side, shield } of arms) {
      arm.rotation.z = side * ((tapered ? 0.164 : 0.113) + 0.023 * breath)
      arm.rotation.x = 0.08 + side * stride * (0.496 + run * 0.275) + run * 0.19
      elbow.rotation.x = (tapered ? -0.318 : -0.233) - run * 0.796 + 0.172 * side * stride
      if (role === 'Tutor' && side === 1) elbow.rotation.x -= 0.724
      if (shield) {
        arm.rotation.x = 0.047 + stride * 0.217
        elbow.rotation.x = -1.24 - run * 0.184
        shield.rotation.set(1.13, 0.638, -0.114)
      }
    }
    if (cloth && worn.cloak !== undefined) {
      const gust = 0.5 + 0.5 * Math.sin(t * 1.74 + 0.88 * Math.sin(t * 0.77))
      const wave = 5.32 * t + Math.sin(t * 1.19)
      cloth.cape.rotation.x = -0.45 * low + 0.028 + speed * 0.24 + run * 0.144 + gust * 0.119
      cloth.pleats.rotation.x = 0.05 + gust * 0.088 + 0.09 * Math.sin(wave)
      cloth.pleats.rotation.y = 0.106 * Math.sin(wave * 0.51) - 0.116 * stride
      cloth.hem.rotation.x = 0.169 * Math.sin(wave - 1.32) + 0.103 * speed * Math.sin(phase * 2)
      cloth.hem.rotation.z = 0.165 * Math.sin(wave * 0.51 - 0.92) - stride * 0.134
    }
    gear?.update(t, stride, speed, swing, attack)
  }
  return { model, update, setGear, dispose }
}
