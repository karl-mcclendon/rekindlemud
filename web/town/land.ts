import * as T from 'three/webgpu'
import { float, Fn, output, texture, vec4 } from 'three/tsl'
import { underBridges } from '../bridges.ts'
import { heightAt, maxHeight } from '../elevation.ts'
import { fenceLinks } from '../fence-links.ts'
import { terrainSurface } from '../terrain.ts'
import { footprint, hasDoor, isSite, isTree, localTile, objectCells, terrainColors, type WorldMap, type Ground, type MapObject } from '../world.ts'
import { ShapeBatch } from './batch.ts'
import { Shapes, rand, random, pick, resetSeed, TAU, tint, type Instance } from './geometry.ts'
import { bridges, type Pier } from './bridges.ts'
import { ashlar } from './hall-craft.ts'
import { mosaic } from './mosaic.ts'
import { corn } from './fields.ts'
import { stoneHead } from './stonehead.ts'
import { prop } from './props.ts'
import { village } from './village.ts'
import { workshop } from './workshops.ts'
import type { RegisterResource } from './resources.ts'
import { mountains } from './mountains.ts'
import { wall, wallLayout } from './walls.ts'

function value(x: number, z: number) {
  let a = Math.imul(x, 374761393) + Math.imul(z + 13, 668265263)
  a = Math.imul(a ^ (a >>> 13), 1274126177)
  return ((a ^ (a >>> 16)) >>> 0) / 4294967296
}

function noise(x: number, z: number) {
  const u = Math.floor(x)
  const v = Math.floor(z)
  const a = (x - u) ** 2 * (3 - 2 * (x - u))
  const b = (z - v) ** 2 * (3 - 2 * (z - v))
  return (
    (value(u, v) * (1 - a) + value(u + 1, v) * a) * (1 - b) + (value(u, v + 1) * (1 - a) + value(u + 1, v + 1) * a) * b
  )
}

export function field(x: number, z: number) {
  return 0.62 * noise(0.19 * x + 0.09 * z, 0.23 * z - 0.08 * x) + 0.38 * noise(0.78 * x, 0.84 * z)
}

const resolution = 14
const draped = new Set(['wall', 'fence', 'wheat', 'corn', 'rock', 'boulder'])
type Surface = ReturnType<typeof terrainSurface>

function tracks(terrain: string[], buildings: Map<number, MapObject>) {
  const width = terrain[0].length
  const lanes = new Float32Array(width * terrain.length)
  function road(x: number, z: number) {
    return terrain[z]?.[x] === 'd' && !buildings.has(z * width + x)
  }
  for (const [dx, dz] of [[1, 0], [0, 1]]) {
    for (let z = 0; z < terrain.length; z++) {
      for (let x = 0; x < width; x++) {
        if (!road(x, z) || road(x - dx, z - dz)) continue
        let n = 1
        while (road(x + n * dx, z + n * dz)) n++
        if (n < 3 || n > 10) continue
        const center = (dx ? x : z) + n * .5
        const u = x + dx * Math.floor(n / 2), v = z + dz * Math.floor(n / 2)
        if (!road(u - 2 * dz, v - 2 * dx) || !road(u + 2 * dz, v + 2 * dx)) continue
        for (let i = 0; i < n; i++) lanes[(z + dz * i) * width + x + dx * i] = dx ? center : -center
      }
    }
  }
  return (x: number, z: number, fleck: number) => {
    const center = lanes[Math.floor(z) * width + Math.floor(x)]
    if (!center) return 0
    const along = center > 0 ? z : x
    const across = center > 0 ? x : z
    const drift = .23 * Math.sin(.52 * along) + .084 * fleck
    const d = Math.abs(Math.abs(across - Math.abs(center) - drift) - .78)
    return Math.max(0, 1 - d * 4.6) * (9 + noise(x * 2.2, z * 2.2) * 23)
  }
}

