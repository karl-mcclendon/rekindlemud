import * as T from 'three/webgpu'
import type { Tile } from '../protocol.ts'
import { maxSize, type Species } from '../world.ts'

const samples = 4
export const wakeSpan = 48
const size = wakeSpan * samples
const stride = (maxSize + 2) * samples
const recovery = 1.6

type Bend = { x: number; z: number; dx: number; dz: number; force: number; time: number }

function strength(bend: Bend, time: number) {
  const t = Math.min(1, (time - bend.time) / recovery)
  return bend.force * (1 - t * t * (3 - 2 * t))
}

export function grassWake() {
  const active = new Map<number, Bend>()
  const pixels = new Uint8Array(size * size * 4)
  const field = new T.DataTexture(pixels, size, size)
  field.minFilter = field.magFilter = T.LinearFilter
  field.needsUpdate = true
  const origin = new T.Vector2()

  function press(pos: Tile, kind: Species | undefined, time: number) {
    const radius = samples * (kind === 'bear' ? 0.98 : kind === 'deer' ? 0.74 : 0.64)
    const u = pos.x * samples - 0.5
    const v = pos.z * samples - 0.5
    for (let z = Math.ceil(v - radius); z <= v + radius; z++) {
      for (let x = Math.ceil(u - radius); x <= u + radius; x++) {
        const dx = x - u, dz = z - v
        const d = Math.sqrt(dx * dx + dz * dz)
        if (d >= radius) continue
        const force = 1 - d * d / (radius * radius)
        const key = z * stride + x
        let bend = active.get(key)
        if (!bend) {
          bend = { x, z, dx: 0, dz: 0, force: 0, time }
          active.set(key, bend)
        }
        if (force < strength(bend, time)) continue
        const scale = 1 / Math.max(d, 0.65)
        bend.dx = dx * scale
        bend.dz = dz * scale
        bend.force = force
        bend.time = time
      }
    }
  }

  function update(center: Tile, time: number) {
    if (!active.size) return
    const x = Math.floor(center.x) - wakeSpan / 2, z = Math.floor(center.z) - wakeSpan / 2
    let changed = origin.x !== x || origin.y !== z
    origin.set(x, z)
    if (changed) pixels.fill(0)
    for (const [key, bend] of active) {
      const i = bend.x - origin.x * samples, j = bend.z - origin.y * samples
      if (i < 1 || j < 1 || i >= size - 1 || j >= size - 1) {
        active.delete(key)
        continue
      }
      const k = (j * size + i) * 4
      const force = Math.round(255 * strength(bend, time))
      if (!force) active.delete(key)
      const dx = Math.round((1 + bend.dx) * force * .5), dz = Math.round((1 + bend.dz) * force * .5)
      if (pixels[k] === dx && pixels[k + 1] === dz && pixels[k + 2] === force) continue
      pixels[k] = dx
      pixels[k + 1] = dz
      pixels[k + 2] = force
      changed = true
    }
    if (changed) field.needsUpdate = true
  }

  return { field, origin, press, update }
}
