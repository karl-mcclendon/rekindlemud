import * as T from 'three/webgpu'
import type { Point } from './geometry.ts'
import type { Flow } from './river-flow.ts'

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const falloff = (x: number) => Math.max(0, 1 - x * x) ** 2

export function riverField(left: number, top: number, spanX: number, spanZ: number) {
  const maxPixels = 12 * 1024 * 1024 / 4
  const scale = Math.min(24, Math.floor(Math.sqrt(maxPixels / (spanX * spanZ))))
  const width = spanX * scale
  const height = spanZ * scale
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 255
    pixels[i + 1] = 128
  }

  function stamp(a: Point, b: Point, c: Point, level: number, reflection: number) {
    const mirror = reflection ? Math.SQRT1_2 : 0
    const x = (v: Point) => scale * (v[0] - left + (v[1] - level) * mirror) - 0.5
    const z = (v: Point) => scale * (v[2] - top + (v[1] - level) * mirror) - 0.5
    const ax = x(a), az = z(a), bx = x(b), bz = z(b), cx = x(c), cz = z(c)
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
    if (Math.abs(det) < 1e-6) return
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx)))
    const x1 = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx)))
    const z0 = Math.max(0, Math.ceil(Math.min(az, bz, cz)))
    const z1 = Math.min(height - 1, Math.floor(Math.max(az, bz, cz)))
    for (let j = z0; j <= z1; j++) {
      for (let i = x0; i <= x1; i++) {
        const u = ((bz - cz) * (i - cx) + (cx - bx) * (j - cz)) / det
        const v = ((cz - az) * (i - cx) + (ax - cx) * (j - cz)) / det
        if (u < 0 || v < 0 || u + v > 1 || u * (a[1] - c[1]) + v * (b[1] - c[1]) + c[1] < level) continue
        const k = 4 * (j * width + i)
        if (reflection) pixels[k + 2] = Math.max(pixels[k + 2], reflection)
        else pixels[k] = 0
      }
    }
  }

  function silhouette(points: Point[], level: number, tree = false) {
    for (let i = 1; i < points.length - 1; i++) {
      if (!tree) stamp(points[0], points[i], points[i + 1], level, 0)
      stamp(points[0], points[i], points[i + 1], level, tree ? 255 : 191)
    }
  }

  function obstacle(x: number, z: number, r: number, flow: Flow) {
    const speed = Math.hypot(...flow)
    if (!speed) return
    const dx = flow[0] / speed, dz = flow[1] / speed
    const extent = 8 * r
    const x0 = Math.max(0, Math.floor((x - left - extent) * scale))
    const x1 = Math.min(width, Math.ceil((x - left + extent) * scale))
    const z0 = Math.max(0, Math.floor((z - top - extent) * scale))
    const z1 = Math.min(height, Math.ceil((z - top + extent) * scale))
    for (let j = z0; j < z1; j++) {
      for (let i = x0; i < x1; i++) {
        const k = 4 * (j * width + i)
        const u = ((i + 0.5) / scale + left - x) / r
        const v = ((j + 0.5) / scale + top - z) / r
        const a = u * dz - v * dx
        const b = u * dx + v * dz
        const radius = a * a + b * b
        const down = Math.max(0, b)
        pixels[k + 1] -= 127 * r * a * clamp(1 - radius / 16) / Math.max(0.78, radius)
        const seam = falloff((Math.abs(a) - 0.88 - 0.115 * down) / (0.57 + 0.094 * down))
        const eddy = falloff(a / (1.14 + 0.12 * down)) * 0.57
        const tail = clamp(b + 1.26) * falloff(down / 7.6)
        const boil = falloff((Math.sqrt(radius) - 1) / 0.78) * (1 - 0.47 * clamp(b + 0.09))
        pixels[k + 3] = Math.max(pixels[k + 3], 255 * (seam + eddy) * tail, 255 * boil)
      }
    }
  }

  function bake() {
    for (const step of [1, -1]) {
      const row = step * width * 4
      for (let z = step > 0 ? 1 : height - 2; z > 0 && z < height - 1; z += step) {
        for (let x = step > 0 ? 1 : width - 2; x > 0 && x < width - 1; x += step) {
          const k = 4 * (z * width + x)
          pixels[k] = Math.min(pixels[k], pixels[k - step * 4] + 5, pixels[k - row] + 5,
            pixels[k - row - 4] + 7, pixels[k - row + 4] + 7)
        }
      }
    }
    for (let i = 0; i < pixels.length; i += 4) pixels[i] *= 255 / (10 * scale)
    const texture = new T.DataTexture(new Uint8Array(pixels.buffer), width, height)
    texture.magFilter = texture.minFilter = T.LinearFilter
    texture.needsUpdate = true
    return texture
  }

  return { silhouette, obstacle, bake }
}