function surface(world: WorldMap, terrain: string[], ground: Surface, buildings: Map<number, MapObject>) {
  const width = terrain[0].length
  const depth = terrain.length
  const w = width * resolution
  const h = depth * resolution
  const pixels = new Uint8ClampedArray(w * h * 4)
  const ruts = tracks(terrain, buildings)
  const palettes = Object.fromEntries(
    Object.entries(terrainColors).map(([k, v]) => {
      const c = new T.Color(v).convertLinearToSRGB()
      return [k, [255 * c.r, 255 * c.g, 255 * c.b]]
    })
  )
  for (let j = 0; j < h; j++) {
    const z = (j + 0.5) / resolution
    let detail = 1
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) / resolution
      if (world.heights && i % resolution === 0) {
        const u = Math.floor(x), v = Math.floor(z)
        const north = world.heights[v], south = world.heights[v + 1]
        const rise = Math.max(Math.abs(north[u] - south[u + 1]), Math.abs(south[u] - north[u + 1]))
        detail = 1 - 0.4 * T.MathUtils.smoothstep(rise, 0.12, 0.55)
      }
      const grain = value(i, j) - 0.5
      const fleck = noise(x * 4, z * 5) - 0.5
      const sx = x + .22 * fleck + .56 * (noise(x * 1.5, z * 1.5) - .5)
      const sz = z + .16 * grain + .55 * (noise(z * 1.4, x * 1.4) - .5)
      const base = ground.at(x, z)
      const rough = ground.at(sx, sz)
      const kind = base === 'p' || base === 'w' || rough === 'p' || rough === 'w' ? base : rough
      const patch = field(x, z) - 0.5
      const chip = noise(x * 7.7, z * 7.7) - 0.5
      const damp = Math.max(0, -patch - .08 * chip - .12) * 119
      const dirt = kind === 'd'
      const rut = dirt ? ruts(x, z, fleck) : 0
      const fine = (fleck * 22 + grain * 18 + chip * 13) * (kind === 'g' ? detail : 1)
      const light = fine + patch * 47 - damp - rut
      const palette = palettes[kind]
      const k = ((h - j - 1) * w + i) * 4
      pixels[k] = palette[0] + light + (kind === 'g' ? 24 * patch : -damp * .16)
      pixels[k + 1] = palette[1] + light + (kind === 'g' ? 18 * patch : 0)
      pixels[k + 2] = palette[2] + light + (kind === 'g' ? -22 * patch : damp * .44)
      pixels[k + 3] = base === 'w' ? 0 : 255
    }
  }
  const map = new T.DataTexture(new Uint8Array(pixels.buffer), w, h)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = map.wrapT = T.MirroredRepeatWrapping
  map.center.set(0.5, 0.5)
  const margin = world.heights ? 2 : 1
  const span = width + margin, length = depth + margin
  map.repeat.set(span / width, length / depth)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  const geometry = new T.PlaneGeometry(span, length, world.heights ? span : 1, world.heights ? length : 1)
  geometry.rotateX(-Math.PI / 2)
  if (world.heights) {
    const positions = geometry.getAttribute('position')
    for (let z = 0; z <= length; z++) {
      for (let x = 0; x <= span; x++) {
        positions.setY(z * (span + 1) + x, heightAt(world, x - 1.5, z - 1.5))
      }
    }
    geometry.computeVertexNormals()
    const normals = geometry.getAttribute('normal')
    const colors = new T.BufferAttribute(new Float32Array(normals.count * 3).fill(1), 3)
    for (let z = 1; z < depth; z++) {
      for (let x = 1; x < width; x++) {
        if (!terrain[z].startsWith('gg', x - 1) || !terrain[z - 1].startsWith('gg', x - 1)) continue
        const i = (z + 1) * (span + 1) + x + 1
        const aspect = T.MathUtils.clamp(normals.getX(i) * .47 - normals.getZ(i) * .88, -.45, .35)
        colors.setXYZ(i, 1 + .78 * aspect, 1 + .54 * aspect, 1 + .15 * aspect)
      }
    }
    geometry.setAttribute('color', colors)
  }
  const surface = { map, roughness: 1, shadowSide: T.DoubleSide, vertexColors: !!world.heights } as const
  const material = world.heights ? new T.MeshStandardNodeMaterial(surface) : new T.MeshStandardMaterial({ ...surface, alphaTest: 0.5 })
  if (material instanceof T.MeshStandardNodeMaterial) {
    material.alphaTestNode = float(0.5)
    material.castShadowNode = Fn(() => {
      const alpha = texture(map).a
      alpha.lessThanEqual(0.5).discard()
      return vec4(0, 0, 0, alpha)
    })()
    material.outputNode = vec4(output.rgb, .67)
  }
  const mesh = new T.Mesh(geometry, material)
  mesh.position.set((width - 1) / 2, 0, (depth - 1) / 2)
  mesh.receiveShadow = true
  mesh.castShadow = !!world.heights
  return mesh
}

