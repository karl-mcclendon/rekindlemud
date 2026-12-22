import { hairColors } from '../clothing.ts'
import type { Appearance } from '../protocol'
import { Joint, shade, type Point } from './rig.ts'

function hood(head: Joint, dye: number) {
  const mirror = (side: Point[]): Point[] => [
    ...side,
    ...side
      .slice(1, -1)
      .reverse()
      .map(([x, y, z]): Point => [-x, y, z]),
  ]
  const opening = mirror([
    [0, 1.862, 0.267],
    [0.118, 1.83, 0.249],
    [0.176, 1.77, 0.208],
    [0.186, 1.67, 0.165],
    [0.182, 1.56, 0.181],
    [0.116, 1.49, 0.22],
    [0, 1.464, 0.24],
  ])
  const edge = mirror([
    [0, 1.92, 0.297],
    [0.153, 1.869, 0.28],
    [0.211, 1.788, 0.225],
    [0.217, 1.66, 0.194],
    [0.229, 1.54, 0.202],
    [0.13, 1.46, 0.249],
    [0, 1.419, 0.271],
  ])
  const crown = mirror([
    [0, 2.012, -0.03],
    [0.157, 1.97, -0.021],
    [0.23, 1.888, -0.021],
    [0.257, 1.75, -0.034],
    [0.247, 1.527, -0.016],
    [0.169, 1.459, 0.012],
    [0, 1.409, 0.038],
  ])
  const back = mirror([
    [0, 1.951, -0.219],
    [0.132, 1.916, -0.206],
    [0.188, 1.84, -0.187],
    [0.2, 1.73, -0.192],
    [0.185, 1.531, -0.18],
    [0.113, 1.454, -0.121],
    [0, 1.419, -0.113],
  ])
  head.strip(
    shade(dye, 0.24),
    opening,
    opening.map(([x, y]): Point => [x * 0.76, y, 0.008])
  )
  head.strip(shade(dye, 0.74), opening, edge)
  const hem = edge.map(([x, y, z], i): Point => [
    x * 0.94 + crown[i][0] * 0.06,
    y * 0.94 + crown[i][1] * 0.06,
    z - 0.018,
  ])
  head.strip(shade(dye, 1.26), edge, hem)
  head.strip(dye, hem, crown)
  head.strip(shade(dye, 0.88), crown, back)
  for (let i = 0; i < back.length; i++)
    head.polygon(dye, [back[i], back[(i + 1) % back.length], [0.025, 1.713, -0.325]])
}

export const styles = ['Cropped', 'Braided', 'Shaved', 'Topknot', 'Loose', 'Curls', 'Crest'] as const
export const facialStyles = ['None', 'Moustache', 'Beard', 'Goatee', 'Chops', 'Forked'] as const

