import { Float32BufferAttribute, Group, MathUtils, Mesh, MeshBasicMaterial, RingGeometry, Vector3 } from 'three/webgpu'
import { reference, vec4 } from 'three/tsl'
import { Joint, Rig, shade, type Point } from './rig.ts'
import type { Height } from './model.ts'

const nearBlack = 0x231e1d
const cream = 0xffedce
const turn = 2 * Math.PI
const vertical = new Vector3(0, 1, 0)

type Section = [z: number, y: number, width: number, height: number]

function pelt(joint: Joint, fur: number, belly: number, ...sections: Section[]) {
  const bands = [fur, fur, shade(fur, 0.83), shade(fur, 0.83), fur, fur, fur, belly, belly, belly, belly, fur]
  let previous: Point[] | undefined
  for (const [z, y, w, h] of sections) {
    const ring = bands.map((_, i): Point => {
      const a = (turn * i) / bands.length
      return [w * Math.cos(a), y + h * Math.sin(a), z]
    })
    if (previous) {
      for (let i = 0; i < bands.length; i++) {
        const j = (i + 1) % bands.length
        joint.polygon(bands[i], [previous[i], previous[j], ring[j], ring[i]])
      }
    } else joint.polygon(fur, [...ring].reverse())
    previous = ring
  }
  if (previous) joint.polygon(fur, previous)
}

function antler(head: Joint, side: number) {
  function beam(a: Point, b: Point, r: number, tip = 0.006) {
    const axis = new Vector3().subVectors(new Vector3(...b), new Vector3(...a)).normalize()
    const x = new Vector3(0, 0, 1).cross(axis).normalize()
    const y = axis.clone().cross(x)
    const ring = (p: Point, radius: number) => Array.from({ length: 5 }, (_, i) => {
      const t = (turn * i) / 5
      return new Vector3(...p)
        .addScaledVector(x, radius * Math.cos(t))
        .addScaledVector(y, radius * Math.sin(t))
        .toArray()
    })
    head.strip(tip < 0.01 ? 0xf8e0b6 : 0xc89b64, ring(a, r), ring(b, tip))
  }
  const base: Point = [side * 0.12, 1.85, 0.81]
  const elbow: Point = [side * 0.36, 2.05, 0.6]
  const fork: Point = [side * 0.49, 2.2, 0.78]
  beam([side * 0.09, 1.67, 0.84], base, 0.058, 0.048)
  beam(base, elbow, 0.052, 0.043)
  beam(elbow, fork, 0.046, 0.036)
  beam(fork, [side * 0.46, 2.39, 1.06], 0.038)
  beam([side * 0.19, 1.91, 0.75], [side * 0.22, 2.19, 0.99], 0.033)
  beam(elbow, [side * 0.33, 2.37, 0.53], 0.035)
  beam(fork, [side * 0.48, 2.5, 0.75], 0.031)
}

function deer(body: Joint, fur: number, stag: boolean) {
  const dark = shade(fur, 0.54)
  pelt(body, fur, cream,
    [-0.75, 1.02, 0.13, 0.16], [-0.54, 1.02, 0.29, 0.31], [-0.19, 1.03, 0.24, 0.24],
    [0.15, 0.99, 0.28, 0.3], [0.44, 1, 0.29, 0.33], [0.63, 1.05, 0.17, 0.21])
  body.gem(cream, 0, 1.02, -0.698, 0.218, 0.23, 0.123)
  const tail = new Joint(body, 0, 1.19, -0.65)
  tail.gem(cream, 0, 1.09, -0.79, 0.085, 0.18, 0.092)
  tail.gem(dark, 0, 1.11, -0.811, 0.086, 0.14, 0.093)
  const neck = new Joint(body, 0, 1.05, 0.41)
  neck.loft(fur, 0, [
    [0.92, 0.2, 0.19, 0.45], [1.19, 0.245, 0.28, 0.48],
    [1.43, 0.16, 0.188, 0.69], [1.66, 0.13, 0.16, 0.8],
  ])
  neck.loft(cream, 0, [[1.18, 0.055, 0.045, 0.71], [1.46, 0.115, 0.08, 0.815], [1.6, 0.1, 0.085, 0.85]])
  const head = new Joint(neck, 0, 0.57, 0.39)
  pelt(head, fur, cream,
    [0.635, 1.63, 0.11, 0.11], [0.805, 1.64, 0.196, 0.215], [0.98, 1.61, 0.168, 0.166],
    [1.17, 1.55, 0.103, 0.1], [1.24, 1.53, 0.09, 0.073])
  head.gem(nearBlack, 0, 1.561, 1.237, 0.106, 0.076, 0.078)
  for (const s of [-1, 1]) {
    head.gem(dark, s * 0.25, 1.786, 0.741, 0.119, 0.258, 0.078, -s * 0.98)
    head.gem(0xe2ae88, s * 0.258, 1.787, 0.787, 0.078, 0.187, 0.053, -s * 0.98)
    head.gem(cream, s * 0.15, 1.641, 0.98, 0.04, 0.065, 0.077)
    head.gem(nearBlack, s * 0.166, 1.665, 0.98, 0.039, 0.051, 0.06)
    if (stag) antler(head, s)
  }
  return { neck, head, tail }
}