function paving(g: Shapes, x: number, z: number, terrain: string[], ground: Surface) {
  const row = terrain[z]
  const full = row[x] === 'p'
  const cell = z * row.length + x
  const cuts = ground.cuts[cell]
  if (cuts?.length === 2 && cuts.every(c => c.size === 1)) return
  const whole = (d: number) => row[x + d] === 'p' && !ground.cuts[cell + d]?.length
  if (whole(0) && g.cobbles(x, z, whole(-1), whole(1))) return
  for (const a of [-0.25, 0.25]) {
    for (const b of [-0.25, 0.25]) {
      const corner = cuts?.find(c => (full || c.kind === 'p') && 1 + c.dx * a + c.dz * b <= c.size)
      if (!full && !corner) continue
      if (corner && 1 + corner.dx * a + corner.dz * b < corner.size) continue
      const angle = corner ? Math.PI / 4 - Math.atan2(-corner.dz, -corner.dx) + (full ? 0 : Math.PI) : undefined
      g.paver(x + a, z + b, angle)
    }
  }
}

const curbSides = [[0, -1], [0, 1], [-1, 0], [1, 0]]
const curbStone = [0x948b7b, 0x89867e, 0x9a9080, 0x817e78, 0x93897c]
const verge = (kind: Ground) => kind === 'd' || kind === 'g'

function curbs(g: Shapes, x: number, z: number, ground: Surface, width: number, buildings: Map<number, MapObject>) {
  const cell = z * width + x
  if (buildings.has(cell)) return
  resetSeed(x, z, 318)

  function course(u: number, v: number, nx: number, nz: number, left: number, right: number) {
    const offset = nx && nz ? .016 : -.083
    g.local(u, 0, v, Math.atan2(nx, nz), () => {
      function stone(a: number, b: number) {
        const h = rand(.085, .107)
        ashlar(g, (a + b) / 2, -.065, offset, b - a - .014, h + .065, .224, pick(curbStone), rand(.035, .062), .009)
      }
      if (right - left > .9 && random() < .22) {
        const seam = rand(-.12, .12)
        stone(left, seam)
        stone(seam, right)
      } else stone(left, right)
    })
  }

  for (const [nx, nz] of curbSides) {
    if (buildings.has(cell + nz * width + nx)) continue
    const u = x + nx * .5, v = z + nz * .5
    const at = (along: number, out: number) =>
      ground.at(u + .5 + nz * along + nx * out, v + .5 - nx * along + nz * out)
    const edge = (t: number) => at(t, -.01) === 'p' && verge(at(t, .01))
    const left = edge(-.25), right = edge(.25)
    if (!left && !right) continue
    const end = (side: number) => nx && verge(at(side * .51, -.1)) ? side * .3 : side * .5
    course(u, v, nx, nz, left ? end(-1) : 0, right ? end(1) : 0)
  }
  for (const cut of ground.cuts[cell] ?? []) {
    const { dx, dz, size } = cut
    const u = cut.x + dx * size / 2, v = cut.z + dz * size / 2
    const sign = cut.kind === 'p' ? 1 : -1
    if (ground.at(u - sign * dx * .01, v - sign * dz * .01) !== 'p' ||
        !verge(ground.at(u + sign * dx * .01, v + sign * dz * .01))) continue
    const half = size * Math.SQRT1_2
    course(u - .5, v - .5, sign * dx, sign * dz, -half, half)
  }
}

