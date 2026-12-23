import * as T from 'three/webgpu'
import { attribute, float, normalViewGeometry, output, positionLocal, texture, uniform, varying, vec4, wgslFn } from 'three/tsl'
import { heightAt } from '../elevation.ts'
import { footprint, hasDoor, isSite, objectCells, relativeTo, type Ground, type WorldMap } from '../world.ts'
import { gustShader } from './air.ts'
import { petals } from './garden.ts'
import { pick, rand, random, resetSeed, TAU } from './geometry.ts'
import { grassWake, wakeSpan } from './grass-wake.ts'
import { field } from './land.ts'
import { clamp } from './world.ts'

const bend = wgslFn<[T.Node, T.Node, T.Node, T.Node, T.Node]>(`
  fn bendGrass(p: vec3f, root: vec4f, growth: vec3f, wake: vec4f, clock: f32) -> vec4f {
    let local = mat2x2f(growth.xy, vec2f(-growth.y, growth.x)) * p.xz;
    let gust = gustAt(root.xyz, clock);
    let ripple = sin(4.*root.z + 1.7*root.x - 7.*clock + p.x*2.);
    let wind = (gust - .24)*(.68 + .10*ripple) + .046*ripple;
    let weight = smoothstep(.02, .82, wake.z);
    let push = wake.xy*2. - wake.zz;
    let lean = vec2f(-.23,.97)*wind*(1. - weight) + push*.96;
    let h = p.y * root.w;
    let xz = root.xz + local + lean*h*(.31 + .69*p.y);
    let y = root.y + h*(1. - .36*wind*wind - .76*weight);
    let tone = growth.z*(.87 + .39*gust - .47*weight);
    return vec4f(xz.x, y, xz.y, tone);
  }
  ${gustShader}
`)

function grassMaterial(clock: T.Node, wake: ReturnType<typeof grassWake>) {
  const root = attribute('grassRoot', 'vec4')
  const growth = attribute('growth', 'vec3')
  const uv = root.xz.sub(uniform(wake.origin)).div(wakeSpan)
  const contact = texture(wake.field, uv).level(float(0))
  const plant = bend(positionLocal, root, growth, contact, clock).toVar()
  const material = new T.MeshStandardNodeMaterial({ side: T.DoubleSide, roughness: 1, vertexColors: true })
  material.positionNode = plant.xyz
  material.outputNode = vec4(output.rgb, .52)
  material.normalNode = normalViewGeometry
  material.colorNode = varying(plant.w.mul(attribute('pigment', 'vec3')))
  return material
}

