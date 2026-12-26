import { Float32BufferAttribute, Group, MathUtils, Mesh, MeshBasicMaterial, RingGeometry, Vector3 } from 'three/webgpu'
import { reference, vec4 } from 'three/tsl'
import { Joint, Rig, shade, type Point } from './rig.ts'
import type { Animal } from '../world.ts'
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

function wolf(body: Joint, fur: number) {
  const pale = 0xccbeaa, mantle = 0x45474a
  pelt(body, fur, pale,
    [-.8, 1.01, .12, .14], [-.55, 1.01, .28, .31], [-.21, 1.07, .21, .22],
    [.17, 1.02, .27, .32], [.47, 1, .3, .36], [.68, 1.07, .19, .25])
  pelt(body, mantle, fur, [-.71, 1.19, .12, .04], [-.41, 1.23, .19, .1],
    [.04, 1.23, .23, .11], [.46, 1.26, .23, .15], [.61, 1.27, .12, .07])
  const tail = new Joint(body, 0, 1.14, -.65)
  pelt(tail, fur, pale, [-1.41, .49, .055, .085], [-1.19, .62, .136, .19],
    [-.93, .86, .146, .22], [-.68, 1.09, .094, .13])
  pelt(tail, mantle, mantle, [-1.54, .48, .007, .01], [-1.4, .5, .086, .105], [-1.28, .58, .105, .13])
  const neck = new Joint(body, 0, 1.09, .44)
  pelt(neck, fur, pale, [.28, 1.21, .2, .23], [.55, 1.21, .32, .4], [.83, 1.32, .24, .28], [1, 1.37, .17, .17])
  const head = new Joint(neck, 0, .26, .46)
  pelt(head, fur, pale, [.75, 1.34, .14, .16], [.96, 1.39, .241, .237],
    [1.15, 1.365, .175, .183], [1.26, 1.32, .114, .105], [1.49, 1.31, .085, .072])
  head.gem(nearBlack, 0, 1.343, 1.493, .092, .066, .052)
  for (const s of [-1, 1]) {
    head.loft(mantle, s * .15, [[1.49, .12, .11, .94], [1.63, .1, .066, .935], [1.85, .012, .014, .89, s * .063]], 5)
    head.gem(pale, s * .19, 1.317, 1.007, .092, .12, .154, -s * .53)
    head.gem(nearBlack, s * .147, 1.418, 1.174, .04, .035, .048)
    head.gem(pale, s * .15, 1.467, 1.136, .062, .026, .057, s * .21)
  }
  return { neck, head, tail }
}

function boar(body: Joint, fur: number) {
  const dark = 0x362927
  pelt(body, fur, dark,
    [-.93, .93, .17, .25], [-.68, .99, .34, .4], [-.25, 1, .375, .445],
    [.25, 1.035, .436, .53], [.56, 1.048, .414, .514], [.81, .96, .28, .36])
  pelt(body, dark, fur, [-.68, 1.33, .045, .05], [.04, 1.46, .15, .135],
    [.4, 1.51, .18, .19], [.78, 1.29, .17, .19])
  body.loft(dark, 0, [[.58, .05, .04, -1.04], [.89, .03, .032, -1.036], [1.16, .046, .07, -.87]])
  const neck = new Joint(body, 0, 1.07, .48)
  pelt(neck, fur, dark, [.48, 1.06, .33, .44], [.78, .985, .33, .43], [1, .91, .19, .25])
  const head = new Joint(neck, 0, -.09, .35)
  pelt(head, fur, dark, [.7, .98, .262, .37], [.994, .908, .307, .335],
    [1.24, .791, .21, .215], [1.52, .715, .14, .143])
  head.gem(0x493130, 0, .722, 1.516, .165, .14, .065)
  for (const s of [-1, 1]) {
    head.loft(dark, s * .199, [[1.12, .114, .119, .88], [1.26, .129, .074, .85, s * .06],
      [1.448, .016, .016, .81, s * .19]], 5)
    head.gem(nearBlack, s * .238, .982, 1.133, .044, .043, .056)
    head.loft(cream, s * .173, [[.617, .059, .069, 1.285], [.716, .055, .058, 1.34, s * .066],
      [.84, .036, .04, 1.36, s * .11], [.969, .007, .006, 1.32, s * .122]], 6)
  }
  return { neck, head }
}