function details(g: Shapes, kind: Ground, x: number, z: number, at: Surface['at']) {
  if (kind === 'd' || kind === 's') {
    if (kind === 'd' && at(x + 3.5, z + 0.5) === 'w' && at(x + 2.5, z + 0.5) !== 'w') {
      for (const dz of [-0.23, 0.23]) {
        if (noise(x, (z + dz) * 0.44) < 0.49 || random() < 0.22) continue
        g.box(x + rand(-0.22, 0.22), 0, z + dz, rand(0.67, 1.37), rand(0.035, 0.068), rand(0.18, 0.31),
          tint(0x625042, 0.28), rand(-0.18, 0.18), rand(-0.05, 0.05))
      }
    }
    const count = kind === 'd' ? 5 : 2
    for (let j = 0; j < count; j++) {
      const u = x + rand(-0.49, 0.49)
      const v = z + rand(-0.49, 0.49)
      if (at(u + 0.5, v + 0.5) !== kind) continue
      const w = rand(0.016, 0.092)
      const d = w * rand(0.42, 1.54)
      if (j === 0 && random() < 0.76) {
        g.rock(u, 0, v, w, w * rand(0.22, 0.83), d, tint(0x695e58, 0.37), rand(0, TAU))
      } else {
        const y = rand(0.002, 0.005)
        g.face([[u-w,y,v], [u-w*.5,y,v-d], [u+w*.8,y,v-d*.52], [u+w,y,v+d*.42], [u,y,v+d]],
          tint(kind === 'd' ? pick([0x847061, 0x9d8979, 0x74665f]) : 0xa69476, 0.23))
      }
    }
  }
}

function obstructs(tree: T.Group, building: MapObject, base: number) {
  const point = new T.Vector3()
  const matrix = new T.Matrix4()
  const radius = footprint(building.kind) / 2 - 1
  const height = building.kind === 'greathall' ? 5.55 : 2.35
  for (const mesh of tree.children) {
    if (!(mesh instanceof ShapeBatch) || !mesh.castShadow) continue
    const vertices = mesh.geometry.getAttribute('position')
    for (let i = 0; i < mesh.geometry.instanceCount; i++) {
      mesh.getMatrixAt(i, matrix)
      for (let j = 0; j < vertices.count; j++) {
        point.fromBufferAttribute(vertices, j).applyMatrix4(matrix)
        const dx = point.x - building.x
        const dz = point.z - building.z
        const near = Math.max(0, dx - radius, dz - radius, (point.y - base - height) * Math.SQRT1_2)
        const far = Math.min(dx + radius, dz + radius, (point.y - base - 0.4) * Math.SQRT1_2)
        if (near < far) return true
      }
    }
  }
  return false
}

