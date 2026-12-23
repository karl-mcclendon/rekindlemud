import type { Joint, Point } from './rig.ts'

const hide = 0x84402a
const binding = 0x452622
const stitch = 0xd9ae68
const patina = 0x694435
const copper = 0xba7251
const edge = 0xebba89

export function pickaxe(hand: Joint) {
  const x = -0.289
  hand.loft(0x96683e, x, [
    [0.49, 0.042, 0.046], [0.58, 0.033, 0.039], [1.23, 0.031, 0.04], [1.42, 0.04, 0.055],
  ])
  hand.loft(binding, x, [[0.55, 0.038, 0.044], [0.92, 0.035, 0.043]])
  hand.box(patina, x, 1.34, 0, 0.118, 0.137, 0.162)
  for (const side of [-1, 1]) {
    const section = (z: number, y: number, w: number, h: number): Point[] => [
      [x - w, y, z * side], [x, y + h, z * side],
      [x + w, y, z * side], [x, y - h, z * side],
    ]
    const socket = section(0.064, 1.34, 0.057, 0.064)
    const bend = section(0.207, 1.321, 0.039, 0.047)
    const bevel = section(0.302, 1.278, 0.025, 0.028)
    const tip = section(0.394, 1.206, side > 0 ? 0.004 : 0.054, 0.005)
    hand.strip(patina, socket, bend)
    hand.strip(0x955738, bend, bevel)
    hand.strip(copper, bevel, tip)
    hand.polygon(edge, tip)
  }
}

export function spear(hand: Joint) {
  const x = -0.289
  hand.loft(0xa26a36, x, [
    [0.177, 0.036, 0.04],
    [0.223, 0.042, 0.046],
    [0.725, 0.036, 0.038],
    [1.594, 0.041, 0.044],
    [1.801, 0.059, 0.061],
  ])
  hand.loft(0x5c3d29, x, [[0.63, 0.04, 0.042], [0.94, 0.043, 0.045]])
  for (const h of [0.624, 0.934, 1.698, 1.79]) {
    const r = h < 1 ? 0.046 : 0.065
    hand.loft(binding, x, [[h, r, r], [h + 0.036, r, r]])
  }
  hand.loft(0xd39959, x, [
    [1.825, 0.061, 0.06],
    [1.855, 0.082, 0.063],
    [2.004, 0.046, 0.036],
  ], 5)
  hand.loft(0x653823, x, [[1.991, 0.05, 0.04], [2.126, 0.003, 0.003]], 5)
}

export function shears(hand: Joint) {
  const x = -0.289
  for (const s of [-1, 1]) {
    hand.loft(patina, x, [
      [0.624, .018, .012], [0.642, .018, .012, .046 * s],
      [0.687, .018, .012, .058 * s], [0.913, .018, .012, .032 * s],
    ], 6)
    const spine: Point[] = [[x, .906, .047 * s], [x, .969, .071 * s], [x, 1.192, .079 * s]]
    const bevel: Point[] = [[x, .906, .021 * s], [x, .969, .018 * s], [x, 1.192, .079 * s]]
    for (const face of [-1, 1]) {
      const ridge: Point[] = [[x + .014 * face, .906, .035 * s], [x + .013 * face, .969, .033 * s], [x, 1.183, .076 * s]]
      hand.strip(copper, spine, ridge, false)
      hand.strip(edge, ridge, bevel, false)
    }
  }
}

export function knife(hand: Joint) {
  const x = -0.289
  hand.loft(0x805134, x, [
    [0.65, 0.048, 0.041], [0.69, 0.04, 0.037], [0.84, 0.042, 0.039], [0.905, 0.035, 0.036],
  ])
  hand.loft(patina, x, [[0.893, 0.044, 0.039], [0.93, 0.06, 0.043]])
  const spine: Point[] = [[x - 0.04, 0.93, 0], [x - 0.044, 1.09, 0], [x - 0.065, 1.21, 0]]
  const belly: Point[] = [[x + 0.064, 0.93, 0], [x + 0.061, 1.09, 0], [x + 0.022, 1.18, 0]]
  const tip: Point = [x - 0.078, 1.27, 0]
  for (const face of [-1, 1]) {
    const bevel: Point[] = [[x + 0.041, 0.93, face * 0.017], [x + 0.038, 1.09, face * 0.015], [x + 0.004, 1.17, face * 0.01]]
    hand.strip(copper, spine, bevel, false)
    hand.strip(edge, bevel, belly, false)
    hand.polygon(copper, [spine[2], bevel[2], tip])
    hand.polygon(edge, [bevel[2], belly[2], tip])
  }
}