function sheep(body: Joint) {
  pelt(body, 0x947c62, 0x776351,
    [-.74, .98, .21, .22], [-.54, .98, .345, .374], [.12, .96, .354, .376],
    [.45, 1, .313, .358], [.66, 1.04, .182, .23])
  const tail = new Joint(body, 0, 1.08, -.68)
  tail.gem(0x85715d, 0, .88, -.775, .106, .243, .085)
  const neck = new Joint(body, 0, 1, .37)
  neck.loft(0x786854, 0, [
    [.82, .16, .148, .474], [1.13, .256, .29, .562], [1.29, .191, .179, .751],
  ])
  const head = new Joint(neck, 0, .25, .4)
  pelt(head, 0x41332c, 0x302928,
    [.593, 1.246, .11, .146], [.794, 1.217, .215, .24],
    [1, 1.1, .166, .172], [1.173, .958, .109, .089])
  head.gem(nearBlack, 0, .966, 1.168, .122, .083, .065)
  for (const s of [-1, 1]) {
    head.gem(0x4a3931, s * .29, 1.277, .741, .204, .074, .084, -s * .35)
    head.gem(0x1b1716, s * .165, 1.22, .954, .033, .028, .041)
  }
  return { head, neck, tail }
}

function fleece(body: Joint, fur: number) {
  pelt(body, fur, 0x897d68,
    [-.82, .978, .224, .227], [-.603, 1.02, .459, .457], [-.276, .982, .461, .496],
    [.142, .974, .472, .478], [.43, 1.032, .444, .476], [.672, 1.047, .29, .333])
  body.gem(shade(fur, .86), 0, .894, -.804, .123, .24, .126)
}

function bear(body: Joint, fur: number) {
  const dark = shade(fur, 0.56)
  const ruff = shade(fur, 1.33)
  pelt(body, fur, dark,
    [-1, 0.99, 0.19, 0.2], [-0.78, 0.95, 0.413, 0.437], [-0.38, 0.93, 0.489, 0.466],
    [0.07, 0.94, 0.495, 0.514], [0.48, 1.04, 0.475, 0.565], [0.86, 1.016, 0.359, 0.371])
  body.gem(dark, 0, 1.06, -0.975, 0.113, 0.12, 0.113)
  const neck = new Joint(body, 0, 1.08, 0.58)
  neck.gem(ruff, 0, 1.138, 0.716, 0.481, 0.454, 0.482)
  const head = new Joint(neck, 0, 0.02, 0.35)
  pelt(head, fur, dark, [0.74, 1.128, 0.32, 0.263], [1.022, 1.12, 0.371, 0.34], [1.24, 1.08, 0.239, 0.222])
  pelt(head, 0xb67a4c, 0x805039,
    [1.135, 1.003, 0.232, 0.205], [1.32, 0.998, 0.19, 0.156], [1.482, 1.016, 0.148, 0.114])
  head.gem(nearBlack, 0, 1.069, 1.46, 0.16, 0.101, 0.092)
  for (const s of [-1, 1]) {
    head.gem(dark, s * 0.248, 1.378, 0.962, 0.142, 0.151, 0.104, -s * 0.4)
    head.gem(0xb07249, s * 0.252, 1.4, 1.008, 0.092, 0.096, 0.077, -s * 0.4)
    head.gem(nearBlack, s * 0.204, 1.178, 1.235, 0.057)
    head.gem(ruff, s * 0.21, 1.245, 1.204, 0.072, 0.038, 0.064, s * 0.2)
  }
  return { neck, head }
}

