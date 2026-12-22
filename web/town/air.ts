import * as T from 'three/webgpu'
import { heightAt } from '../elevation.ts'
import type { Tile } from '../protocol.ts'
import { hasDoor, localTile, type WorldMap } from '../world.ts'
import { chimney, type House } from './houses.ts'
import { clamp } from './world.ts'

export function gust(x: number, z: number, time: number) {
  const lag = time - 0.216 * z + 0.047 * x
  const front = 0.5 + 0.5 * Math.sin(1.74 * lag + 0.88 * Math.sin(0.77 * lag) + 0.19 * x)
  return 0.18 + 0.69 * front ** 1.7 + 0.13 * (0.5 + 0.5 * Math.sin(3.24 * lag - 0.21 * x))
}

export const gustShader = `
  fn gustAt(root: vec3f, clock: f32) -> f32 {
    let lag = clock - .216*root.z + .047*root.x;
    let front = .5 + .5*sin(1.74*lag + .88*sin(.77*lag) + .19*root.x);
    return .18 + .69*pow(front, 1.7) + .13*(.5 + .5*sin(3.24*lag - .21*root.x));
  }
`

function cycle(value: number, center: number) {
  return value - 36 * Math.round((value - center) / 36)
}

type Position = Tile & { y: number }

function clearance(player: Position, x: number, y: number, z: number) {
  const dx = x - player.x
  const dz = z - player.z
  const across = Math.abs((dx - dz) * 0.5)
  const vertical = Math.abs((dx + dz) * 0.5 - (y - player.y - 1) * Math.SQRT1_2)
  return clamp(2 * Math.max(across - 0.34, vertical - 0.82), 0, 1)
}