export function sword(hand: Joint) {
  const x = -0.289
  hand.loft(binding, x, [[0.622, 0.034, 0.035], [0.93, 0.043, 0.041]])
  hand.gem(copper, x, 0.613, 0, 0.058, 0.064, 0.05)
  hand.loft(patina, x, [[0.64, 0.053, 0.054], [0.668, 0.05, 0.053]])
  hand.loft(copper, x, [[0.897, 0.058, 0.053], [0.946, 0.081, 0.066]])
  hand.box(patina, x, 0.953, 0, 0.394, 0.058, 0.072)
  hand.box(copper, x, 0.977, 0, 0.365, 0.025, 0.083)
  const tip: Point = [x, 1.836, 0]
  for (const side of [-1, 1]) {
    hand.box(patina, x + side * 0.192, 0.967, 0, 0.072, 0.075, 0.08, side * 0.409)
    hand.gem(stitch, x, 0.954, side * 0.057, 0.038, 0.041, 0.016)
    for (const face of [-1, 1]) {
      const ridge: Point[] = [[x, 0.99, face * 0.031], [x, 1.679, face * 0.025]]
      const bevel: Point[] = [[x + side * 0.051, 0.99, face * 0.015], [x + side * 0.034, 1.66, face * 0.012]]
      const blade: Point[] = [[x + side * 0.074, 0.99, 0], [x + side * 0.053, 1.669, 0]]
      hand.strip(copper, ridge, bevel, false)
      hand.strip(edge, bevel, blade, false)
      hand.polygon(copper, [ridge[1], bevel[1], tip])
      hand.polygon(edge, [bevel[1], blade[1], tip])
    }
  }
}

export function armor(chest: Joint, arms: { arm: Joint; side: number }[]) {
  chest.loft(binding, 0, [
    [0.989, 0.266, 0.223], [1.229, 0.288, 0.233], [1.4, 0.304, 0.198],
  ], 10)
  for (const y of [1.011, 1.098, 1.185]) {
    chest.loft(hide, 0, [[y, 0.297, 0.249], [y + 0.077, 0.28, 0.237]], 10)
  }
  chest.loft(0xa65830, 0, [[1.266, 0.312, 0.255], [1.341, 0.319, 0.232], [1.397, 0.293, 0.173]], 10)
  for (const { arm, side } of arms) {
    const x = side * 0.3
    arm.loft(binding, x, [
      [1.202, 0.153, 0.165], [1.345, 0.154, 0.171], [1.452, 0.091, 0.112, 0, -side * 0.055],
    ])
    arm.loft(0x944627, x, [
      [1.246, 0.162, 0.178], [1.35, 0.162, 0.179], [1.46, 0.084, 0.095, 0, -side * 0.061],
    ])
    arm.loft(0xc2783d, x, [[1.246, 0.164, 0.18], [1.271, 0.165, 0.181]])
    arm.gem(stitch, x + side * 0.062, 1.317, 0.159, 0.021)
    chest.box(binding, 0.118 * side, 1.152, 0.212, 0.038, 0.305, 0.023, -0.185 * side)
    for (let i = 0; i < 4; i++) {
      chest.box(stitch, (0.099 + 0.013 * i) * side, 1.045 + 0.07 * i, 0.227, 0.026, 0.012, 0.009)
    }
  }
}

export function shield(grip: Joint) {
  const point = (x: number, y: number, z: number): Point => [0.351 + x, 0.793 + y, 0.135 + z]
  const ring = (r: number, z: number) => Array.from({ length: 16 }, (_, i) => {
    const a = i * Math.PI / 8
    return point(r * Math.sin(a), r * Math.cos(a), z)
  })
  const back = ring(0.384, -0.047)
  const rim = ring(0.399, 0.037)
  const face = ring(0.36, 0.057)
  grip.polygon(0x684329, back)
  grip.strip(binding, back, rim)
  grip.strip(hide, rim, face)
  grip.strip(0xc28549, face, ring(0.348, 0.048))
  grip.polygon(0x483328, ring(0.35, 0.045))
  const woods = [0x925631, 0xb17238, 0x93562e, 0x9d6032, 0x805034]
  for (const [i, wood] of woods.entries()) {
    const x = (i - 2) * 0.14
    const end = (side: number) => [x - 0.067, x, x + 0.067].map(u => point(u, side * Math.sqrt(0.348 ** 2 - u * u), 0.048))
    grip.polygon(wood, [...end(1), ...end(-1).reverse()])
  }
  for (const side of [-1, 1]) {
    grip.box(binding, 0.351, 0.793 + side * 0.202, 0.185, 0.573, 0.043, 0.012)
    for (const x of [0.126, 0.576]) grip.gem(stitch, x, 0.793 + side * 0.202, 0.193, 0.019)
  }
  grip.box(binding, 0.289, 0.793, 0.05, 0.046, 0.182, 0.1)
  grip.polygon(binding, ring(0.135, 0.066))
  grip.strip(0xbd8349, ring(0.111, 0.067), ring(0.084, 0.117))
  grip.polygon(hide, ring(0.084, 0.117))
}