function leg(body: Joint, fur: number, heavy: boolean, side: number, fore: boolean) {
  const x = side * (heavy ? 0.312 : 0.17)
  const z = (fore ? 1 : -1) * (heavy ? 0.573 : 0.44)
  const bend = fore ? -0.143 : 0.179
  const half = 0.46
  const root = new Joint(body, x, 1.03, z)
  const knee = new Joint(root, 0, -half, bend)
  const foot = new Joint(knee, 0, -half, -bend)
  const dark = shade(fur, 0.59)
  const w = heavy ? 0.217 : fore ? 0.106 : 0.14
  const ankle = heavy ? 0.111 : 0.043
  root.loft(fur, x, [
    [0.51, w * 0.48, w * 0.61, z + bend], [0.737, w * 0.9, w * 1.1, z + bend * 0.56],
    [0.987, w, w * 1.4, z], [1.18, w * 0.67, w * 0.76, z],
  ], 7)
  knee.loft(heavy ? dark : fur, x, [
    [0.076, ankle, ankle, z], [0.27, ankle, ankle * 1.2, fore ? z - 0.01 : z - 0.067],
    [0.489, w * 0.53, w * 0.66, z + bend * 0.81], [0.615, w * 0.52, w * 0.64, z + bend],
  ], 7)
  if (heavy) {
    foot.loft(shade(dark, 0.72), x, [
      [0.007, 0.16, 0.203, z + 0.046], [0.097, 0.16, 0.19, z + 0.056], [0.18, 0.106, 0.113, z],
    ])
    for (const toe of [-1, 0, 1]) {
      const tip = z + 0.201 - Math.abs(toe) * 0.02
      foot.gem(nearBlack, x + toe * 0.072, 0.059, tip, 0.04, 0.044, 0.069)
    }
  } else {
    foot.loft(nearBlack, x, [[0.007, 0.055, 0.092, z + 0.029], [0.11, 0.046, 0.049, z]], 6)
  }
  const length = 2 * Math.hypot(half, bend)
  const rest = Math.atan2(bend, half)
  return (phase: number, weight: number, rise: number, windup: number, strike: number) => {
    const p = (phase + (side > 0 ? 0.5 : 0) + (fore ? 0.23 : 0)) % 1
    const swing = Math.max(0, (p - 0.54) / 0.46)
    const reach = (swing ? -Math.cos(Math.PI * swing) : 1 - 2 * p / 0.54) * 0.323 * weight
    const depth = half * 2 + rise - 0.142 * weight * Math.sin(Math.PI * swing)
    const angle = Math.atan2(-reach, depth)
    const flex = Math.sign(bend) * Math.acos(Math.min(1, Math.hypot(reach, depth) / length)) - rest
    root.rotation.x = angle - flex
    knee.rotation.x = 2 * flex
    foot.rotation.x = -angle - flex
    if (fore && side < 0) {
      root.rotation.x -= 1.48 * windup + 0.89 * strike
      knee.rotation.x += 0.58 * windup - 0.3 * strike
      foot.rotation.x += 0.85 * windup + 0.9 * strike
    }
  }
}

function contact() {
  const shadow = new RingGeometry(0, 1, 24, 5).rotateX(-Math.PI / 2)
  const colors = []
  for (let i = 0; i < shadow.getAttribute('position').count; i++) {
    const t = Math.floor(i / 25) / 5
    colors.push(0.018, 0.015, 0.013, 0.69 * (1 - t * t) ** 2)
  }
  shadow.setAttribute('color', new Float32BufferAttribute(colors, 4))
  return new Mesh(shadow, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }))
}