function leg(body: Joint, fur: number, kind: Animal, side: number, fore: boolean) {
  const heavy = kind === 'bear'
  const x = side * (heavy ? 0.312 : kind === 'boar' ? .235 : 0.17)
  const z = (fore ? 1 : -1) * (heavy ? 0.573 : 0.44)
  const bend = fore ? -0.143 : 0.179
  const half = 0.46
  const root = new Joint(body, x, 1.03, z)
  const knee = new Joint(root, 0, -half, bend)
  const foot = new Joint(knee, 0, -half, -bend)
  const dark = shade(fur, 0.59)
  const w = heavy ? 0.217 : kind === 'boar' ? .168 : fore ? 0.106 : 0.14
  const ankle = heavy ? 0.111 : kind === 'boar' || kind === 'wolf' ? .065 : 0.043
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
  } else if (kind === 'wolf') {
    foot.gem(dark, x, .073, z + .047, .103, .074, .141)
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

export function wildlife(kind: Animal, index: number, height?: Height) {
  const heavy = kind === 'bear'
  const ovine = kind === 'sheep'
  const stag = kind === 'deer' && index % 2 === 0
  const { scale, fur, dipAngle, build } = {
    wolf: { scale: .765, fur: 0x83817c, dipAngle: .87, build: wolf },
    boar: { scale: .78, fur: 0x704d39, dipAngle: .42, build: boar },
    bear: { scale: .98, fur: [0x69402c, 0x573931][index % 2], dipAngle: .63, build: bear },
    sheep: { scale: .64, fur: 0x544337, dipAngle: 1.76, build: sheep },
    deer: { scale: stag ? .99 : .89, fur: stag ? 0xaa6135 : 0xc77f48, dipAngle: 1.76, build: deer },
  }[kind]
  const rig = new Rig()
  const body = new Joint(rig, 0, 0, 0)
  const animal: { neck: Joint; head: Joint; tail?: Joint } = build(body, fur, stag)
  const neckZ = animal.neck.position.z
  const legs = [-1, 1].flatMap((s) => [leg(body, fur, kind, s, true), leg(body, fur, kind, s, false)])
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
      : kind === 'boar' ? .416 * side : kind === 'wolf' ? .302 * side
      : ovine ? Math.max(.231 * side, .495 * side - .49 * upright,
        model.geometry.drawRange.count === bare ? .386 * side - .187 * upright : .44 * side - .24 * upright)
      : Math.max(.231 * side, .495 * side - .9 * upright)
    body.rotation.z = lean
    body.position.set(0.93 * Math.sin(lean), rise * upright + support, 0)
    const lunge = kind === 'boar' || kind === 'wolf'
    const reach = (heavy || lunge) && attack !== undefined ? Math.sin(Math.PI * attack) * (1 - tuck) : 0
    const windup = reach * (1 - Math.min(1, Math.max(0, ((attack ?? 0) - 0.36) / 0.2)))
    const strike = reach - windup
    for (const step of legs) step(phase, weight * (1 - tuck), rise, heavy ? windup : 0, heavy ? strike : 0)
    const rest = 1 - weight
    const grazing = rest * Math.max(0, Math.sin(time * 0.58)) ** 5
    dip += (grazing - dip) * (dt ? Math.min(1, dt * 5) : 1)
    const look = 0.32 * Math.sin(time * 0.94) + 0.12 * Math.sin(time * 3.4)
    const idle = (1 - reach) * (1 - tuck)
    animal.neck.rotation.x = (rest * 0.039 * Math.sin(time * 1.7) + dipAngle * dip) * idle
      + 0.068 * sway * weight - 0.48 * windup + 0.29 * strike + (heavy ? 0.31 : 0.74) * tuck
    animal.head.rotation.x = (heavy ? 0.18 : -0.22) * dip * idle + 0.22 * windup - 0.13 * strike
    animal.head.rotation.y = rest * look * idle + 0.074 * sway * weight
    if (lunge) {
      animal.neck.position.z = neckZ + .22 * strike - .075 * windup
      animal.neck.rotation.x += kind === 'boar' ? 0.85 * windup - .64 * strike : .24 * windup
    }
    if (kind === 'wolf' && animal.tail) animal.tail.rotation.y = .12 * Math.sin(time * 2) + .15 * sway * weight
    else if (animal.tail) animal.tail.rotation.z = 0.56 * Math.sin(time * 13) * Math.max(0, Math.cos(time * 1.31)) ** 10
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
