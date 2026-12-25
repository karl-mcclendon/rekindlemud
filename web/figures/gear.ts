import { Joint, type Point } from './rig.ts'
import { axe } from './axe.ts'
import { knife, pickaxe, shears, shield, spear, sword } from './arms.ts'
import { armorPieces } from './armor.ts'

export type Leg = { leg: Joint; knee: Joint; foot: Joint; side: number }
export type Arm = { arm: Joint; elbow: Joint; side: number }
export type Swing = { elapsed: number; diagonal: boolean; skinning?: boolean }
const metal = 0xa87d49
const leather = 0x694432
const edge = 0x392725
const blue = 0x2e3e49
const enamel = 0x435860
const brass = 0xc5a36b
const silver = 0x818e97

function schoolBoots({ knee, foot, side }: Leg) {
  const x = side * 0.124
  const navy = 0x253648
  knee.loft(navy, x, [
    [0.088, 0.093, 0.095],
    [0.299, 0.115, 0.128, -0.015],
    [0.465, 0.126, 0.132],
  ])
  knee.loft(0xa84d36, x, [
    [0.391, 0.127, 0.134],
    [0.478, 0.131, 0.141],
  ])
  knee.loft(metal, x, [
    [0.445, 0.131, 0.142],
    [0.475, 0.134, 0.146],
  ])
  knee.loft(edge, x, [
    [0.163, 0.107, 0.126],
    [0.22, 0.11, 0.126],
  ])
  knee.box(0xf6c571, x, 0.191, 0.117, 0.077, 0.055, 0.014)
  foot.loft(navy, x, [
    [0.041, 0.122, 0.2, 0.061],
    [0.116, 0.12, 0.189, 0.06],
    [0.191, 0.101, 0.105],
  ])
  foot.loft(0xab542e, x, [
    [0.005, 0.122, 0.201, 0.061],
    [0.049, 0.123, 0.201, 0.061],
  ])
  foot.box(metal, x, 0.165, 0.143, 0.175, 0.024, 0.04, 0, 0.51)
}

function gloves({ elbow, side }: Arm) {
  const x = side * 0.289
  elbow.loft(0xb56833, x, [
    [0.709, 0.064, 0.079, 0.012],
    [0.751, 0.096, 0.106, 0.017],
    [0.837, 0.097, 0.103, 0.011],
    [0.899, 0.085, 0.088],
    [0.96, 0.109, 0.114],
  ])
  elbow.loft(edge, x, [
    [0.853, 0.096, 0.106],
    [0.895, 0.1, 0.111],
  ])
  elbow.loft(0xe3a553, x, [
    [0.934, 0.108, 0.117],
    [0.972, 0.113, 0.121],
  ])
  elbow.gem(leather, x - side * 0.052, 0.822, 0.077, 0.06, 0.07, 0.055)
  for (const dx of [-0.036, 0.022]) elbow.box(edge, x + dx, 0.769, 0.114, 0.007, 0.055, 0.009)
}

function leggings({ leg, knee, side }: Leg) {
  const x = side * 0.124
  leg.loft(blue, x, [
    [0.491, 0.107, 0.117],
    [0.599, 0.115, 0.141],
    [0.754, 0.119, 0.133],
  ])
  for (const y of [0.551, 0.633])
    leg.loft(silver, x, [
      [y - 0.023, 0.119, 0.142],
      [y + 0.041, 0.113, 0.161],
    ])
  knee.gem(enamel, x, 0.53, 0.093, 0.12, 0.107, 0.079)
  knee.box(brass, x, 0.527, 0.161, 0.069, 0.069, 0.025, Math.PI / 4)
}

function sleeves({ arm, side }: Arm) {
  const x = 0.289 * side
  arm.loft(enamel, x, [
    [1.049, 0.094, 0.102],
    [1.184, 0.119, 0.144],
    [1.351, 0.119, 0.152],
  ])
  for (const y of [1.089, 1.241])
    arm.loft(metal, x, [
      [y - 0.031, 0.109, 0.136],
      [y + 0.004, 0.119, 0.151],
    ])
  arm.loft(silver, x, [
    [1.222, 0.166, 0.177],
    [1.318, 0.16, 0.189],
    [1.406, 0.107, 0.122],
  ])
  arm.loft(blue, x, [
    [1.216, 0.169, 0.181],
    [1.253, 0.166, 0.185],
  ])
}

