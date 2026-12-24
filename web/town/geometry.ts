import { firBranch } from './fir.ts'
import { FlameGeometry, flameMaterial, type FlameKind } from './flames.ts'
import * as T from 'three/webgpu'
import { float, positionWorld, uv, wgslFn } from 'three/tsl'
import { restPosition, ShapeBatch, shapePosition } from './batch.ts'

let seed = 0
export function resetSeed(x: number, z: number, salt = 0) {
  seed = Math.imul(x + salt, 374761393) + Math.imul(z + 1, 668265263)
  seed = Math.imul(seed ^ (seed >>> 13), 1274126177)
}
export function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
export const rand = (lo: number, hi: number) => lo + random() * (hi - lo)
export const pick = <Item>(items: Item[]) => items[Math.floor(random() * items.length)]
export const tint = (color: T.ColorRepresentation, strength = 0.08) =>
  new T.Color(color).multiplyScalar(rand(1 - strength, 1 + strength))
export const TAU = Math.PI * 2
const up = new T.Vector3(0, 1, 0)
const cube = new T.BoxGeometry()
const block = new T.BoxGeometry()
function pavingStone(split = false) {
  const rim = split
    ? [
        [0.46, -0.46],
        [0.38, -0.49],
        [-0.44, -0.49],
        [-0.493, -0.39],
        [-0.487, 0.43],
        [-0.45, 0.45],
      ]
    : [
        [-0.495, -0.34],
        [-0.473, 0.41],
        [-0.313, 0.495],
        [0.433, 0.47],
        [0.495, 0.24],
        [0.474, -0.431],
        [-0.403, -0.495],
      ]
  const vertices: number[] = []
  for (let i = 0; i < (split ? rim.length - 1 : rim.length); i++) {
    const [x, z] = rim[i],
      [u, v] = rim[(i + 1) % rim.length]
    const a = [x * 0.968, 0.012, z * 0.968],
      b = [u * 0.968, 0.012, v * 0.968]
    vertices.push(0, 0.019, 0, ...a, ...b, ...a, x, -0.005, z, u, -0.005, v, ...a, u, -0.005, v, ...b)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.computeVertexNormals()
  return geo
}
const sett = pavingStone()
const halfSett = pavingStone(true)
const pavingColors = [0x867e73, 0x827a6f, 0x81807b, 0x928778, 0x7d756b, 0x757574]
function stoneTriangle(reach: number) {
  const shape = new T.Shape([new T.Vector2(0, 0), new T.Vector2(0, 1), new T.Vector2(reach, reach)])
  return new T.ExtrudeGeometry(shape, { bevelEnabled: false, depth: 1 })
    .translate(-0.5, -0.5, -0.5)
    .rotateX(-Math.PI / 2)
}
const wedge = stoneTriangle(1)
const quarter = stoneTriangle(0.5)
const sphere = new T.IcosahedronGeometry(1, 0)
function foliageLayers(count: number, draw: (face: (points: Point[], layer: number) => void) => void) {
  const layers = Array.from({ length: count }, (): number[] => [])
  const previous = seed
  draw((points, layer) => {
    for (const p of points) layers[layer].push(...p)
  })
  seed = previous
  return layers.map(points => {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    geo.computeVertexNormals()
    return geo
  })
}
const firLayers = foliageLayers(2, face => {
  for (let i = 0; i < 5; i++) {
    const angle = (TAU * i) / 5 + rand(0, 0.49)
    const length = rand(0.78, 1.24)
    firBranch([0, 0, 0], angle, length, length * rand(0.74, 1.14), rand(0.205, 0.304), random, face)
  }
})
export function leafSpray(
  [x, y, z]: Point,
  span: number,
  count: number,
  face: (points: Point[], layer: number, variation: number) => void
) {
  const pos = (a: number, r: number, h: number): Point => [
    x + span * (Math.sin(a) * r - h * 0.29),
    y + h * span,
    z + span * (Math.cos(a) * r + h * 0.42),
  ]
  for (let k = 0; k < 10; k++) {
    const t = (k * TAU) / 10
    const l = pos(t, 1, 0), r = pos(t + TAU / 10, 1, 0)
    face([l, r, pos(0, 0, 0.535)], 1, 0.25)
    face([l, r, pos(0, 0, -0.49)], 0, 0.334)
  }
  for (let k = 0; k < count; k++) {
    const t = rand(0, TAU)
    const u = rand(-0.5, 0.722)
    const r = rand(0.752, 1.31) * Math.sqrt(1 - 1.5 * u * u)
    const v = rand(0.16, 0.49)
    const tip = pos(t + 0.086, r + rand(0.173, 0.458), u + rand(-0.25, 0.08))
    face([pos(t - v, r * 0.738, u), pos(t + v, r * 0.721, u + 0.066), tip], u > 0.27 ? 2 : u > -0.22 ? 1 : 0, 0.312)
  }
}

const leafLayers = foliageLayers(3, face => leafSpray([0, 0, 0], 1, 75, face))
const rotation = new T.Quaternion()
const transform = new T.Matrix4()
const point = new T.Vector3()
const scale = new T.Vector3()
const corner = new T.Vector3()
const tone = new T.Color()
const linear = new T.Vector3()
const euler = new T.Euler()

function materialTexture() {
  const pixels = new Uint8Array(64 * 64 * 4)
  for (let i = 0; i < 4096; i++) {
    const r2 = (((i % 64) - 31.5) ** 2 + (Math.floor(i / 64) - 31.5) ** 2) / 1024
    pixels.set([255, 255, 255, Math.round(235 * Math.max(0, 1 - r2) ** 3)], i * 4)
  }
  const map = new T.DataTexture(pixels, 64, 64, T.RGBAFormat)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}
const falloff = materialTexture()
const spot = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
const shadow = new T.MeshBasicNodeMaterial({
  positionNode: shapePosition,
  vertexColors: true,
  color: 0x22212a,
  map: falloff,
  transparent: true,
  opacity: 0.68,
  depthWrite: false,
})
const weather = wgslFn<[T.Node, T.Node]>(`
  fn weather(world: vec3f, water: f32) -> vec3f {
    let st = world.xz + world.y * vec2f(.89, -.53);
    let grain = wearNoise(st * 38.);
    let chip = wearNoise(st * 6.1);
    let drift = wearNoise(st * 1.97);
    let patches = floor((.42 * wearNoise(st * .72) + .29 * drift + .19 * chip + .1 * grain) * 7.) / 7.;
    let scuff = vec3f(.968 + .25 * patches + .094 * chip + .078 * grain);
    let wet = water * (1. - smoothstep(-1.2, -.93, world.y + .04 * chip + .05 * drift));
    return max(vec3f(.23), scuff * mix(vec3f(1.), vec3f(.38, .51, .62), wet));
  }
  fn wearNoise(p: vec2f) -> f32 {
    let axis = vec2u(0xa3a70099u, 0x358ba44fu);
    let k = dot(vec2u(vec2i(floor(p))), axis);
    var a = k + vec4u(0u, axis.x, axis.y, axis.x + axis.y);
    a = (a ^ (a >> vec4u(16u))) * 0x7feb352du;
    a = (a ^ (a >> vec4u(15u))) * 0x846ca68bu;
    let t = fract(p);
    let h = vec4f(a) * (2. / 4294967296.) - 1.;
    return mix(mix(h.x, h.y, t.x), mix(h.z, h.w, t.x), t.y);
  }
`)
export const wear = weather(positionWorld, float(0))
export const treeWear = weather(restPosition, float(0))
const mortar = wgslFn<[T.Node, T.Node]>(`
  fn mortar(coords: vec2f, world: vec3f) -> vec3f {
    let dx = dpdx(coords);
    let dy = dpdy(coords);
    let px = dpdx(world);
    let py = dpdy(world);
    let area = max(abs(dx.x * dy.y - dx.y * dy.x), 1e-10);
    let width = length(px * dy.y - py * dx.y) / area;
    let height = length(py * dx.x - px * dy.x) / area;
    let size = vec2f(width, height);
    let radius = 1.1 * size * sqrt(dx * dx + dy * dy);
    let edge = size * abs(vec2f(0.5) - abs(coords - vec2f(0.5)));
    let joint = smoothstep(-radius, radius, edge + vec2f(0.009))
              - smoothstep(-radius, radius, edge - vec2f(0.009));
    return vec3f(1.0 - 0.41 * (joint.x + joint.y - joint.x * joint.y));
  }
`)
function materials(surface: T.Node) {
  const style = { flatShading: true, roughness: 1, vertexColors: true, colorNode: surface }
  const diffuse = new T.MeshStandardNodeMaterial({ ...style, positionNode: shapePosition })
  const masonry = new T.MeshStandardNodeMaterial({
    ...style,
    positionNode: shapePosition,
    colorNode: mortar(uv(), positionWorld).mul(surface),
  })
  const foliage = new T.MeshStandardNodeMaterial({ ...style, side: T.DoubleSide, positionNode: shapePosition })
  const sided = new T.MeshStandardNodeMaterial({ ...style, side: T.DoubleSide })
  return { diffuse, masonry, foliage, sided }
}
const dry = materials(wear)
const wet = materials(weather(positionWorld, float(1)))

export type Point = [number, number, number]
export type Instance = { mesh: ShapeBatch; index: number }
export type Plant = { parts: Instance[]; roots: Instance[] }
export type Section = { instances: Instance[]; start: number; end: number; surface?: T.Mesh }

type Batch = {
  geo: T.BufferGeometry
  material: T.Material
  matrices: number[]
  colors: number[]
  owners: Instance[][]
}

type Height = (x: number, z: number) => number

function conform(matrix: T.Matrix4, height: Height, geo: T.BufferGeometry) {
  const m = matrix.elements
  const at = (u: number, v: number) => height(m[12] + u * m[0] + v * m[8], m[14] + u * m[2] + v * m[10])
  if (geo === wedge || geo === quarter || geo === halfSett) {
    const nw = at(-0.5, -0.5),
      sw = at(-0.5, 0.5)
    const center = geo === quarter ? at(0, 0) : (at(0.5, -0.5) + sw) / 2
    m[1] += 2 * center - nw - sw
    m[9] += sw - nw
    m[13] += center
    return
  }
  const left = at(-0.5, 0),
    right = at(0.5, 0)
  m[1] += right - left
  if (m[4] || m[6]) {
    m[5] += height(m[12] + m[4] / 2, m[14] + m[6] / 2) - height(m[12] - m[4] / 2, m[14] - m[6] / 2)
  }
  m[9] += at(0, 0.5) - at(0, -0.5)
  m[13] += geo === block || geo === cube ? (left + right) / 2 : at(0, 0)
}

export class Shapes {
  private flames: T.Mesh[] = []
  private batches = new Map<number, Batch>()
  private owner?: Instance[]
  private roots?: Instance[]
  private sections: Section[] = []
  private faces: number[] = []
  private colors: number[] = []
  private positions = [{ x: 0, y: 0, z: 0, a: 0, c: 1, s: 0 }]
  private height?: Height
  private level?: number
  private tilt?: T.Matrix4
  private materials = dry

  constructor(terrain?: Height | 'water') {
    if (terrain === 'water') this.materials = wet
    else this.height = terrain
  }

  upright(x: number, z: number, draw: () => void) {
    this.level = this.height?.(x, z)
    draw()
    this.level = undefined
  }

  onSlope(x: number, z: number, draw: () => void) {
    if (!this.height) return draw()
    const nw = this.height(x - 0.5, z - 0.5),
      ne = this.height(x + 0.5, z - 0.5)
    const sw = this.height(x - 0.5, z + 0.5),
      se = this.height(x + 0.5, z + 0.5)
    if (nw === ne && nw === sw && nw === se) return this.upright(x, z, draw)
    const dx = (nw + sw - ne - se) / 2,
      dz = (nw + ne - sw - se) / 2
    const level = (nw + ne + sw + se) / 4
    if (Math.hypot(dx, dz) > 0.5 || Math.abs(level - this.height(x, z)) > 0.1) {
      return this.upright(x, z, () => {
        this.foundation(x, z)
        draw()
      })
    }
    const normal = new T.Vector3(dx, 1, dz).normalize()
    this.tilt = new T.Matrix4().makeRotationFromQuaternion(rotation.setFromUnitVectors(up, normal))
    const center = point.set(x, 0, z).applyMatrix4(this.tilt)
    this.tilt.setPosition(x - center.x, level - center.y, z - center.z)
    draw()
    this.tilt = undefined
  }

  groundPoint(x: number, y: number, z: number): Point {
    const p = this.positions[this.positions.length - 1]
    const base = this.height?.(p.x + x * p.c + z * p.s, p.z - x * p.s + z * p.c) ?? 0
    return [x, y + base - (this.level ?? 0), z]
  }

  footing(x: number, z: number, half: number) {
    if (this.level === undefined) return 0
    let drop = 0
    for (const u of [x - half, x + half]) {
      for (const v of [z - half, z + half]) drop = Math.max(drop, -this.groundPoint(u, 0, v)[1])
    }
    return drop
  }

  foundation(x: number, z: number) {
    const drop = this.footing(x, z, 0.5)
    if (drop > 0.025) this.block(x, -drop / 2, z, 0.99, drop + 0.04, 0.99, 0x645e56)
  }

  grade(left: number, right: number, half: number, draw: (drop: number) => void) {
    const terrain = this.height
    if (!terrain) return draw(0)
    const p = this.positions[this.positions.length - 1]
    const a = this.groundPoint(left, 0, 0)[1],
      b = this.groundPoint(right, 0, 0)[1]
    const line = (u: number) => a + ((b - a) * (u - left)) / (right - left)
    let drop = 0
    for (const x of [left, (left + right) / 2, right]) {
      for (const z of [-half, 0, half]) drop = Math.max(drop, line(x) - this.groundPoint(x, 0, z)[1])
    }
    this.height = (x, z) => line((x - p.x) * p.c - (z - p.z) * p.s)
    draw(drop)
    this.height = terrain
  }

  instances(draw: () => void) {
    const parts: Instance[] = []
    this.owner = parts
    draw()
    this.owner = undefined
    return parts
  }

  plant(draw: () => void): Plant {
    const roots: Instance[] = []
    this.roots = roots
    const parts = this.instances(draw)
    this.roots = undefined
    return { parts, roots }
  }

  section(draw: () => void) {
    const start = this.faces.length
    const instances = this.instances(draw)
    const section: Section = { instances, start, end: this.faces.length }
    if (section.end > start) this.sections.push(section)
    return section
  }

  fixed(draw: () => void) {
    const owner = this.owner
    this.owner = this.roots
    draw()
    this.owner = owner
  }

  local(x: number, y: number, z: number, a: number, work: () => void) {
    const p = this.positions[this.positions.length - 1]
    this.positions.push({
      x: p.x + x * p.c + z * p.s,
      y: p.y + y,
      z: p.z - x * p.s + z * p.c,
      c: Math.cos(p.a + a),
      s: Math.sin(p.a + a),
      a: p.a + a,
    })
    work()
    this.positions.pop()
  }
  private place(
    geo: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: T.ColorRepresentation,
    angle: number | T.Quaternion = 0,
    rx = 0,
    rz = 0
  ) {
    const p = this.positions[this.positions.length - 1]
    if (angle instanceof T.Quaternion) {
      rotation.setFromAxisAngle(up, p.a).multiply(angle)
    } else {
      rotation.setFromEuler(euler.set(rx, p.a + angle, rz, 'YXZ'))
    }
    point.set(p.x + x * p.c + z * p.s, p.y + y, p.z - x * p.s + z * p.c)
    scale.set(w, h, d)
    const stone = geo === block || geo === wedge || geo === quarter
    const { diffuse, masonry, foliage } = this.materials
    const leaves = firLayers.includes(geo) || leafLayers.includes(geo)
    const material = geo === spot ? shadow : leaves ? foliage : stone ? masonry : diffuse
    const key = geo.id
    let batch = this.batches.get(key)
    if (!batch) {
      batch = { geo, material, matrices: [], colors: [], owners: [] }
      this.batches.set(key, batch)
    }
    if (this.owner) batch.owners[batch.matrices.length / 16] = this.owner
    transform.compose(point, rotation, scale)
    if (this.tilt && geo !== spot) transform.premultiply(this.tilt)
    else if (this.level !== undefined && geo !== spot) transform.elements[13] += this.level
    else if (this.height) conform(transform, this.height, geo)
    batch.matrices.push(...transform.elements)
    tone.set(color)
    batch.colors.push(tone.r, tone.g, tone.b)
  }
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: T.ColorRepresentation,
    a = 0,
    rx = 0,
    rz = 0
  ) {
    this.place(cube, x, y, z, w, h, d, color, a, rx, rz)
  }
  block(x: number, y: number, z: number, w: number, h: number, d: number, color: T.ColorRepresentation) {
    this.place(block, x, y, z, w, h, d, color)
  }
  cobbles(x: number, z: number, left: boolean, right: boolean) {
    const height = this.height
    const flat = (u: number) => !height ||
      Math.abs(height(u - 0.5, z - 0.5) + height(u + 0.5, z + 0.5) - 2 * height(u, z)) <= 0.024
    if (!flat(x)) return false
    const shift = (side: number) => {
      if (!height) return 0.14
      if (!flat(x + side)) return 0
      const rise = height(x, z) + height(x + side, z) - 2 * height(x + side / 2, z)
      return Math.abs(rise) < 0.018 ? 0.14 : 0
    }
    const west = left ? shift(-1) : 0
    const east = right ? shift(1) : 0
    const rows = [-0.5, -0.165 + 0.062 * Math.sin(z * 5), 0.165 + 0.062 * Math.cos(z * 9), 0.5]
    for (let i = 0; i < 3; i++) {
      const side = (z + i) % 2 ? -1 : 1
      let start = -0.5 + side * west
      const stop = 0.5 + side * east
      const count = Math.round((stop - start) * rand(1.39, 2.31))
      for (let j = 1; j <= count; j++) {
        const end = j === count ? stop : start + (stop - start) / (count - j + 1) * rand(0.71, 1.29)
        const color = tint(pick(pavingColors), 0.15)
        this.place(
          sett,
          x + (start + end) / 2,
          0,
          z + (rows[i] + rows[i + 1]) / 2,
          end - start,
          rand(0.8, 1.1),
          rows[i + 1] - rows[i],
          color,
          rand(-0.019, 0.019) + (random() < 0.5 ? 0 : Math.PI)
        )
        start = end
      }
    }
    return true
  }
  paver(x: number, z: number, cut?: number) {
    const color = tint(pick(pavingColors), 0.18)
    if (this.height) {
      const nw = this.height(x - 0.25, z - 0.25),
        se = this.height(x + 0.25, z + 0.25)
      if (Math.abs(nw + se - 2 * this.height(x, z)) > 1e-6) {
        const geo = cut === undefined ? halfSett : quarter
        const h = cut === undefined ? 0.86 : 0.028
        this.place(geo, x, 0.003, z, 0.5, h, 0.5, color, cut)
        this.place(geo, x, 0.003, z, 0.5, h, 0.5, color, cut === undefined ? Math.PI : cut - Math.PI / 2)
        return
      }
    }
    if (cut === undefined) this.place(sett, x, 0, z, 0.5, 1, 0.5, color, random() < 0.5 ? 0 : Math.PI)
    else this.place(wedge, x, 0.003, z, 0.5, 0.028, 0.5, color, cut)
  }
  rock(x: number, y: number, z: number, w: number, h: number, d: number, color: T.ColorRepresentation, a = 0) {
    this.place(sphere, x, y, z, w, h, d, color, a, rand(-0.24, 0.24), rand(-0.24, 0.24))
  }
  boughs([x, y, z]: Point, radius: number, drop: number, shade: number, tip: number) {
    const angle = rand(0, TAU)
    this.place(firLayers[0], x, y, z, radius, drop, radius, tint(shade, .14), angle)
    this.place(firLayers[1], x, y, z, radius, drop, radius, tint(tip, .14), angle)
  }
  leaves([x, y, z]: Point, span: number, colors: [number, number, number]) {
    const angle = rand(0, TAU)
    for (const [i, geo] of leafLayers.entries()) {
      this.place(geo, x, y, z, span, span, span, tint(colors[i], 0.17), angle)
    }
  }
  beam(a: Point, b: Point, w: number, color: T.ColorRepresentation, d = w) {
    const dir = linear.fromArray(b).sub(corner.fromArray(a))
    const h = dir.length()
    const q = new T.Quaternion().setFromUnitVectors(up, dir.normalize())
    this.place(cube, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, w, h, d, color, q)
  }
  face(points: Point[], color: T.ColorRepresentation, blade = false) {
    const p = this.positions[this.positions.length - 1]
    tone.set(color)
    for (let i = 1; i < points.length - 1; i++) {
      for (const [x, y, z] of [points[0], points[i], points[i + 1]]) {
        const u = p.x + x * p.c + z * p.s,
          v = p.z - x * p.s + z * p.c
        point.set(u, p.y + y, v)
        if (this.tilt) point.applyMatrix4(this.tilt)
        else point.y += this.level ?? this.height?.(u, v) ?? 0
        this.faces.push(point.x, point.y, point.z)
        const light = blade ? (y > 0 ? 1.58 : 0.5) : 1
        this.colors.push(tone.r * light, tone.g * light, tone.b * light)
      }
    }
  }
  shade(x: number, y: number, z: number, w: number, d = w, a = 0) {
    this.place(spot, x, y + 0.021, z, w, 1, d, 0xffffff, a)
  }
  flame(kind: FlameKind, x: number, y: number, z: number) {
    const frame = this.positions[this.positions.length - 1]
    const u = frame.x + x * frame.c + z * frame.s
    const v = frame.z - x * frame.s + z * frame.c
    const mesh = new T.Mesh(new FlameGeometry(kind), flameMaterial())
    mesh.position.set(u, frame.y + y + (this.level ?? this.height?.(u, v) ?? 0), v)
    if (kind !== 'hearth') mesh.rotation.y = frame.a
    this.flames.push(mesh)
  }
  finish(scene: T.Object3D) {
    for (const mesh of this.flames) scene.add(mesh)
    this.flames.length = 0
    for (const { geo, material, matrices, colors, owners } of this.batches.values()) {
      const mesh = new ShapeBatch(geo, material, new Float32Array(matrices), new Float32Array(colors))
      mesh.receiveShadow = mesh.castShadow = material !== shadow
      owners.forEach((parts, index) => parts.push({ mesh, index }))
      scene.add(mesh)
    }
    this.batches.clear()
    if (!this.faces.length) return
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.faces, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    geo.computeVertexNormals()
    const sides = new T.Mesh(geo, this.materials.sided)
    for (const section of this.sections) section.surface = sides
    this.sections = []
    sides.receiveShadow = sides.castShadow = true
    scene.add(sides)
    this.faces = []
    this.colors = []
  }
}