function hair(head: Joint, color: number, style: typeof styles[number]) {
  if (style === 'Shaved') return
  const light = shade(color, 1.48)
  const dark = shade(color, 0.72)
  if (style === 'Crest') {
    head.loft(color, 0, [
      [1.56, 0.035, 0.045, -0.101],
      [1.72, 0.074, 0.089, -0.137],
      [1.816, 0.092, 0.229, 0.003],
      [1.95, 0.088, 0.223, -0.016],
      [2.024, 0.056, 0.165, -0.034],
    ])
    head.gem(light, -0.012, 1.971, 0.089, 0.077, 0.083, 0.126, -0.24)
    head.gem(color, 0, 1.844, -0.171, 0.084, 0.137, 0.117)
    return
  }
  head.loft(
    color,
    0,
    [
      [1.795, 0.188, 0.196, 0.033],
      [1.893, 0.182, 0.175, 0.021],
      [1.94, 0.106, 0.115, 0.027],
    ],
    10
  )
  head.gem(color, 0, 1.753, -0.047, 0.239, 0.246, 0.207)
  for (const s of [-1, 1]) {
    head.gem(color, 0.156 * s, 1.774, 0.088, 0.073, 0.152, 0.142, 0.12 * s)
    head.gem(light, 0.168 * s, 1.792, 0.149, 0.044, 0.125, 0.078, 0.224 * s)
  }
  if (style === 'Topknot') {
    head.gem(color, 0, 1.901, -0.029, 0.19, 0.079, 0.196)
    for (const s of [-1, 1]) {
      head.gem(color, s * 0.084, 1.875, 0.102, 0.12, 0.089, 0.124, -0.58 * s)
      head.gem(light, s * 0.132, 1.851, 0.065, 0.057, 0.099, 0.152, 0.51 * s)
    }
    head.loft(0x80512e, 0, [[1.941, 0.096, 0.101, -0.068], [1.983, 0.076, 0.081, -0.077]])
    head.loft(color, 0, [
      [1.972, 0.081, 0.083, -0.077],
      [2.017, 0.117, 0.114, -0.082],
      [2.094, 0.089, 0.074, -0.1],
      [2.11, 0.036, 0.052, -0.11],
    ])
    head.gem(light, -0.019, 2.036, -0.01, 0.095, 0.051, 0.05, -0.45)
    return
  }
  if (style === 'Curls') {
    for (let i = 0; i < 11; i++) {
      const a = i * 2 * Math.PI / 11
      const y = 1.775 + 0.114 * Math.cos(a) + 0.025 * Math.sin(3 * a)
      head.gem(i % 3 ? color : dark, Math.sin(a) * 0.17, y, Math.cos(a) * 0.17, 0.112, 0.115, 0.119, a)
      head.gem(i % 2 ? light : color, Math.sin(a + 0.24) * 0.109, 1.924 + 0.022 * Math.sin(2 * a),
        Math.cos(a + 0.24) * 0.123, 0.105, 0.101, 0.108, -a)
    }
    head.gem(color, 0.027, 1.959, 0, 0.146, 0.094, 0.143)
    return
  }
  if (style === 'Cropped') {
    head.gem(color, 0.052, 1.875, 0.153, 0.176, 0.123, 0.121, 0.311)
    head.gem(light, -0.031, 1.895, 0.16, 0.148, 0.087, 0.094, 0.499)
    head.gem(color, -0.115, 1.83, 0.193, 0.092, 0.041, 0.062, 0.85)
    return
  }
  for (const s of [-1, 1]) {
    head.gem(color, 0.085 * s, 1.871, 0.143, 0.143, 0.086, 0.09, -0.571 * s)
    head.gem(light, 0.093 * s, 1.886, 0.167, 0.126, 0.061, 0.075, -0.487 * s)
    head.gem(color, 0.149 * s, 1.596, -0.064, 0.09, 0.179, 0.125, 0.046 * s)
  }
  if (style === 'Loose') {
    head.loft(dark, 0, [
      [1.28, 0.193, 0.06, -0.214],
      [1.46, 0.257, 0.111, -0.163],
      [1.76, 0.211, 0.135, -0.128],
    ], 10)
    for (const s of [-1, 1]) {
      head.loft(color, 0.19 * s, [
        [1.315 + s * 0.038, 0.005, 0.011, 0.282, 0.044 * s],
        [1.396, 0.056, 0.049, 0.253, 0.026 * s],
        [1.495, 0.069, 0.089, 0.166, 0.011 * s],
        [1.672, 0.065, 0.123, 0.07],
        [1.831, 0.063, 0.097, 0.076, -0.037 * s],
      ])
      head.loft(light, 0.153 * s, [
        [1.366, 0.005, 0.009, 0.293, 0.043 * s],
        [1.453, 0.025, 0.042, 0.253, 0.013 * s],
        [1.582, 0.037, 0.054, 0.18],
        [1.79, 0.026, 0.04, 0.113, 0.019 * s],
      ], 6)
      head.gem(color, s * 0.208, 1.555, -0.072, 0.085, 0.237, 0.173, 0.11 * s)
    }
    return
  }
  for (let i = 0; i < 8; i++) {
    const s = i % 2 ? -1 : 1
    head.gem(
      i % 2 ? color : light,
      -0.185 + 0.018 * s,
      1.581 - 0.054 * i,
      0.103 + Math.min(0.154, i * 0.054),
      0.078 - i * 0.004,
      0.085 - i * 0.003,
      0.076,
      s * 0.52
    )
  }
  head.gem(0xad8047, -0.184, 1.176, 0.26, 0.068, 0.039, 0.064)
  head.gem(color, -0.183, 1.113, 0.267, 0.051, 0.078, 0.043)
}

