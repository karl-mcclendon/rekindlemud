import { ashlar } from './hall-craft.ts'
import { brass, cedar, iron, timber } from './furnishings.ts'
import { rand, tint, type Point, type Shapes } from './geometry.ts'
import { chimney } from './houses.ts'

const sides = [-1, 1]
const basalt = 0x524c48
const rim = 0x817465

export function furnace(g: Shapes, outside: boolean) {
  const depth = outside ? 1.08 : 0.83
  const height = outside ? chimney('forge')!.y : 3.1
  for (let i = 0; i < 3; i++) {
    for (const s of sides) ashlar(g, s * 0.514, i * 0.275, depth / 2, 1.023, 0.272, depth, basalt, 0.063)
  }
  ashlar(g, 0, 0.82, depth * 0.57, 2.18, 0.14, depth * 1.14, rim, 0.066)
  g.box(0, 1.58, 0.09, 1.87, 1.34, 0.23, 0x191619)
  for (const s of sides) {
    for (let j = 0; j < 4; j++)
      ashlar(g, s * 0.875, 0.95 + j * 0.277, 0.42, 0.351, 0.281, 0.89, j % 2 ? basalt : rim, 0.06)
    g.box(s * 0.694, 1.307, 0.493, 0.025, 0.668, 0.577, 0x542823)
  }
  for (let j = 0; j < 9; j++) {
    const angle = (j - 4) * 0.318
    const x = 0.882 * Math.sin(angle)
    const y = 1.71 + 0.793 * Math.cos(angle)
    g.box(x, y, 0.538, 0.31, j === 4 ? 0.49 : 0.364, 0.888, j === 4 ? rim : basalt, 0, 0, -angle)
  }
  g.box(0, 1.96, 0.31, 1.5, 0.995, 0.31, 0x241816)
  g.box(0, 0.985, depth - 0.164, 1.342, 0.06, 0.338, 0x8a2910)
  for (let i = 0; i < 23; i++) {
    const x = (i % 8 - 3.5) * 0.167 + rand(-0.038, 0.038)
    const z = depth - Math.floor(i / 8) * 0.172 + rand(-0.05, 0.025)
    g.rock(x, 1.003, z, 0.117, rand(0.056, 0.114), 0.105, tint(i % 3 ? 0x2e2424 : 0x6e2e18, 0.38))
  }
  g.flame('forge', 0, 1.013, depth - 0.157)
  g.box(0, 1.027, depth + 0.071, 1.56, 0.083, 0.081, iron)
  g.box(0.12, 1.092, depth - 0.135, 1.15, 0.056, 0.069, 0x50302a, 0.22)
  for (let i = 0; i < 4; i++)
    ashlar(g, 0, 2.55 + i * 0.137, 0.3, 2.24 - 0.193 * i, 0.139, 1.42 - i * 0.078, basalt, 0.068, 0.077)
  if (!outside) return
  const rows = 15
  const course = (height - 3.08) / rows
  for (let j = 0; j < rows; j++) {
    const count = 1 + (j % 2)
    for (let i = 0; i < count; i++)
      ashlar(
        g,
        ((i + 0.5) / count - 0.5) * 1.46,
        3.08 + j * course,
        0,
        1.46 / count - 0.008,
        course,
        1.37,
        j > 11 ? 0x463f3b : 0x746356,
        0.046
      )
  }
  for (const y of [3.31, 5.98, height - 0.63]) g.box(0, y, 0, 1.521, 0.135, 1.434, iron)
  for (const s of sides) {
    ashlar(g, 0, height - 0.28, s * 0.633, 1.798, 0.282, 0.384, rim, 0.07)
    ashlar(g, s * 0.71, height - 0.28, 0, 0.384, 0.282, 0.947, rim, 0.07)
  }
  g.box(0, height - 0.165, 0, 1.122, 0.04, 0.969, 0x1d1a19)
}

export function toolRack(g: Shapes) {
  for (const s of sides) {
    g.box(s * 0.974, 1.139, 0, 0.143, 2.276, 0.178, timber)
    g.box(0, 1.66 + s * 0.377, 0, 2.18, 0.146, 0.228, cedar)
    g.box(s * 0.964, 1.67, 0.106, 0.18, 0.938, 0.088, iron)
    for (const y of [1.309, 2.032]) g.box(s * 0.964, y, 0.155, 0.056, 0.056, 0.021, brass)
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.342
    g.box(x, 1.879, 0.184, 0.054, 0.081, 0.296, iron)
    if (i < 0) {
      g.beam([x, 1.082, 0.236], [x, 2.014, 0.187], 0.066, cedar)
      g.box(x, 1.978, 0.186, 0.286, 0.146, 0.157, 0x757576)
    } else {
      for (const s of sides) {
        const joint: Point = [x, 1.481, 0.203]
        g.beam([x + s * 0.081, 1.952, 0.182], joint, 0.037, iron)
        g.beam(joint, [x - s * 0.064, 1.304, 0.245], 0.048, iron)
      }
      g.box(x, 1.48, 0.225, 0.083, 0.083, 0.037, brass)
    }
  }
  g.box(0, 0.377, 0.328, 2.146, 0.734, 0.615, 0x513627)
  g.box(0, 0.791, 0.339, 2.248, 0.137, 0.72, cedar)
  for (let i = 0; i < 5; i++)
    g.box(-0.417, 0.91 + i * 0.085, 0.31, 1.07 - i * 0.063, 0.081, 0.108, tint(0x6e7275), 0.018 * i)
  g.box(0.661, 0.929, 0.327, 0.104, 0.122, 0.629, timber, 0.44)
  g.box(0.736, 1.013, 0.511, 0.428, 0.197, 0.179, iron, 0.44)
}
