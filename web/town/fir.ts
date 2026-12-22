import type { boughs } from './boughs.ts'
import type { Shapes, Point } from './geometry.ts'

export const firShade = [0x192f31, 0x203e37, 0x1e3135, 0x2a4036]
export const firLight = [0x4b6541, 0x435d46, 0x627442, 0x3b6053]

export function firBranch(
  root: Point, angle: number, length: number, drop: number, extent: number,
  rand: () => number, face: (points: Point[], layer: number) => void
) {
  const dx = Math.cos(angle),
    dz = Math.sin(angle)
  const point = (t: number, w = 0, h = 0): Point => [
    root[0] + length * (dx * t - dz * w - 0.136 * t),
    root[1] - drop * (0.9 * t + h),
    root[2] + length * (dz * t + dx * w + 0.186 * t),
  ]
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const t = k * 0.28
      const w = s * extent * (1.17 - t) * (0.78 + rand() * 0.54)
      const end = point(t + 0.47, w, 0.21 + rand() * 0.23)
      const fold = point(t + 0.16, w * 0.72, 0.06)
      const ridge = point(t + 0.41)
      face([point(t), ridge, fold], k === 2 ? 1 : 0)
      face([fold, ridge, end], 0)
    }
  }
}

export function fir(g: Shapes, needles: ReturnType<typeof boughs>, x: number, y: number, z: number, height: number) {
  let seed = Math.round(x * 45876 + z * 9678)
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const lean = height * (0.049 + rand() * 0.073)
  const trunk = (u: number): Point => [x - u * u * lean, y + height * u, z + u * u * lean * 0.66]
  for (let i = 0; i < 9; i++) g.beam(trunk(i / 9), trunk((i + 1) / 9), height * (0.027 - 0.00294 * i), 0x312820)
  const levels = Math.floor(7 + height * 0.67)
  for (let j = 0; j < levels; j++) {
    const u = j / levels
    const root = trunk(0.984 - 0.684 * u + rand() * 0.024)
    const count = 5 + Math.floor(rand() * 3)
    for (let i = 0; i < count; i++) {
      if (rand() < 0.102 + u * 0.093) continue
      const a = (2 * Math.PI * i) / count + j * 2.4 + rand() * 0.49
      const length = height * (0.031 + 0.214 * Math.pow(u, 0.81)) * (0.78 + 0.54 * rand())
      const drop = length * (0.334 + rand() * 0.37) + height * 0.018
      const extent = 0.205 + rand() * 0.099
      const pine = firShade[Math.floor(rand() * firShade.length)]
      const tip = firLight[Math.floor(rand() * firLight.length)]
      firBranch(root, a, length, drop, extent, rand, (points, layer) => needles.face(root, points, layer ? tip : pine))
    }
  }
}