function beard(head: Joint, color: number, style: typeof facialStyles[number] = 'Beard') {
  const edge = shade(color, 1.48)
  if (style === 'Chops') {
    for (const s of [-1, 1]) {
      head.loft(color, s * 0.136, [
        [1.513, 0.041, 0.026, 0.128, -s * 0.032],
        [1.555, 0.063, 0.07, 0.123, -s * 0.011],
        [1.62, 0.042, 0.052, 0.096, s * 0.016],
        [1.693, 0.022, 0.029, 0.072, s * 0.031],
      ])
      head.gem(edge, 0.119 * s, 1.566, 0.165, 0.025, 0.064, 0.028, -0.61 * s)
    }
    return
  }
  if (style === 'Goatee') {
    head.loft(color, 0, [
      [1.39, 0.01, 0.015, 0.275],
      [1.45, 0.05, 0.041, 0.228],
      [1.49, 0.064, 0.052, 0.197],
      [1.536, 0.073, 0.044, 0.178],
      [1.558, 0.03, 0.019, 0.202],
    ])
    head.gem(edge, -0.019, 1.495, 0.237, 0.024, 0.056, 0.021, -0.19)
    return
  }
  if (style === 'Moustache') {
    for (const s of [-1, 1]) {
      head.gem(color, 0.046 * s, 1.6, 0.212, 0.062, 0.023, 0.023, -0.3 * s)
      head.gem(shade(color, 0.72), 0.084 * s, 1.576, 0.2, 0.017, 0.04, 0.016, 0.36 * s)
    }
    return
  }
  head.loft(
    color,
    0,
    [
      [1.406, 0.056, 0.061, 0.147],
      [1.463, 0.124, 0.105, 0.109],
      [1.541, 0.155, 0.132, 0.089],
      [1.563, 0.165, 0.143, 0.069],
    ],
    10
  )
  for (const s of [-1, 1]) {
    head.gem(color, 0.131 * s, 1.58, 0.126, 0.055, 0.128, 0.065, -0.366 * s)
    head.gem(edge, 0.069 * s, 1.594, 0.213, 0.092, 0.034, 0.035, -0.36 * s)
    if (style === 'Forked') {
      head.loft(color, s * 0.054, [
        [1.307, 0.013, 0.017, 0.323, s * 0.005],
        [1.356, 0.034, 0.031, 0.311, s * 0.008],
        [1.407, 0.056, 0.054, 0.267, s * 0.005],
        [1.471, 0.07, 0.061, 0.216],
        [1.548, 0.069, 0.059, 0.151],
      ])
      head.gem(edge, s * 0.079, 1.467, 0.249, 0.036, 0.059, 0.041, -s * 0.37)
      head.loft(0xa97f49, s * 0.062, [[1.346, 0.037, 0.037, 0.312], [1.37, 0.045, 0.045, 0.3]])
    }
  }
}

function spectacles(head: Joint, style: number) {
  const metal = style === 1 ? 0x433e38 : 0xb6955f
  const sides = style === 1 ? 8 : 12
  for (const s of [-1, 1]) {
    const rim = (r: number, z: number) => Array.from({ length: sides }, (_, i): Point => {
      const angle = (i + 0.5) * Math.PI * 2 / sides
      const x = r * Math.cos(angle)
      return [s * (0.075 + x), 1.694 + r * Math.sin(angle) * (style === 1 ? 0.79 : 0.94), z - 0.21 * x]
    })
    head.strip(metal, rim(0.062, 0.247), rim(0.053, 0.247))
    head.strip(shade(metal, 0.59), rim(0.062, 0.247), rim(0.062, 0.235))
    head.strip(shade(metal, 0.67), rim(0.053, 0.247), rim(0.053, 0.235))
    head.box(metal, s * 0.144, 1.708, 0.225, 0.033, 0.012, 0.014)
    const arm = (x: number, z: number): Point[] => [
      [s * x, 1.715, z], [s * x, 1.702, z], [s * (x + 0.01), 1.702, z], [s * (x + 0.01), 1.715, z],
    ]
    head.strip(metal, arm(0.15, 0.228), arm(0.189, 0.02))
  }
  head.box(metal, 0, 1.705, 0.252, 0.045, 0.01, 0.014)
}