export function wildlife(kind: 'deer' | 'bear' | 'sheep', index: number, height?: Height) {
  const heavy = kind === 'bear'
  const ovine = kind === 'sheep'
  const stag = kind === 'deer' && index % 2 === 0
  const scale = ovine ? .64 : heavy ? 0.98 : stag ? 0.99 : 0.89
  const fur = ovine ? 0x544337 : heavy ? [0x69402c, 0x573931][index % 2] : stag ? 0xaa6135 : 0xc77f48
  const rig = new Rig()
  const body = new Joint(rig, 0, 0, 0)
  const animal: { neck: Joint; head: Joint; tail?: Joint } = ovine ? sheep(body) : heavy ? bear(body, fur) : deer(body, fur, stag)
  const legs = [-1, 1].flatMap((s) => [leg(body, fur, heavy, s, true), leg(body, fur, heavy, s, false)])
  const bare = rig.positions.length / 3
  if (ovine) fleece(body, [0xc4baa5, 0xb4aa93, 0xd0c6ad][index % 3])
  const model = rig.mesh()
  function setShorn(shorn: boolean) {
    if (ovine) model.geometry.setDrawRange(0, shorn ? bare : Infinity)
  }
  model.boundingSphere!.radius = stag ? 2.6 : 2.1
  model.renderOrder = 3
  const shadow = contact()
  function appear(elapsed: number) {
    const material = model.material
    if (!material.transparent) {
      material.transparent = true
      material.forceSinglePass = true
      material.castShadowNode = vec4(0, 0, 0, reference('opacity', 'float', material))
    }
    const opacity = MathUtils.smoothstep(elapsed, 0, 0.8)
    material.opacity = shadow.material.opacity = opacity
    if (opacity === 1) {
      material.transparent = false
      material.castShadowNode = null
      material.needsUpdate = true
    }
    return opacity < 1
  }
  shadow.scale.set(heavy ? 0.981 : 0.637, 1, heavy ? 1.5 : 1.125)
  shadow.position.y = 0.037
  const root = new Group()
  root.scale.setScalar(scale)
  root.add(model, shadow)
  let weight = 0
  let dip = 0
  let phase = 0
  let previousX = 0
  let previousZ = 0
  let previousYaw = NaN
  const normal = new Vector3()
  function update(dt: number, time: number, moving: boolean, attack?: number, fall = 0) {
    const { x, z } = root.position
    if (moving) phase = (phase + Math.hypot(x - previousX, z - previousZ) / (1.2 * scale)) % 1
    if (height && (x !== previousX || z !== previousZ || previousYaw !== root.rotation.y)) {
      previousYaw = root.rotation.y
      const c = scale * Math.cos(previousYaw), s = scale * Math.sin(previousYaw)
      const ground = (u: number, v: number) => (height(x + c * u + s * v, z + c * v - s * u) - root.position.y) / scale
      const dx = ground(-.5, 0) - ground(.5, 0)
      const dz = ground(0, -.5) - ground(0, .5)
      normal.set(dx, Math.max(1, Math.hypot(dx, dz)), dz)
      model.quaternion.setFromUnitVectors(vertical, normal.normalize())
      const points = shadow.geometry.getAttribute('position')
      for (let i = 0; i < points.count; i++) {
        points.setY(i, ground(points.getX(i) * shadow.scale.x, points.getZ(i) * shadow.scale.z))
      }
      points.needsUpdate = true
    }
    previousX = x
    previousZ = z
    weight += ((moving ? 1 : 0) - weight) * Math.min(1, dt * 16)
    const sway = Math.sin(phase * turn)
    const tuck = MathUtils.smoothstep(fall, 0, 0.78)
    const roll = 1.38 * MathUtils.smoothstep(fall, 0.28, 1)
    const rise = (0.009 * Math.sin(time * 2.3) - weight * (0.03 + 0.027 * sway ** 2)) * (1 - tuck)
      - (heavy ? 0.36 : 0.55) * tuck
    const lean = (index % 2 ? 1 : -1) * roll
    const side = Math.sin(roll)
    const upright = Math.cos(roll)
    const support = heavy ? .469 * side
      : ovine ? Math.max(.231 * side, .495 * side - .49 * upright,
        model.geometry.drawRange.count === bare ? .386 * side - .187 * upright : .44 * side - .24 * upright)
      : Math.max(.231 * side, .495 * side - .9 * upright)
    body.rotation.z = lean
    body.position.set(0.93 * Math.sin(lean), rise * upright + support, 0)
    const reach = heavy && attack !== undefined ? Math.sin(Math.PI * attack) * (1 - tuck) : 0
    const windup = reach * (1 - Math.min(1, Math.max(0, ((attack ?? 0) - 0.36) / 0.2)))
    const strike = reach - windup
    for (const step of legs) step(phase, weight * (1 - tuck), rise, windup, strike)
    const rest = 1 - weight
    const grazing = rest * Math.max(0, Math.sin(time * 0.58)) ** 5
    dip += (grazing - dip) * (dt ? Math.min(1, dt * 5) : 1)
    const look = 0.32 * Math.sin(time * 0.94) + 0.12 * Math.sin(time * 3.4)
    const idle = (1 - reach) * (1 - tuck)
    animal.neck.rotation.x = (rest * 0.039 * Math.sin(time * 1.7) + (heavy ? 0.63 : 1.76) * dip) * idle
      + 0.068 * sway * weight - 0.48 * windup + 0.29 * strike + (heavy ? 0.31 : 0.74) * tuck
    animal.head.rotation.x = (heavy ? 0.18 : -0.22) * dip * idle + 0.22 * windup - 0.13 * strike
    animal.head.rotation.y = rest * look * idle + 0.074 * sway * weight
    if (animal.tail) animal.tail.rotation.z = 0.56 * Math.sin(time * 13) * Math.max(0, Math.cos(time * 1.31)) ** 10
  }
  function dispose() {
    root.removeFromParent()
    model.skeleton.dispose()
    model.geometry.dispose()
    model.material.dispose()
    shadow.geometry.dispose()
    shadow.material.dispose()
  }
  return { root, model, update, dispose, setShorn, appear }
}
