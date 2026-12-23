import * as T from 'three/webgpu'
import { attribute, output, positionLocal, positionWorld, sampler, texture, uniform, vec4, wgslFn } from 'three/tsl'
import type { terrainSurface } from '../terrain.ts'
import type { WorldMap } from '../world.ts'
import { rand, random, resetSeed, Shapes, type Point } from './geometry.ts'
import { foliage } from './boughs.ts'
import type { FoliageMotion } from './foliage-motion.ts'
import { rocks } from './river-bank.ts'
import type { Pier } from './bridges.ts'
import { crossings } from './crossings.ts'
import { currents } from './river-flow.ts'
import { riverField } from './river-field.ts'
import { basins, edges } from './river-shore.ts'
import shader from './river.wgsl?raw'

type Surface = ReturnType<typeof terrainSurface>
const stream = wgslFn<[T.Node, T.Node, T.Node, T.Node, T.Node, T.Node]>(shader)
const waves = wgslFn<[T.Node, T.Node, T.Node]>(`
  fn waves(pos: vec3f, clock: f32, flow: vec2f) -> vec3f {
    let speed = length(flow);
    let still = .006*sin(2.1*pos.x+1.4*pos.z)*cos(1.5*clock)+.004*sin(2.5*pos.z-1.2*pos.x)*cos(2.3*clock);
    let phase = fract(vec2f(clock * .5) + vec2f(0.,.5));
    let x = pos.x - 3.2 * flow.x * (phase - .5);
    let z = pos.z - 3.2 * flow.y * (phase - .5);
    let y = .017*sin(.93*x+2.47*z) + .011*sin(2.63*x-1.74*z) + .006*sin(4.9*z-.8*x);
    return pos + vec3f(0., mix(still, mix(y.x, y.y, abs(2.*phase.x-1.)), speed), 0.);
  }
`)