function face(head: Joint, eyes: Joint, skin: number, brow: number, tapered: boolean) {
  const ring = (y: number, width: number, front: number, cheek: number, temple: number, back: number): Point[] => {
    const half: Point[] = [
      [0, y, front], [width * 0.34, y, front - 0.008], [width * 0.74, y, cheek],
      [width, y, temple], [width * 0.865, y, (temple + back * 2) / 3], [width * 0.5, y, back + 0.018], [0, y, back],
    ]
    return [...half, ...half.slice(1, -1).reverse().map(([x, y, z]): Point => [-x, y, z])]
  }
  const planes = [
    ring(tapered ? 1.512 : 1.486, tapered ? 0.051 : 0.087, 0.17, 0.14, 0.092, 0.018),
    ring(1.54, tapered ? 0.097 : 0.142, 0.195, 0.141, 0.036, -0.065),
    ring(1.583, tapered ? 0.126 : 0.164, 0.207, 0.15, 0.028, -0.091),
    ring(1.649, tapered ? 0.164 : 0.177, 0.213, tapered ? 0.18 : 0.166, 0.046, -0.136),
    ring(1.701, 0.169, 0.203, 0.155, 0.038, -0.151),
    ring(1.745, 0.175, tapered ? 0.214 : 0.229, 0.17, 0.035, -0.151),
    ring(1.809, 0.173, 0.206, 0.157, 0.033, -0.14),
    ring(1.876, 0.139, 0.166, 0.135, 0.035, -0.112),
    ring(1.919, 0.071, 0.111, 0.088, 0.031, -0.044),
  ]
  head.polygon(skin, planes[0].slice().reverse())
  for (let i = 1; i < planes.length; i++) head.strip(skin, planes[i - 1], planes[i])
  head.polygon(skin, planes.at(-1)!)
  const tip = tapered ? 1.651 : 1.638
  const ridge: Point[] = [
    [0, 1.748, tapered ? 0.215 : 0.23], [0, 1.693, 0.231], [0, tip, tapered ? 0.25 : 0.264], [0, tip - 0.021, 0.22],
  ]
  for (const s of [-1, 1]) {
    head.strip(skin, ridge, [
      [0.037 * s, 1.748, 0.196], [0.021 * s, 1.693, 0.198],
      [(tapered ? 0.026 : 0.034) * s, tip - 0.006, 0.217], [0.032 * s, tip - 0.022, 0.199],
    ], false)
    head.gem(skin, 0.174 * s, 1.65, 0.024, 0.046, 0.073, 0.047, -0.176 * s)
    head.gem(shade(skin, 0.56), 0.175 * s, 1.654, 0.047, 0.031, 0.051, 0.029)
    const y = tapered ? 1.751 : 1.735
    const z = tapered ? 0.215 : 0.227
    head.polygon(brow, [
      [0.036 * s, y, z], [0.094 * s, y + 0.016, z - 0.023], [0.135 * s, y + 0.006, 0.165],
      [0.092 * s, y + (tapered ? 0.001 : -0.009), z - 0.018], [0.041 * s, y - (tapered ? 0.012 : 0.02), z],
    ])
    eyes.polygon(shade(skin, 0.67), [
      [0.033 * s, 1.69, 0.207], [0.071 * s, 1.711, 0.202], [0.109 * s, 1.701, 0.184], [0.073 * s, 1.682, 0.202],
    ])
    eyes.gem(0x281f1d, 0.071 * s, 1.696, 0.204, 0.021, 0.014, 0.009)
    eyes.gem(0xf1ddc2, 0.071 * s - 0.003, 1.7, 0.212, 0.003)
    const corner: Point = [(tapered ? 0.048 : 0.053) * s, 1.583, 0.2]
    const center: Point = [0, 1.58, 0.216]
    head.polygon(shade(skin, 0.46), [corner, [0.021 * s, 1.587, 0.211], [0, 1.585, 0.213], center])
    head.polygon(shade(skin, 0.69), [corner, center, [0, tapered ? 1.566 : 1.572, 0.207]])
  }
}