function tuft(accent: 'grass' | 'seed' | 'flower') {
  const points: number[] = [], colors: number[] = [], normals: number[] = [], index: number[] = []
  function vertex(x: number, y: number, z: number, light: number) {
    points.push(x, y, z)
    colors.push(light, light, light)
    normals.push(0, 1, 0)
    return points.length / 3 - 1
  }
  if (accent === 'grass') {
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4
      const u = Math.cos(a), v = Math.sin(a)
      const length = 1.08 - i * .071
      const reach = .06 + .089 * i
      const width = .086 + .01 * (i % 3)
      function edge(t: number, w: number, light: number) {
        const r = reach * (.18 + .82 * t * t)
        return vertex(r * u - w * v, t * length, r * v + w * u, light)
      }
      const k = edge(0, -width, .44)
      edge(0, width, .44)
      edge(.51, -width * .79, .9)
      edge(.51, width * .79, .9)
      edge(1, 0, 1.31)
      index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4)
    }
  } else {
    const flower = accent === 'flower'
    vertex(-.014, 0, .014, .19)
    vertex(.014, 0, -.014, .19)
    vertex(.08, .83, .05, .48)
    index.push(0, 1, 2)
    if (flower) {
      const center = vertex(.08, .81, .05, .74)
      for (let i = 0; i < 5; i++) {
        const a = i * TAU / 5
        const petal = (b: number) => vertex(.08 + .14 * Math.cos(b), .89, .05 + .14 * Math.sin(b), 1.1)
        index.push(center, petal(a), petal(a + .99))
      }
    } else {
      vertex(.08, .75, .05, .5)
      vertex(.15, .86, .05, .95)
      vertex(.07, .88, .09, .94)
      vertex(.16, 1, .1, 1.28)
      index.push(3, 4, 5, 4, 5, 6)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(index)
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return geometry
}

function patch(shape: T.BufferGeometry, material: T.Material, group: T.Group) {
  const bounds = new T.Box3()
  const roots: number[] = [], growth: number[] = [], pigments: number[] = []
  const color = new T.Color()
  const point = new T.Vector3()
  function add(x: number, y: number, z: number, height: number, spread: number, pigment: number) {
    const angle = random() * TAU
    roots.push(x, y - .018, z, height)
    growth.push(Math.cos(angle) * spread, Math.sin(angle) * spread, rand(.84, 1.14))
    color.setHex(pigment)
    pigments.push(color.r, color.g, color.b)
    bounds.expandByPoint(point.set(x, y, z))
  }
  function finish() {
    if (!roots.length) return
    const geo = new T.InstancedBufferGeometry()
    geo.setIndex(shape.index)
    for (const [key, value] of Object.entries(shape.attributes)) geo.setAttribute(key, value)
    geo.setAttribute('grassRoot', new T.InstancedBufferAttribute(new Float32Array(roots), 4))
    geo.setAttribute('growth', new T.InstancedBufferAttribute(new Float32Array(growth), 3))
    geo.setAttribute('pigment', new T.InstancedBufferAttribute(new Float32Array(pigments), 3))
    geo.instanceCount = roots.length / 4
    geo.boundingSphere = bounds.getBoundingSphere(new T.Sphere())
    geo.boundingSphere.radius += 1.4
    const mesh = new T.Mesh(geo, material)
    mesh.receiveShadow = true
    group.add(mesh)
  }
  return { add, finish }
}

type Patch = ReturnType<typeof patch>
const directions = [[-1, 0], [1, 0], [0, -1], [0, 1]]
const greens = [0x627750, 0x677951, 0x738459, 0x64794e, 0x596d49]
const sage = [0x556c4c, 0x506949, 0x617752, 0x697e59]
const straw = [0xaba279, 0xb8ad87, 0x949562]

export function grass(group: T.Group, map: WorldMap, at: (x: number, z: number) => Ground, clock: T.Node) {
  const wake = grassWake()
  const material = grassMaterial(clock, wake)
  const blades = tuft('grass'), seed = tuft('seed'), flower = tuft('flower')
  const cells = objectCells(map)
  const rows = map.terrain, width = rows[0].length

  function habitat(x: number, z: number) {
    const kind = rows[z][x]
    if (!'gds'.includes(kind)) return
    const object = cells.get(z * width + x)
    if (object?.kind === 'stonehead') return 'ruin'
    if (object && object.kind !== 'fence') return
    let margin = object?.kind === 'fence'
    let shore = false, paved = false, worn = false
    for (const [dx, dz] of directions) {
      const adjacent = rows[z + dz]?.[x + dx]
      if (!adjacent) continue
      if (adjacent === 'w') shore = true
      if (adjacent === 'p') paved = true
      if (adjacent === 'd') worn = true
      const near = cells.get((z + dz) * width + x + dx)
      if (!near) continue
      if (isSite(near.kind) || near.kind === 'corn') return
      if (near.kind === 'stonehead' && kind === 'g') return 'ruin'
      if (near.kind === 'fence' || footprint(near.kind) > 1) margin = true
      if (hasDoor(near.kind)) {
        const local = relativeTo(near, x, z)
        if (local.z > 0 && Math.abs(local.x) <= 1) return
      }
    }
    if (shore) return 'bank'
    if (paved || margin) return 'verge'
    if (kind === 'g') return worn ? 'verge' : 'meadow'
  }

  function plant(x: number, z: number, tufts: Patch, stems: Patch, flowers: Patch) {
    const area = habitat(x, z)
    if (!area) return
    resetSeed(x, z, 631)
    const bank = area === 'bank', verge = area === 'verge', ruin = area === 'ruin'
    if ((bank && random() < .23) || (verge && random() < .29)) return
    const count = bank ? Math.round(rand(6, 13)) : verge ? Math.round(rand(3, 7)) : 16
    const bloom = random() < (verge ? .13 : .052) ? pick(petals) : 0
    const kind = rows[z][x]
    for (let i = 0; i < count; i++) {
      const u = x + rand(-.47, .47), v = z + rand(-.47, .47)
      const plot = field(u + .5, v + .5)
      const lush = clamp((plot - .22) * 1.9, 0, 1)
      if (area === 'meadow' && random() > .4 + .66 * lush) continue
      if (at(u + .5, v + .5) !== kind) continue
      if (area !== 'meadow' && directions.some(([dx, dz]) => at(u + .5 + dx * .19, v + .5 + dz * .19) === 'p')) continue
      const y = heightAt(map, u, v)
      const height = (ruin ? .62 + .46 * lush : bank ? .64 : verge ? .22 : .22 + .38 * lush) * rand(.7, 1.19)
      const spread = Math.min(.48, height * .71 + (verge ? .15 : .09))
      tufts.add(u, y, v, height, spread, pick(bank || plot < .45 ? sage : greens))
      if (bloom && i < 3) flowers.add(u, y, v, height * 1.4, .44, bloom)
      else if (height > .35 && random() < (ruin ? .24 : .065)) stems.add(u, y, v, height * 1.21, .44, pick(straw))
    }
  }

  const side = 8
  for (let top = 0; top < rows.length; top += side) {
    for (let left = 0; left < width; left += side) {
      const tufts = patch(blades, material, group)
      const stems = patch(seed, material, group)
      const flowers = patch(flower, material, group)
      for (let z = top; z < Math.min(top + side, rows.length); z++) {
        for (let x = left; x < Math.min(left + side, width); x++) {
          plant(x, z, tufts, stems, flowers)
        }
      }
      tufts.finish()
      stems.finish()
      flowers.finish()
    }
  }
  return wake
}