function bracer({ elbow, side }: Arm) {
  const x = 0.289 * side
  elbow.loft(blue, x, [
    [0.887, 0.114, 0.115],
    [1.078, 0.134, 0.134],
  ])
  for (const y of [0.893, 1.041]) {
    const size = y < 1 ? 0.126 : 0.14
    elbow.loft(metal, x, [
      [y, size, size],
      [y + 0.031, size, size],
    ])
  }
  elbow.box(brass, x, 0.979, 0.124, 0.087, 0.087, 0.028, Math.PI / 4)
  elbow.gem(0x237d7c, x, 0.979, 0.139, 0.038)
}

function vest(chest: Joint) {
  chest.loft(
    blue,
    0,
    [
      [0.973, 0.267, 0.19],
      [1.123, 0.255, 0.232],
      [1.289, 0.292, 0.244],
    ],
    10
  )
  for (let i = 0; i < 3; i++) {
    const y = 1.026 + i * 0.081
    chest.loft(
      i === 2 ? 0x86919d : 0x768697,
      0,
      [
        [y, 0.28, 0.252],
        [y + 0.074, 0.263, 0.238],
      ],
      10
    )
    for (const s of [-1, 1]) chest.gem(brass, s * 0.126, y + 0.034, 0.211, 0.016)
  }
  chest.box(blue, 0, 1.142, 0.237, 0.048, 0.279, 0.026)
  chest.box(metal, 0, 1.144, 0.258, 0.098, 0.098, 0.019, Math.PI / 4)
  chest.gem(0x993729, 0, 1.145, 0.274, 0.051, 0.05, 0.021)
}

function belt(hips: Joint) {
  hips.loft(
    edge,
    0,
    [
      [0.858, 0.285, 0.228],
      [1.021, 0.28, 0.228],
    ],
    10
  )
  for (const y of [0.86, 0.998])
    hips.loft(
      metal,
      0,
      [
        [y, 0.289, 0.231],
        [y + 0.023, 0.289, 0.231],
      ],
      10
    )
  for (const side of [-1, 1]) {
    hips.gem(brass, side * 0.165, 0.941, 0.174, 0.025)
    hips.box(0x88462f, side * 0.243, 0.944, 0.119, 0.066, 0.173, 0.052)
  }
  hips.loft(leather, -0.174, [
    [0.709, 0.064, 0.076, 0.168],
    [0.825, 0.09, 0.091, 0.154],
    [0.927, 0.079, 0.077, 0.15],
  ])
  hips.gem(brass, -0.174, 0.856, 0.235, 0.021)
  hips.box(brass, 0, 0.94, 0.239, 0.163, 0.149, 0.037)
  hips.box(blue, 0, 0.94, 0.264, 0.132, 0.113, 0.015)
  hips.box(metal, 0, 0.94, 0.28, 0.075, 0.075, 0.023, Math.PI / 4)
}

function cap(head: Joint) {
  head.loft(
    blue,
    0,
    [
      [1.799, 0.284, 0.348, 0.014],
      [1.902, 0.287, 0.346, 0.012],
      [1.981, 0.224, 0.271, 0.003],
      [2.045, 0.081, 0.101, -0.039],
    ],
    12
  )
  head.loft(
    metal,
    0,
    [
      [1.789, 0.292, 0.354, 0.012],
      [1.823, 0.293, 0.359, 0.012],
    ],
    12
  )
  head.loft(
    silver,
    0,
    [
      [1.865, 0.293, 0.358, 0.012],
      [1.899, 0.292, 0.353, 0.012],
    ],
    12
  )
  head.box(brass, 0, 1.855, 0.36, 0.117, 0.117, 0.037, Math.PI / 4)
  head.gem(0x923b2b, 0, 1.855, 0.381, 0.054, 0.061, 0.029)
  for (const side of [-1, 1]) {
    const x = 0.239 * side
    head.box(enamel, x, 1.717, 0.064, 0.064, 0.212, 0.211)
    head.box(metal, x, 1.639, 0.062, 0.072, 0.026, 0.222)
    head.gem(brass, 0.271 * side, 1.731, 0.083, 0.031)
  }
}