export function makeHead(chest: Joint, skin: number, dye: number, look: Appearance, role: string | null) {
  const head = new Joint(chest, 0, 0.555, 0.016)
  const tapered = !role && look.figure === 1
  const color = parseInt(hairColors[look.hair ?? 0].color.slice(1), 16)
  const eyes = new Joint(head, 0, 0.199, 0.197)
  face(head, eyes, skin, role ? 0x372524 : shade(color, 0.49), tapered)
  function headwear(cloak?: number) {
    if (cloak !== undefined && look.hood) hood(head, cloak)
    else hair(head, color, styles[look.style])
  }
  if (role === 'Gatewarden') {
    beard(head, 0x736965)
    head.loft(
      0x656e74,
      0,
      [
        [1.752, 0.241, 0.248, 0.027],
        [1.827, 0.219, 0.225, 0.019],
        [2.015, 0.07, 0.068],
        [2.061, 0.028, 0.027],
      ],
      10
    )
    head.loft(
      0x929490,
      0,
      [
        [1.729, 0.252, 0.258, 0.022],
        [1.772, 0.239, 0.255, 0.02],
      ],
      10
    )
    for (const side of [-1, 1]) {
      head.box(0x49545e, 0.169 * side, 1.644, 0.039, 0.091, 0.271, 0.199, -0.16 * side)
      head.gem(0xb19665, 0.218 * side, 1.683, 0.105, 0.021)
    }
    head.box(0x778086, 0, 1.692, 0.263, 0.039, 0.164, 0.03)
  } else if (role === 'Porter') {
    beard(head, 0x52392c)
    head.loft(0x973e30, 0, [
      [1.768, 0.196, 0.207, 0.031],
      [1.85, 0.211, 0.213, 0.021],
      [1.951, 0.126, 0.137, -0.046],
    ])
    head.loft(0xc1563a, 0, [
      [1.767, 0.208, 0.222, 0.033],
      [1.829, 0.216, 0.22, 0.029],
    ])
    head.gem(0x943628, 0.127, 1.777, -0.147, 0.104, 0.081, 0.086)
    head.gem(0xab4739, 0.161, 1.654, -0.194, 0.064, 0.156, 0.042, 0.342)
  } else if (role === 'Weaver') {
    head.gem(0xc9bfad, 0, 1.727, -0.023, 0.234, 0.251, 0.219)
    head.loft(0xffefcd, 0, [
      [1.776, 0.21, 0.219, 0.021],
      [1.875, 0.222, 0.219],
      [1.942, 0.153, 0.184, -0.035],
    ])
    head.gem(0xdaccab, 0, 1.793, -0.194, 0.157, 0.171, 0.143)
  } else if (role === 'Tutor') {
    hair(head, 0x312021, 'Braided')
    head.loft(0x782e2a, 0, [
      [1.851, 0.213, 0.214, 0.031],
      [1.931, 0.243, 0.233, 0.018],
      [2.004, 0.289, 0.234, -0.029, 0.044],
      [2.042, 0.181, 0.158, -0.056, 0.056],
    ])
    head.loft(0xd59a43, 0, [
      [1.855, 0.234, 0.235, 0.033],
      [1.909, 0.257, 0.245, 0.027],
    ])
    head.box(0xffda86, 0.187, 1.898, 0.188, 0.084, 0.084, 0.04, Math.PI / 4)
    head.box(0xc29133, 0.292, 1.914, -0.014, 0.018, 0.204, 0.021)
    head.gem(0xf3bc55, 0.292, 1.793, -0.014, 0.045, 0.084, 0.043)
  } else if (role === 'Keeper') {
    head.gem(0xf5f1e1, 0, 1.753, -0.053, 0.245, 0.247, 0.225)
    head.gem(0xfff6d9, 0, 1.926, -0.145, 0.15, 0.147, 0.145)
    for (const side of [-1, 1]) {
      head.gem(0xf5f1e1, side * 0.105, 1.86, 0.122, 0.142, 0.077, 0.13, -side * 0.62)
      head.gem(0xd7d4ca, side * 0.176, 1.718, 0.078, 0.043, 0.163, 0.066)
    }
    head.loft(0xb97946, 0, [
      [1.812, 0.246, 0.255, 0.023],
      [1.848, 0.247, 0.262, 0.023],
    ])
    head.box(0xe5ad62, 0, 1.829, 0.266, 0.083, 0.083, 0.018, Math.PI / 4)
    head.gem(0x3f759b, 0, 1.828, 0.282, 0.029)
  } else if (role === 'Scribe') hair(head, 0xb78042, 'Braided')
  else if (role) headwear(dye)
  else {
    if (look.facialHair) beard(head, color, facialStyles[look.facialHair])
    if (look.glasses) spectacles(head, look.glasses)
  }
  return { head, eyes, headwear }
}
