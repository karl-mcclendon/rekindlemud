import { TAU, tint } from './geometry.ts'
import type { Shapes, Point } from './geometry.ts'
import { ashlar } from './hall-craft.ts'
import { emblem } from './carving.ts'

const sides = [-1, 1]
const granite = 0x817b6e,
  weathered = 0x988d79,
  recess = 0x534e46

function sentinel(g: Shapes) {
  const contour = [
    [0.075, 0.018, 0.168, 0.154],
    [0.168, 0.258, 0.274, 0.224],
    [0.322, 0.608, 0.315, 0.195],
    [0.318, 0.743, 0.243, 0.135],
    [0.192, 0.894, 0.161, 0.174],
    [0.217, 1.059, 0.198, 0.237],
    [0.182, 1.159, 0.151, 0.217],
    [0.104, 1.201, 0.093, 0.199],
  ]
  const point = (j: number, i: number): Point => {
    const [w, h, d, z] = contour[j]
    const a = ((i + 0.5) * TAU) / 8
    return [w * Math.cos(a), h, z + d * Math.sin(a)]
  }
  for (let j = 1; j < contour.length; j++) {
    for (let i = 0; i < 8; i++) {
      g.face([point(j - 1, i), point(j - 1, i + 1), point(j, i + 1), point(j, i)], tint(weathered, 0.066))
    }
  }
  g.face(
    Array.from({ length: 8 }, (_, i) => point(7, i)),
    weathered
  )
  for (const s of sides) {
    const face = (col: number, ...pts: Point[]) =>
      g.face(
        pts.map(([u, v, w]) => [s * u, v, w]),
        col
      )
    face(granite, [0.219, 0.578, 0.353], [0.104, 0.171, -0.336], [0.135, 0.134, -0.477], [0.283, 0.613, -0.043])
    for (let i = 0; i < 3; i++) {
      const y = 0.303 + i * 0.131,
        z = -0.328 + i * 0.1
      face(0x726c61, [0.327, y + 0.181, z + 0.351], [0.286, y + 0.26, z + 0.113], [0.14, y - 0.12, z - 0.066])
      face(weathered, [0.327, y + 0.181, z + 0.351], [0.14, y - 0.12, z - 0.066], [0.247, y + 0.018, z + 0.219])
    }
    face(weathered, [0.271, 0.793, 0.204], [0.337, 0.629, 0.196], [0.296, 0.697, -0.073])
    face(granite, [0.271, 0.793, 0.204], [0.296, 0.697, -0.073], [0.172, 0.843, 0.014])
    face(0x655d50, [0, 1.084, 0.393], [0.104, 1.017, 0.372], [0, 0.934, 0.588])
    face(recess, [0.104, 1.017, 0.372], [0, 0.875, 0.49], [0, 0.934, 0.588])
    face(0x514936, [0.158, 1.055, 0.334], [0.204, 1.076, 0.254], [0.179, 1.01, 0.286])
    face(weathered, [0.205, 1.079, 0.261], [0.123, 1.134, 0.351], [0.136, 1.062, 0.401])
    g.box(s * 0.124, 0.049, 0.19, 0.156, 0.106, 0.309, granite)
  }
  g.box(0, 0.164, -0.214, 0.256, 0.118, 0.632, granite, 0, -0.398)
}

export function stonePier(g: Shapes, high: boolean) {
  ashlar(g, 0, -0.93, 0, 1.147, 1.196, 1.092, granite, 0.134, 0.081)
  ashlar(g, 0, 0.267, 0, 1.013, 0.18, 1.019, weathered, 0.067, 0.036)
  const h = high ? 1.336 : 0.762
  ashlar(g, 0, 0.447, 0, 0.931, h, 0.897, granite, 0.077, 0.068)
  for (let i = 0; i < 4; i++) {
    g.local(0, 0.447, 0, (i * TAU) / 4, () => {
      g.box(0, h * 0.509, 0.432, 0.604, h - 0.215, 0.062, recess)
      g.box(0, h * 0.513, 0.467, 0.526, h - 0.302, 0.024, 0x716b60)
      g.local(0, h * 0.605, 0.482, 0, () => emblem(g, 0.267, [0x928674, 0xb2a38a]))
      if (high) {
        for (const s of sides) {
          g.beam([s * 0.198, 0.297, 0.487], [0, 0.227, 0.487], 0.034, weathered)
          g.beam([s * 0.198, 0.408, 0.487], [0, 0.335, 0.487], 0.034, weathered)
        }
      }
    })
  }
  ashlar(g, 0, h + 0.447, 0, 0.996, 0.132, 0.99, 0x706a60, 0.051)
  ashlar(g, 0, h + 0.579, 0, 1.091, 0.204, 1.091, weathered, 0.107, 0.027)
  if (high) {
    ashlar(g, 0, h + 0.782, 0, 0.847, 0.16, 0.833, granite, 0.091, 0.093)
    g.local(0, h + 0.94, -0.103, 0, () => sentinel(g))
  } else {
    ashlar(g, 0, h + 0.782, 0, 0.775, 0.167, 0.794, granite, 0.064, 0.161)
  }
}
