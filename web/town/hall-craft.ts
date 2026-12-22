import { tint, type Point, type Shapes } from './geometry.ts'

export const iron = 0x27272b
export const bronze = 0x9a6840
export const tar = 0x302e2e
export const oak = 0x493c35
export const granite = 0x646264
const sides = [-1, 1]

export function ashlar(
  g: Shapes, x: number, y: number, z: number, w: number, h: number, d: number,
  color: number, cut = 0.095, batter = 0
) {
  const ring = (v: number, a: number, c: number): Point[] => {
    const l = x - w / 2 + a * 0.38
    const r = x + w / 2 - a * 0.38
    const front = z + d / 2 - a
    const back = z - d / 2
    return [
      [l, v, back], [l, v, front - c], [l + c, v, front], [r - c * 0.7, v, front],
      [r, v, front - c * 0.86], [r, v, back],
    ]
  }
  const bevel = Math.min(h * 0.31, cut * 0.49)
  const foot = ring(y, 0, cut * 0.74)
  const shoulder = ring(y + h - bevel, batter, cut * 1.23)
  const cap = ring(y + h, batter + bevel, cut)
  const stone = tint(color, 0.142)
  g.face(cap, stone)
  for (let i = 0; i < foot.length; i++) {
    const j = (i + 1) % foot.length
    g.face([foot[i], foot[j], shoulder[j], shoulder[i]], stone)
    g.face([shoulder[i], shoulder[j], cap[j], cap[i]], stone)
  }
}

export function wings(g: Shapes, x: number, y: number, z: number, size: number) {
  for (const k of sides) {
    const p = (u: number, v: number, a = 0): Point => [x + k * u * size, y + v * size, z + a * size]
    for (let i = 0; i < 3; i++) {
      const u = 1.98 - i * 0.29
      const v = 0.55 - i * 0.29
      const root = p(0.31 - i * 0.043, 0.092 - i * 0.211)
      const tip = p(u, v)
      const feather = p(u - 0.41, v - 0.258)
      const end = p(0.27 - i * 0.044, -0.074 - i * 0.21)
      const ridge = p(0.61, 0.059 - i * 0.213, 0.048)
      g.face([root, tip, ridge], i === 0 ? 0xd2a96d : 0xa67a4e)
      g.face([ridge, tip, feather, end], i === 0 ? 0x91613c : 0x855b37)
      g.face([end, root, ridge], bronze)
    }
    g.face([p(0, 0.55), p(0.223, 0.095), p(0, 0.03, 0.122)], k > 0 ? 0xe5c88e : 0xb7804b)
    g.face([p(0.223, 0.095), p(0, -0.718), p(0, 0.03, 0.122)], k > 0 ? 0xbc8448 : 0x8b592f)
  }
}
