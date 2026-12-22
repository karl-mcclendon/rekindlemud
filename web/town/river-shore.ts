import type { terrainSurface } from '../terrain.ts'

type Surface = ReturnType<typeof terrainSurface>

export function basins(rows: string[], ground: Surface) {
  const width = rows[0].length, height = rows.length
  const wet = new Uint8Array(width * height)
  let left = width, right = -1, top = height, bottom = -1
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x
      if (rows[z][x] !== 'w' && !ground.cuts[i]?.some(c => c.kind === 'w')) continue
      wet[i] = 1
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, z)
      bottom = Math.max(bottom, z)
    }
  }

  const levels = new Uint8Array((width + 1) * (height + 1))
  for (let z = top; z < bottom; z++) {
    for (let x = left; x < right; x++) {
      if (!rows[z].startsWith('ww', x) || !rows[z + 1].startsWith('ww', x)) continue
      for (let v = Math.max(0, z - 1); v <= Math.min(height, z + 3); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(width, x + 3); u++) levels[v * (width + 1) + u]++
      }
    }
  }
  const level = (u: number, v: number) => -0.16 - 1.09 * Math.min(1, levels[v * (width + 1) + u] / 10)
  return { wet, left, right, top, bottom, level }
}

export function edges(ground: Surface, width: number, x: number, z: number,
  draw: (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => void) {
  const cuts = ground.cuts[z * width + x]
  const wet = (u: number, v: number) => ground.at(u + 0.5, v + 0.5) === 'w'
  function segment(ax: number, az: number, bx: number, bz: number, diagonal = false) {
    const u = (ax + bx) / 2, v = (az + bz) / 2
    const length = Math.hypot(bx - ax, bz - az)
    if (length < 0.0001) return
    let nx = (bz - az) / length, nz = (ax - bx) / length
    if (!wet(u + nx * 0.0001, v + nz * 0.0001)) {
      if (!diagonal || !wet(u - nx * 0.0001, v - nz * 0.0001)) return
      nx *= -1
      nz *= -1
    } else if (wet(u - nx * 0.0001, v - nz * 0.0001)) return
    draw(ax, az, bx, bz, nx, nz)
  }
  for (const [nx, nz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const ax = x - nx / 2 + nz / 2, az = z - nz / 2 - nx / 2
    const other = ground.cuts[(z - nz) * width + x - nx]
    const breaks = [0, 1]
    if (cuts || other) {
      for (const c of [...(cuts ?? []), ...(other ?? [])]) {
        const dx = c.x - 0.5 - ax, dz = c.z - 0.5 - az
        if (dx * nx + dz * nz === 0) breaks.push(dx || dz ? 1 - c.size : c.size)
      }
      breaks.sort((a, b) => a - b)
    }
    for (let k = 1; k < breaks.length; k++) {
      segment(ax - nz * breaks[k - 1], az + nx * breaks[k - 1], ax - nz * breaks[k], az + nx * breaks[k])
    }
  }
  if (!cuts) return
  for (const c of cuts) {
    const u = c.x - 0.5, v = c.z - 0.5
    const dx = c.dx * c.size, dz = c.dz * c.size
    const breaks = [0, 1]
    for (const other of cuts) {
      if (other === c) continue
      const x = c.x - other.x, z = c.z - other.z
      const a = Math.abs(x + dx) + Math.abs(z) - other.size
      const b = Math.abs(x) + Math.abs(z + dz) - other.size
      if (a * b < 0) breaks.push(a / (a - b))
    }
    breaks.sort((a, b) => a - b)
    for (let k = 1; k < breaks.length; k++) {
      const a = breaks[k - 1], b = breaks[k]
      segment(u + dx * (1 - a), v + dz * a, u + dx * (1 - b), v + dz * b, true)
    }
  }
}