export function air(group: T.Group, map: WorldMap) {
  const flues: Position[] = []
  for (const home of map.objects) {
    if (!hasDoor(home.kind)) continue
    const top = chimney(home.kind as House)
    if (top) flues.push({ ...localTile(home, top.x, top.z), y: heightAt(map, home.x, home.z) + top.y })
  }

  const ribbons = 3
  const steps = 12
  const leaves = 7
  const dust = 46
  const plumeBase = leaves * 4 + dust * 3
  const slots = Math.min(96, flues.length)
  const plumeSize = ribbons * (steps + 1) * 3
  const count = plumeBase + slots * plumeSize
  const positions = new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage)
  const colors = new T.BufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage)
  const smoke = new T.Color(0xb0ad9f)
  const ash = new T.Color(0xf0cc90)
  const greens = [0x6c8255, 0x879b70, 0x536747, 0x6c805e].map(v => new T.Color(v))
  function vertex(i: number, x: number, y: number, z: number, c: T.Color, a: number, tint = 1) {
    positions.setXYZ(i, x, y, z)
    colors.setXYZW(i, c.r * tint, c.g * tint, c.b * tint, a)
  }
  const indices = []
  for (let i = 0; i < 4 * leaves; i += 4) indices.push(i, i + 1, i + 2, i + 2, i + 3, i)
  for (let i = 4 * leaves; i < plumeBase; i++) indices.push(i)
  for (let r = 0; r < slots * ribbons; r++) {
    for (let k = 0; k < steps; k++) {
      const i = plumeBase + 3 * (r * (steps + 1) + k)
      indices.push(i, i + 1, i + 3, i + 3, i + 1, i + 4, i + 1, i + 2, i + 4, i + 4, i + 2, i + 5)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', positions)
  geometry.setAttribute('color', colors)
  geometry.setIndex(indices)
  const material = new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  group.add(mesh)

  function plume(t: number, player: Position, cx: number, cy: number, cz: number, start: number) {
    for (let r = 0; r < ribbons; r++) {
      for (let k = 0; k <= steps; k++) {
        const i = start + 3 * (r * (steps + 1) + k)
        const u = k / steps
        const age = u * 3.55
        const wind = gust(cx, cz, t - age * 0.63)
        const curl = age * 3.3 - t * 3.3 + r * 0.77 + cx
        const drift = u * u * (2.3 + 2.45 * wind) + 0.24 * u * Math.sin(curl * 1.44)
        const x = cx - 0.16 * drift + u * (0.18 * Math.cos(curl) + 0.084 * r)
        const y = cy - 0.04 + u * (4.36 - 0.33 * r) - 0.38 * u * u + 0.25 * u * Math.sin(curl)
        const z = cz + drift + u * (0.42 * Math.sin(curl + 0.62) + 0.16 * r)
        const width = (0.17 + u * 0.49) * (1 + 0.25 * Math.sin(curl * 2)) * (1 - 0.21 * r)
        const bend = u * 0.86
        const opacity = (0.35 - r * 0.075) * (1 - u * u) * (0.81 + 0.19 * Math.sin(curl * 1.57)) * clearance(player, x, y, z)
        for (let edge = -1; edge <= 1; edge++) {
          const w = width * edge
          vertex(i + 1 + edge, x + w * (0.71 - 0.49 * bend), y + w * bend * 0.71, z - w * (0.71 + 0.49 * bend),
            smoke, opacity * (edge === 0 ? 1 : 0.16), 1 + 0.095 * edge)
        }
      }
    }
  }

  function drift(t: number, player: Position) {
    for (let i = 0; i < leaves + dust; i++) {
      const leaf = i < leaves
      const seed = i * 37.571
      const speed = (leaf ? 2.9 : 2.2) + 0.34 * Math.sin(seed)
      const z = cycle(i * 13.751 + speed * t + 0.49 * Math.sin(2.5 * t + seed), player.z)
      const lane = cycle(8.939 * i - t * speed * 0.21, player.x)
      const wind = gust(lane, z, t)
      const x = lane + 0.32 * Math.cos(seed + t * 2.1) + wind * 0.17 * Math.sin(t * 6 + seed)
      const ground = map.terrain[Math.round(z)]?.[Math.round(x)]
      const base = heightAt(map, x, z)
      const distance = Math.max(Math.abs(player.x - x), Math.abs(player.z - z))
      const fade = !ground || ground === 'w' || ground === 'm' ? 0 : clamp((17 - distance) / 4, 0, 1)
      if (!leaf) {
        const j = 4 * leaves + 3 * (i - leaves)
        const w = 0.012 + 0.014 * wind
        const y = base + 0.15 + 0.54 * (1 + Math.sin(seed * 0.43 + 2.3 * t)) + 0.54 * wind
        const a = fade * clearance(player, x, y, z) * 0.36 * wind
        vertex(j, x - w, y - w, z + w, ash, a)
        vertex(j + 1, x + w, y - w, z - w, ash, a)
        vertex(j + 2, x, y + w, z - 3 * w, ash, a)
        continue
      }
      const j = 4 * i
      const lift = 0.098 + 0.95 * wind * wind
      const y = base + 0.091 + lift * Math.abs(Math.sin(2.62 * t + seed)) ** 1.5
      const opacity = fade * clearance(player, x, y, z)
      const theta = t * (4.02 + 0.65 * Math.sin(seed)) + seed
      const w = 0.073 + 0.021 * Math.sin(seed * 0.75)
      const dx = w * Math.cos(theta)
      const dz = w * Math.sin(theta)
      const roll = theta * 1.63
      const sx = dz * 0.46 * Math.cos(roll)
      const sy = w * 0.46 * Math.sin(roll)
      const sz = -dx * 0.46 * Math.cos(roll)
      const h = 0.035 * Math.sin(roll * 0.74)
      const color = greens[i % greens.length]
      vertex(j, x - dx, y + h, z - dz, color, opacity, 0.83)
      vertex(j + 1, x + sx, y + sy, z + sz, color, opacity, 0.52)
      vertex(j + 2, x + dx, y - h, z + dz, color, opacity, 0.98)
      vertex(j + 3, x - sx, y - sy + 0.02, z - sz, color, opacity, 1.26)
    }
  }

  return (time: number, { x, z }: Tile) => {
    const player = { x, y: heightAt(map, x, z), z }
    drift(time, player)
    let visible = 0
    for (const { x, y, z } of flues) {
      if (Math.abs(x - player.x) > 25 || Math.abs(z - player.z) > 25) continue
      plume(time, player, x, y, z, plumeBase + visible * plumeSize)
      if (++visible === slots) break
    }
    if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals()
    geometry.setDrawRange(0, 6 * leaves + 3 * dust + visible * steps * ribbons * 12)
    positions.needsUpdate = colors.needsUpdate = true
  }
}