function diploma(elbow: Joint) {
  const x = -0.298
  elbow.loft(0xffebbb, x, [
    [0.555, 0.074, 0.074, 0.079],
    [0.84, 0.061, 0.061, 0.079],
    [1.042, 0.072, 0.072, 0.079],
  ])
  elbow.loft(0x91382c, x, [
    [0.739, 0.085, 0.081, 0.079],
    [0.83, 0.088, 0.081, 0.079],
  ])
  elbow.gem(brass, x, 0.791, 0.169, 0.044, 0.047, 0.021)
  for (const s of [-1, 1]) elbow.box(0xa1382a, x + 0.026 * s, 0.704, 0.158, 0.037, 0.151, 0.011, 0.232 * s)
}

function mantle(chest: Joint, tail: Joint) {
  const navy = 0x293e58
  chest.loft(
    0x17283d,
    0,
    [
      [1.398, 0.349, 0.302],
      [1.464, 0.364, 0.317],
    ],
    10
  )
  chest.loft(
    navy,
    0,
    [
      [1.438, 0.358, 0.339],
      [1.512, 0.347, 0.309],
      [1.548, 0.284, 0.259],
    ],
    10
  )
  chest.loft(
    0xf3c799,
    0,
    [
      [1.471, 0.361, 0.334],
      [1.49, 0.355, 0.328],
    ],
    10
  )
  chest.gem(navy, 0.296, 1.449, 0.163, 0.142, 0.115, 0.132)
  const row = (x: number, y: number, z: number): Point[] => [
    [x, y, z + 0.095],
    [x + 0.013, y - 0.036, z],
    [x, y, z - 0.095],
  ]
  const fold = row(0.44, 1.358, 0.064)
  const hem = row(0.523, 1.151, -0.179)
  const trim = row(0.541, 1.124, -0.216)
  tail.strip(navy, row(0.274, 1.455, 0.16), fold, false)
  tail.strip(navy, fold, hem, false)
  tail.strip(0xf3c799, hem, trim, false)
  tail.strip(navy, trim, row(0.555, 1.071, -0.28), false)
}

function lantern(lamp: Joint) {
  const x = -0.296,
    z = 0.287
  lamp.box(edge, x + 0.077, 0.899, z - 0.128, 0.058, 0.155, 0.148, -0.46)
  lamp.box(metal, x + 0.025, 0.838, z - 0.045, 0.043, 0.111, 0.123, -0.42)
  lamp.loft(0xa55c22, x, [
    [0.723, 0.138, 0.138, z],
    [0.795, 0.068, 0.068, z],
    [0.828, 0.061, 0.061, z],
  ])
  lamp.loft(metal, x, [
    [0.693, 0.151, 0.151, z],
    [0.737, 0.151, 0.151, z],
  ])
  lamp.loft(
    0xff8420,
    x,
    [
      [0.488, 0.115, 0.115, z],
      [0.699, 0.115, 0.115, z],
    ],
    8,
    4.1
  )
  lamp.loft(
    0xffc562,
    x,
    [
      [0.546, 0.117, 0.117, z],
      [0.648, 0.117, 0.117, z],
    ],
    8,
    4.6
  )
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) lamp.box(0xa06329, x + 0.088 * sx, 0.597, z + 0.088 * sz, 0.024, 0.24, 0.024)
  }
  lamp.loft(metal, x, [
    [0.432, 0.12, 0.12, z],
    [0.467, 0.141, 0.141, z],
    [0.509, 0.141, 0.141, z],
  ])
}

function smooth(t: number) {
  const s = Math.min(1, Math.max(0, t))
  return s * s * (3 - 2 * s)
}

