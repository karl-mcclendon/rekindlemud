import * as T from 'three/webgpu'
import { heightAt } from '../elevation.ts'
import type { Tile } from '../protocol.ts'
import { objectCells, type WorldMap } from '../world.ts'
import { rand, resetSeed, type Point } from './geometry.ts'

export function mountains(map: WorldMap) {
  const rows = map.terrain
  const width = rows[0].length
  const depth = rows.length
  const stride = width + 1
  const distance = new Float32Array(stride * (depth + 1)).fill(12)
  for (let z = 0; z < depth; z++)
    for (let x = 0; x < width; x++) {
      if (rows[z][x] === 'm') continue
      const i = z * stride + x
      distance[i] = distance[i + 1] = distance[i + stride] = distance[i + stride + 1] = 0
    }
  for (const step of [1, -1]) {
    const dz = step * stride
    for (let z = step > 0 ? 0 : depth; z >= 0 && z <= depth; z += step) {
      for (let x = step > 0 ? 0 : width; x >= 0 && x <= width; x += step) {
        const i = z * stride + x
        if (x !== (step > 0 ? 0 : width)) distance[i] = Math.min(distance[i], distance[i - step] + 1)
        if (z === (step > 0 ? 0 : depth)) continue
        distance[i] = Math.min(distance[i], distance[i - dz] + 1,
          x > 0 ? distance[i - dz - 1] + 1.414 : 12, x < width ? distance[i - dz + 1] + 1.414 : 12)
      }
    }
  }

  const points: Point[] = []
  for (let z = 0; z <= depth; z++)
    for (let x = 0; x <= width; x++) {
      const d = Math.min(distance[z * stride + x], x, z, width - x, depth - z)
      if (!d) {
        points.push([x - 0.5, -0.035, z - 0.5])
        continue
      }
      resetSeed(x, z, 7139)
      const ridge = Math.abs(Math.sin(0.27 * x + 0.31 * z) + Math.sin(0.35 * z - 0.45 * x))
      const height = Math.min(6.5, d) * (1.04 + 0.57 * ridge) + rand(-0.41, 0.52)
      points.push([x - 0.5 + rand(-0.22, 0.22), height, z - 0.5 + rand(-0.22, 0.22)])
    }

  const starts = new Uint32Array(width * depth + 1)
  const positions: number[] = []
  const colors: number[] = []
  const stone = new T.Color(0x625d55)
  const granite = new T.Color(0x848791)
  const ice = new T.Color(0xe4eef1)
  const color = new T.Color()
  function face(a: Point, b: Point, c: Point) {
    const snow = rand(4.1, 6.8)
    const light = rand(0.78, 1.19)
    for (const [x, y, z] of [a, b, c]) {
      positions.push(x, heightAt(map, x, z) + y, z)
      color.copy(stone).lerp(granite, T.MathUtils.smoothstep(y, 0, 3.7))
        .lerp(ice, T.MathUtils.smoothstep(y, snow - 0.6, snow + 0.6)).multiplyScalar(light)
      colors.push(color.r, color.g, color.b)
    }
  }
  for (let z = 0; z < depth; z++)
    for (let x = 0; x < width; x++) {
      starts[z * width + x] = positions.length
      if (rows[z][x] !== 'm') continue
      resetSeed(x, z, 9812)
      const i = z * stride + x
      const a = points[i]
      const b = points[i + stride]
      const c = points[i + stride + 1]
      const d = points[i + 1]
      if (Math.max(a[1], b[1], c[1], d[1]) < 0) {
        const peak: Point = [x + rand(-0.2, 0.2), rand(0.55, 1.35), z + rand(-0.2, 0.2)]
        face(a, b, peak)
        face(b, c, peak)
        face(c, d, peak)
        face(d, a, peak)
      } else if (a[1] + c[1] > b[1] + d[1]) {
        face(a, b, c)
        face(a, c, d)
      } else {
        face(a, b, d)
        face(b, c, d)
      }
    }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  const material = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 })
  const mesh = new T.Mesh(geometry, material)
  mesh.receiveShadow = mesh.castShadow = true
  starts[width * depth] = positions.length
  const vertices = geometry.getAttribute('position').array
  const ray = new T.Ray(new T.Vector3(), new T.Vector3(-1, -Math.SQRT2, -1).normalize())
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), hit = new T.Vector3()
  geometry.computeBoundingBox()
  const top = geometry.boundingBox!.max.y + 1
  const occupied = objectCells(map)
  function accessible(x: number, z: number) {
    const kind = rows[z]?.[x]
    return kind && kind !== 'm' && kind !== 'w' && !occupied.has(z * width + x)
  }

  function pick(ground: { x: number; y: number; z: number }, player: Tile) {
    const rise = (top - ground.y) * Math.SQRT1_2
    ray.origin.set(ground.x + rise, top, ground.z + rise)
    let highest = ground.y - .05
    let tile: Tile | undefined
    for (let x = Math.min(width - 1, Math.ceil(ray.origin.x)); x >= Math.max(0, ground.x - 1); x--) {
      const center = Math.round(ground.z + x - ground.x)
      for (let z = Math.max(0, center - 1); z <= Math.min(depth - 1, center + 1); z++) {
        const index = z * width + x
        for (let i = starts[index]; i < starts[index + 1]; i += 9) {
          a.fromArray(vertices, i)
          b.fromArray(vertices, i + 3)
          c.fromArray(vertices, i + 6)
          if (ray.intersectTriangle(a, b, c, true, hit) && hit.y > highest) {
            highest = hit.y
            tile = { x, z }
          }
        }
      }
    }
    if (!tile) return
    const dx = player.x - tile.x, dz = player.z - tile.z
    const steps = Math.max(Math.abs(dx), Math.abs(dz))
    for (let step = 0; step < steps; step++) {
      const x = tile.x + Math.round(step * dx / steps)
      const z = tile.z + Math.round(step * dz / steps)
      if (rows[z][x] !== 'm') return
      if (accessible(x - 1, z) || accessible(x + 1, z) || accessible(x, z - 1) || accessible(x, z + 1))
        return { x, z }
    }
  }
  return { mesh, pick }
}