export function river(motion: FoliageMotion, map: WorldMap, ground: Surface, group: T.Group, bridges: ReadonlySet<number>, piers: Pier[]) {
  const rows = map.terrain, width = rows[0].length, height = rows.length
  const { wet, left, right, top, bottom, level } = basins(rows, ground)
  if (right < 0) return { update() {}, dispose() {} }
  const current = currents(rows, ground)
  function clearance(x: number, z: number) {
    const [u, v] = current(x, z)
    const speed = Math.hypot(u, v)
    if (speed < 0.5) return 1
    let span = 0
    for (const side of [-1, 1]) {
      for (let d = 0.25; d <= 8; d += 0.5) {
        const a = x + 0.5 + side * d * v / speed, b = z + 0.5 - side * d * u / speed
        if (a < 0 || b < 0 || a >= width || b >= height || ground.at(a, b) !== 'w') break
        span += 0.5
      }
    }
    return Math.min(1, Math.max(0.23, (span - 1.4) / 6.3))
  }
  const bounds = new T.Vector4(left - 3, top - 3, right - left + 6, bottom - top + 6)
  const field = riverField(bounds.x, bounds.y, bounds.z, bounds.w)
  const clear = crossings(group, map, bridges, piers, field, current, level)
  const trees = map.objects.filter(o => o.kind === 'firetree')
  function obscuresTrunk(x: number, z: number) {
    return trees.some(t => {
      const dx = x - t.x, dz = z - t.z
      return dx + dz > 0 && dx + dz < 5.6 && Math.abs(dx - dz) < 2.8
    })
  }
  function nearBridge(x: number, z: number, radius: number) {
    if (!bridges.size) return false
    for (let j = Math.max(0, z - radius); j <= Math.min(height - 1, z + radius); j++) {
      for (let i = Math.max(0, x - radius); i <= Math.min(width - 1, x + radius); i++) {
        if (bridges.has(j * width + i)) return true
      }
    }
    return false
  }
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.89 })
  const time = uniform(0)
  const canopy = foliage(motion)
  const side = 16
  for (let z0 = top; z0 <= bottom; z0 += side) {
    for (let x0 = left; x0 <= right; x0 += side) {
      const bank = new Shapes('water')
      const { fir, slab, boulder, finish } = rocks(bank, field, current)
      const indices: number[] = []
      const stride = 2 * side + 1
      const used = new Uint8Array(stride * stride)
      const velocities = new Float32Array(stride * stride * 2)
      for (let z = z0; z < Math.min(z0 + side, bottom + 1); z++) {
        for (let x = x0; x < Math.min(x0 + side, right + 1); x++) {
          if (!wet[z * width + x]) continue
          resetSeed(x, z, 1284)
          let tree = random()
          resetSeed(x, z, 4381)
          const base = 2 * ((z - z0) * stride + x - x0)
          for (let j = 0; j < 3; j++) {
            for (let i = 0; i < 3; i++) {
              const a = base + j * stride + i
              used[a] = 1
              if (i < 2 && j < 2) indices.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1)
            }
          }
          const bed = (level(x, z) + level(x + 1, z) + level(x, z + 1) + level(x + 1, z + 1)) / 4
          let shore = false
          edges(ground, width, x, z, (ax, az, bx, bz, nx, nz) => {
            shore = true
            const wall: Point[] = [[ax, 0, az], [bx, 0, bz], [bx, -1.42, bz], [ax, -1.42, az]]
            bank.face(wall, 0x494950)
            field.silhouette(wall, bed)
            const u = (ax + bx) / 2, v = (az + bz) / 2
            const land = ground.at(u + 0.5 - nx * 0.1, v + 0.5 - nz * 0.1)
            const length = Math.hypot(ax - bx, az - bz)
            if (land === 'p' || bed > -0.5 || random() > length || nearBridge(x, z, 1) || clear.has(z * width + x)) return
            if (ground.at(u + 0.5 + nx * 1.5, v + 0.5 + nz * 1.5) !== 'w') return
            const scale = Math.min(clearance(u + nx * 0.5, v + nz * 0.5), -bed * 0.79) * (land === 's' ? 0.42 : 1)
            const reach = scale * rand(0.28, 1.01)
            const sx = u + reach * nx, sz = v + reach * nz
            slab(sx, sz, nx, nz, scale, bed)
            if (scale > 0.78 && tree < (nx + nz > 0 ? 0.14 : 0.078) && !nearBridge(x, z, 2)
              && !obscuresTrunk(sx, sz)) {
              fir(sx, sz, bed)
              tree = 1
            }
            if (scale < 0.65 || random() > 0.48 || nearBridge(x, z, 2)) return
            const run = rand(1.49, 2.03)
            const a = u + run * nx, b = v + run * nz
            const radius = rand(0.25, 0.59)
            boulder(a, b, radius, bed)
            if (random() < 0.48) boulder(a + 0.26, b + radius, radius * 0.58, bed)
          })
          if (shore || bed > -1.1 || nearBridge(x, z, 1) || clear.has(z * width + x)) continue
          if (random() > 0.081 * Math.hypot(...current(x, z)) || clearance(x, z) < 0.6) continue
          const a = x + rand(-0.31, 0.31), b = z + rand(-0.31, 0.31)
          const radius = rand(0.37, 0.73)
          boulder(a, b, radius, bed)
          if (random() < 0.62) boulder(a + radius, b - radius * 0.6, radius * 0.51, bed)
        }
      }
      if (!indices.length) continue
      finish(group, canopy)
      const geo = new T.PlaneGeometry(side, side, side * 2, side * 2).rotateX(-Math.PI / 2)
      const pos = geo.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        const x = x0 + (i % stride) / 2, z = z0 + Math.floor(i / stride) / 2
        if (!used[i]) {
          pos.setXYZ(i, x0, 0, z0)
          continue
        }
        velocities.set(current(x - 0.5, z - 0.5), i * 2)
        const h = (level(Math.floor(x), Math.floor(z)) + level(Math.ceil(x), Math.floor(z))
          + level(Math.floor(x), Math.ceil(z)) + level(Math.ceil(x), Math.ceil(z))) / 4
        pos.setXYZ(i, x === 0 ? -1 : x === width ? width : x - 0.5, h, z === 0 ? -1 : z === height ? height : z - 0.5)
      }
      geo.setIndex(indices)
      geo.setAttribute('flow', new T.BufferAttribute(velocities, 2))
      const mesh = new T.Mesh(geo, material)
      mesh.receiveShadow = true
      group.add(mesh)
    }
  }

  const baked = field.bake()
  const image = texture(baked)
  const flow = attribute('flow', 'vec2')
  const color = stream(positionWorld, time, image, sampler(image), uniform(bounds), flow)
  material.positionNode = waves(positionLocal, time, flow)
  material.colorNode = color.rgb
  material.emissiveNode = color.rgb.mul(0.18)
  material.outputNode = vec4(output.rgb, 0.9)
  return {
    update(seconds: number) { time.value = seconds },
    dispose() { baked.dispose() },
  }
}