export function kneel(elapsed: number) {
  return smooth(elapsed / 0.45) - smooth((elapsed - 1.58) / 0.42)
}

export function makeGear(hips: Joint, chest: Joint, head: Joint, arms: Arm[], legs: Leg[], tapered: boolean) {
  const hand = new Joint(arms[0].elbow, 0, -0.297, 0.007)
  const grip = new Joint(arms[1].elbow, 0, -0.297, 0.007)
  const lamp = new Joint(hips, -0.225, 0.035, 0.171)
  const tail = new Joint(chest, 0.296, 0.507, 0.163)
  const items: [string, () => void, string?][] = [
    ['boots', () => legs.forEach(schoolBoots)],
    ['gloves', () => arms.forEach(gloves)],
    ['leggings', () => legs.forEach(leggings)],
    ['sleeves', () => arms.forEach(sleeves)],
    ['cloak', () => mantle(chest, tail)],
    ['belt', () => belt(hips)],
    ['bracer', () => arms.forEach(bracer)],
    ['vest', () => vest(chest)],
    ['cap', () => cap(head)],
    ['shield', () => shield(grip)],
    ...armorPieces(chest, head, arms, legs, tapered),
    ['knife', () => knife(hand)],
    ['shears', () => shears(hand)],
    ['pickaxe', () => pickaxe(hand)],
    ['spear', () => spear(hand)],
    ['sword', () => sword(hand)],
    ['diploma', () => diploma(arms[0].elbow)],
    ['lantern', () => lantern(lamp)],
    ['axe', () => axe(hand, -0.289, 0.793, 0.007)],
  ]
  const worn = new Set<string>()
  const armor = new Set<string>()
  function set(ids: string[], redraw: boolean) {
    if (!redraw && items.every(([id]) => ids.includes(id) === worn.has(id))) return false
    worn.clear()
    armor.clear()
    for (const [id, , piece] of items) {
      if (!ids.includes(id)) continue
      worn.add(id)
      if (piece) armor.add(piece)
    }
    return true
  }
  function draw() {
    for (const [id, render] of items) if (worn.has(id)) render()
  }
  function update(time: number, stride: number, speed: number, swing?: Swing, attack?: number) {
    if (!worn.size && attack === undefined) return
    const { arm, elbow } = arms[0]
    const thrust = worn.has('spear')
    if (worn.has('shield')) {
      arms[1].arm.rotation.z += 0.119
      arms[1].arm.rotation.x = -0.068 + stride * 0.227
      arms[1].elbow.rotation.x = -1.146 - 0.104 * speed
      grip.rotation.set(1.06, 0.44, -0.17)
    }
    const blade = worn.has('sword') || worn.has('knife') || worn.has('shears')
    if (thrust || blade) {
      arm.rotation.x = 0.14 - 0.18 * stride
      arm.rotation.z -= 0.078
      elbow.rotation.x = -0.57 + 0.08 * stride
      hand.rotation.set((thrust ? 0.88 : 1.02) + 0.056 * stride, -0.13, 0.341, 'XZY')
    }
    const tool = worn.has('axe') || worn.has('pickaxe')
    if (tool) {
      arm.rotation.x = 0.04 - 0.29 * stride
      arm.rotation.z -= 0.063
      elbow.rotation.x = -0.48 + 0.13 * stride
      hand.rotation.set(2.55, -0.08, 0.35, 'XZY')
      if (swing && !swing.skinning) {
        const { elapsed, diagonal } = swing
        const strike = Math.max(0, Math.min(1, (elapsed - 0.36) / 0.19)) ** 2
        const raised = smooth(elapsed / 0.36) - strike
        const hit = strike - smooth((elapsed - 0.59) / 0.31)
        chest.rotation.x += -0.145 * raised + (diagonal ? 0.255 : 0.136) * hit
        chest.rotation.y += -0.29 * raised + 0.235 * hit
        head.rotation.x += 0.24 * raised - 0.074 * hit
        head.rotation.y += 0.234 * raised - 0.2 * hit
        arm.rotation.x -= 2.21 * raised + (diagonal ? 1.53 : 0.84) * hit
        elbow.rotation.x += 0.03 * raised + (diagonal ? 0.26 : -0.04) * hit
        hand.rotation.x += -0.34 * raised + (diagonal ? 0.21 : 0.25) * hit
        hand.rotation.y += 0.08 * (raised + hit)
        hand.rotation.z -= 0.27 * raised + 0.8 * hit
        arms[1].arm.rotation.x += -0.56 * raised + 0.44 * hit
        arms[1].elbow.rotation.x -= 0.64 * raised
      }
    }
    if (swing && worn.has('shears')) {
      const lean = smooth(swing.elapsed / .23)
      const cut = Math.sin(swing.elapsed * 15) * lean
      chest.rotation.x += .47 * lean
      chest.rotation.y += .21 * lean - .07 * cut
      head.rotation.x += .16 * lean
      arm.rotation.x -= .93 * lean + .09 * cut
      arm.rotation.z += .27 * lean
      elbow.rotation.x -= .12 * lean - .18 * cut
      hand.rotation.x += 1.28 * lean + .09 * cut
      arms[1].arm.rotation.x -= .69 * lean
    }
    if (swing?.skinning) {
      const { elapsed } = swing
      const low = kneel(elapsed)
      const cut = Math.sin((elapsed - 0.45) * 10) * low
      chest.rotation.x += 0.66 * low + 0.04 * cut
      chest.rotation.y += 0.22 * low - 0.09 * cut
      head.rotation.x += 0.24 * low
      arm.rotation.x -= 0.99 * low + 0.10 * cut
      arm.rotation.z += 0.31 * low
      elbow.rotation.x -= 0.21 * low - 0.14 * cut
      hand.rotation.x += ((tool ? 2.31 : 2.6) - hand.rotation.x) * low + 0.03 * cut
      hand.rotation.z -= 0.29 * low
      arms[1].arm.rotation.x -= 0.48 * low
      arms[1].elbow.rotation.x -= 0.22 * low
    }
    if (attack !== undefined) {
      const strike = smooth((attack - 0.29) / 0.21)
      const load = smooth(attack / 0.29) - strike
      const extension = strike - smooth((attack - 0.54) / 0.46)
      const cut = tool || blade
      const pose = (rest: number, ready: number, impact: number) =>
        rest + (ready - rest) * load + (impact - rest) * extension
      chest.rotation.x = pose(chest.rotation.x, -0.046, 0.209)
      chest.rotation.y = pose(chest.rotation.y, cut ? -0.53 : -0.24, cut ? 0.318 : 0.138)
      head.rotation.x += 0.084 * load - 0.112 * extension
      head.rotation.y += 0.193 * load - 0.112 * extension
      arm.rotation.x = pose(arm.rotation.x, cut ? -1.354 : 0.426, -1.267)
      arm.rotation.z = pose(arm.rotation.z, cut ? -0.542 : -0.188, 0.086)
      elbow.rotation.x = pose(elbow.rotation.x, cut ? -0.732 : -1.473, -0.436)
      hand.rotation.x = pose(hand.rotation.x, cut ? 2.143 : 2.29, thrust ? 3.236 : 3.424)
      hand.rotation.z = pose(hand.rotation.z, cut ? 0.297 : 0.176, 0)
      arms[1].arm.rotation.x += -0.26 * load + 0.21 * extension
    }
    if (worn.has('lantern')) arms[0].arm.rotation.z -= 0.184 + 0.131 * speed
    if (worn.has('diploma')) arms[0].elbow.rotation.x -= 0.577 - 0.191 * speed
    lamp.rotation.x = -0.091 + 0.161 * stride + 0.044 * Math.sin(time * 2.64)
    lamp.rotation.z = -0.081 + 0.145 * stride
    tail.rotation.x = speed * 0.336 + 0.17 * Math.sin(time * 2.55)
    tail.rotation.z = stride * 0.147
  }
  return { set, draw, update, armor }
}