export function landscape(
  map: WorldMap,
  addHouse?: (building: MapObject) => void,
  registerObstruction?: (building: MapObject, tree: T.Group) => void,
  registerPlant?: (plant: MapObject, parts: Instance[]) => void,
  addWater?: (map: WorldMap, ground: Surface, group: T.Group, spans: ReadonlySet<number>, piers: Pier[]) => void,
  registerResource?: RegisterResource
) {
  const group = new T.Group()
  const width = map.terrain[0].length
  const depth = map.terrain.length
  const walls = wallLayout(map)
  const fences = fenceLinks(map)
  const height = map.heights ? (x: number, z: number) => heightAt(map, x, z) : undefined
  const piers: Pier[] = []
  const spans = bridges(group, map, piers)
  const terrain = underBridges(map.terrain, spans)
  const ground = terrainSurface(terrain, walls, map.joins)
  const buildings = objectCells({ ...map, objects: map.objects.filter(o => footprint(o.kind) > 1) })
  group.add(surface(map, terrain, ground, buildings))
  if (terrain.some(row => row.includes('w'))) addWater?.({ ...map, terrain }, ground, group, spans, piers)
  const range = map.terrain.some(row => row.includes('m')) ? mountains(map) : undefined
  if (range) group.add(range.mesh)
  const pavingStones = new Shapes(height)
  for (const building of map.objects) {
    if (building.kind !== 'greathall') continue
    const plaza = localTile(building, 0, 10)
    if (terrain[plaza.z]?.[plaza.x] !== 'p' || buildings.has(plaza.z * width + plaza.x)) continue
    resetSeed(building.x, building.z, 17)
    pavingStones.local(building.x, 0, building.z, (building.facing ?? 0) * Math.PI / 2, () => {
      pavingStones.local(0, 0, 9.72, -Math.PI / 4, () => mosaic(pavingStones))
    })
  }
  pavingStones.finish(group)
  const side = 16
  const columns = Math.ceil(width / side)
  const clusters = Array.from({ length: columns * Math.ceil(depth / side) }, (): MapObject[] => [])
  const sightlines = new Map<number, MapObject[]>()
  for (const obj of map.objects) {
    if (addHouse && hasDoor(obj.kind)) {
      addHouse(obj)
      if (registerObstruction) {
        const r = (footprint(obj.kind) - 1) / 2
        const base = heightAt(map, obj.x, obj.z)
        const reach = r + 6 + (height ? Math.ceil((maxHeight - base) * Math.SQRT1_2) : 0)
        for (let z = Math.max(0, obj.z - r); z <= Math.min(depth - 1, obj.z + reach); z++) {
          for (let x = Math.max(0, obj.x - r); x <= Math.min(width - 1, obj.x + reach); x++) {
            const extra = Math.max(x - obj.x, z - obj.z) - r - 6
            if (height && extra > 0 && extra > Math.ceil((height(x, z) - base) * Math.SQRT1_2)) continue
            const key = z * width + x
            const nearby = sightlines.get(key)
            if (nearby) nearby.push(obj)
            else sightlines.set(key, [obj])
          }
        }
      }
      continue
    }
    const cell = Math.floor(obj.z / side) * columns + Math.floor(obj.x / side)
    clusters[cell].push(obj)
  }
  for (const [cell, objects] of clusters.entries()) {
    const g = new Shapes(height)
    const left = (cell % columns) * side
    const top = Math.floor(cell / columns) * side
    for (let z = top; z < Math.min(top + side, depth); z++) {
      for (let x = left; x < Math.min(left + side, width); x++) {
        resetSeed(x, z)
        const kind = terrain[z][x] as Ground
        const cuts = ground.cuts[z * width + x]
        if (kind === 'p' || cuts?.some(c => c.kind === 'p')) {
          paving(g, x, z, terrain, ground)
          curbs(g, x, z, ground, width, buildings)
        }
        details(g, kind, x, z, ground.at)
      }
    }
    for (const object of objects) {
      const { kind, x, z, facing } = object
      const nearby = sightlines.get(z * width + x)
      if (nearby && registerObstruction && isTree(kind)) {
        const tree = new T.Group()
        const shapes = new Shapes(height)
        resetSeed(x, z, 713)
        const parts = shapes.instances(() => shapes.upright(x, z, () => prop(shapes, kind, x, z)))
        shapes.finish(tree)
        const blocked = nearby.filter(building => obstructs(tree, building, heightAt(map, building.x, building.z)))
        if (blocked.length) {
          group.add(tree)
          registerPlant?.(object, parts)
          for (const building of blocked) registerObstruction(building, tree)
          continue
        }
      }
      resetSeed(x, z, 713)
      const draw = () => {
        if (kind === 'wall') wall(g, walls, x, z)
        else if (kind === 'corn') g.local(x, 0, z, (facing ?? 0) * Math.PI / 2, () => corn(g))
        else if (kind === 'stonehead') g.local(x, 0, z, (facing ?? 0) * Math.PI / 2, () => stoneHead(g))
        else if (isSite(kind)) workshop(g, kind, x, z, facing, registerResource)
        else if (registerPlant && (isTree(kind) || kind === 'bush')) registerPlant(object, g.instances(() => prop(g, kind, x, z)))
        else if (!village(g, kind, x, z, facing, fences)) prop(g, kind, x, z)
      }
      if (draped.has(kind)) draw()
      else if (kind === 'cart' || kind === 'crate' || kind === 'woodpile') g.onSlope(x, z, draw)
      else g.upright(x, z, draw)
    }
    g.finish(group)
  }
  return Object.assign(group, { mountainAt: range?.pick, groundAt: ground.at })
}
