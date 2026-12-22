import type { terrainSurface } from '../terrain.ts'

type Surface = ReturnType<typeof terrainSurface>
export type Flow = readonly [number, number]

function channelSpeeds(breadth: Int32Array) {
  const length = breadth.length
  const typical = breadth.slice().sort()[Math.floor(length / 3)]
  const radius = Math.max(1, Math.round(typical / 2))
  const speed = new Float32Array(length).fill(1)
  const area = new Int32Array(length + 1)
  for (let i = 0; i < length; i++) area[i + 1] = area[i] + breadth[i]
  for (let i = 0; i < length; i++) {
    const start = Math.max(0, i - radius), end = Math.min(length, i + radius + 1)
    if (area[end] - area[start] < 1.75 * typical * (end - start)) continue
    for (let j = Math.max(0, i - 2 * radius); j <= Math.min(length - 1, i + 2 * radius); j++) {
      speed[j] = Math.min(speed[j], Math.max(0, Math.abs(i - j) / radius - 1))
    }
  }
  for (let start = 0; start < length;) {
    if (!speed[start]) {
      start++
      continue
    }
    let end = start + 1
    while (speed[end]) end++
    if (end - start < Math.max(7, 2 * typical)) speed.fill(0, start, end)
    start = end
  }
  return speed
}

function waterways(rows: string[], ground: Surface) {
  const width = rows[0].length, height = rows.length
  const links: number[][] = new Array(width * height)
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      if (rows[z][x] !== 'w') continue
      const neighbors: number[] = []
      links[z * width + x] = neighbors
      for (let v = Math.max(0, z - 1); v <= Math.min(height - 1, z + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) {
          if (rows[v][u] !== 'w' || (u === x && v === z)) continue
          if (u !== x && v !== z && rows[z][u] !== 'w' && rows[v][x] !== 'w') {
            const cornerX = Math.max(u, x), cornerZ = Math.max(v, z)
            const joined = ground.cuts[z * width + u]?.some(c => c.kind === 'w' && c.x === cornerX && c.z === cornerZ)
            if (!joined) continue
          }
          neighbors.push(v * width + u)
        }
      }
    }
  }

  return links
}

export function currents(rows: string[], ground: Surface) {
  const width = rows[0].length, height = rows.length
  const links = waterways(rows, ground)
  const dx = new Float32Array(links.length), dz = new Float32Array(links.length)
  const first = new Int32Array(links.length).fill(-1)
  const last = new Int32Array(links.length).fill(-1)
  function distances(start: number, distance: Int32Array) {
    const queue = [start]
    distance[start] = 0
    for (const cell of queue) {
      for (const neighbor of links[cell]) {
        if (distance[neighbor] !== -1) continue
        distance[neighbor] = distance[cell] + 1
        queue.push(neighbor)
      }
    }
    return queue
  }

  for (let i = 0; i < links.length; i++) {
    if (!links[i] || first[i] !== -1) continue
    const component = distances(i, first)
    if (component.length < 8) continue
    const a = component[component.length - 1]
    for (const cell of component) first[cell] = -1
    const basin = distances(a, first)
    const b = basin[basin.length - 1]
    const length = first[b] + 1
    const meanWidth = basin.length / length
    if (length < 8 || length < 3 * meanWidth) continue
    distances(b, last)
    const station = (cell: number) => Math.round((first[cell] - last[cell] + length - 1) / 2)
    const breadth = new Int32Array(length)
    const x = new Float32Array(length), z = new Float32Array(length)
    for (const cell of basin) {
      const s = station(cell)
      breadth[s]++
      x[s] += cell % width
      z[s] += Math.floor(cell / width)
    }
    for (let s = 0; s < length; s++) {
      x[s] /= breadth[s]
      z[s] /= breadth[s]
    }
    const speed = channelSpeeds(breadth)
    const east = b % width - a % width, south = Math.floor(b / width) - Math.floor(a / width)
    const sign = Math.sign(speed[0] - speed[length - 1]) || Math.sign(Math.abs(east) > Math.abs(south) ? east : south)
    const vx = new Float32Array(length), vz = new Float32Array(length)
    for (let s = 0; s < length; s++) {
      if (!speed[s]) continue
      const reach = Math.max(2, Math.min(6, Math.round(breadth[s] * 0.6)))
      let u = 0, v = 0
      for (let j = Math.max(0, s - reach); j <= Math.min(length - 1, s + reach); j++) {
        const weight = (j - s) * (reach + 1 - Math.abs(j - s))
        u += (x[j] - x[s]) * weight
        v += (z[j] - z[s]) * weight
      }
      const scale = sign * speed[s] / (Math.hypot(u, v) || 1)
      vx[s] = u * scale
      vz[s] = v * scale
    }
    for (const cell of basin) {
      const s = station(cell)
      dx[cell] = vx[s]
      dz[cell] = vz[s]
    }
  }

  return (x: number, z: number): Flow => {
    let u = 0, v = 0, total = 0
    for (let j = Math.max(0, Math.floor(z)); j <= Math.min(height - 1, Math.ceil(z)); j++) {
      for (let i = Math.max(0, Math.floor(x)); i <= Math.min(width - 1, Math.ceil(x)); i++) {
        const k = j * width + i
        if (!links[k]) continue
        const weight = (1 - Math.abs(i - x)) * (1 - Math.abs(j - z))
        u += dx[k] * weight
        v += dz[k] * weight
        total += weight
      }
    }
    return total ? [u / total, v / total] : [0, 0]
  }
}
