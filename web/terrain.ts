import { joinModes, type Ground, type Join } from './world.ts'
import { wallLinks } from './wall-links.ts'

const crossingPriority = 'gwsdp'
const transitionPriority = 'wpgds'

export type TerrainCorner = {
  x: number
  z: number
  dx: -1 | 1
  dz: -1 | 1
  size: number
  kind: Ground
}

function crosses(rows: string[], x: number, z: number, a: string, b: string) {
  let balance = 0
  for (let j = Math.max(0, z - 2); j < Math.min(rows.length, z + 2); j++)
    for (let i = Math.max(0, x - 2); i < Math.min(rows[j].length, x + 2); i++) {
      if (rows[j][i] === a) balance++
      if (rows[j][i] === b) balance--
    }
  return balance ? balance < 0 : crossingPriority.indexOf(a) > crossingPriority.indexOf(b)
}

function overrides(rows: string[], joins?: Join[]) {
  const modes = new Map<number, Join['mode']>()
  for (const { x, z, mode } of joins ?? []) {
    if (joinModes(rows, x, z).includes(mode)) modes.set(z * rows[0].length + x, mode)
  }
  return modes
}

function cellIndex(c: TerrainCorner, width: number) {
  const x = c.dx > 0 ? c.x : c.x - 1
  const z = c.dz > 0 ? c.z : c.z - 1
  return z * width + x
}

function shoreStep(rows: string[], x: number, z: number, dx: number, dz: number, kind: string) {
  const tx = dx > 0 ? x : x - 1
  const tz = dz > 0 ? z : z - 1
  const other = rows[tz][tx]
  if (kind !== 'w' && other !== 'w') return false
  return (
    (rows[tz][tx + dx] === other && rows[tz - dz][tx + dx] === other) ||
    (rows[tz + dz]?.[tx] === other && rows[tz + dz][tx - dx] === other)
  )
}

function cornersFor(rows: string[], walls: unknown[][] | undefined, modes: Map<number, Join['mode']>) {
  const corners: TerrainCorner[] = []
  const banks: TerrainCorner[] = []
  const tips = new Set<number>()
  const width = rows[0].length

  function diagonal(x: number, z: number, dx: number, dz: number) {
    const kind = rows[z][x]
    return rows[z + dz]?.[x + dx] === kind && rows[z + dz][x] !== kind && rows[z][x + dx] !== kind
  }

  function fill(x: number, z: number, dx: -1 | 1, dz: -1 | 1, kind: string, background: string, mixed: boolean) {
    const tx = dx > 0 ? x : x - 1
    const tz = dz > 0 ? z : z - 1
    const parallel = mixed && (diagonal(tx, tz, -dx, dz) || diagonal(tx, tz, dx, -dz))
    const size = kind === 'p' || background === 'p' ? 0.5 : parallel ? 1 - Math.SQRT1_2 : Math.SQRT1_2
    corners.push({ x, z, dx, dz, size, kind: kind as Ground })
    if (parallel) return
    for (const [i, j] of [[x + dx, z], [x, z + dz]]) {
      const key = j * width + i
      if (i <= 0 || j <= 0 || i >= width || j >= rows.length || tips.has(key) || modes.has(key)) continue
      const u = dx > 0 ? i : i - 1
      const v = dz > 0 ? j : j - 1
      if (
        rows[v][u] !== background ||
        rows[v - dz][u] !== background ||
        rows[v][u - dx] !== background ||
        rows[v - dz][u - dx] !== kind
      )
        continue
      tips.add(key)
      corners.push({
        x: i,
        z: j,
        dx: dx > 0 ? -1 : 1,
        dz: dz > 0 ? -1 : 1,
        size: 1 - size,
        kind: background as Ground,
      })
    }
  }

  for (let z = 1; z < rows.length; z++) {
    for (let x = 1; x < width; x++) {
      const nw = rows[z - 1][x - 1]
      const ne = rows[z - 1][x]
      const sw = rows[z][x - 1]
      const se = rows[z][x]
      if (nw === ne && nw === sw && nw === se) continue
      if (nw !== se && ne !== sw) continue
      const mode = modes.get(z * width + x)
      if (mode === 'square') continue
      if (nw === ne || nw === sw || se === ne || se === sw) {
        const kind = nw === se ? nw : ne
        const dx = nw !== kind || sw !== kind ? -1 : 1
        const dz = nw !== kind || ne !== kind ? -1 : 1
        if (mode || shoreStep(rows, x, z, dx, dz, kind))
          banks.push({ x, z, dx, dz, size: 0.5, kind: kind as Ground })
        continue
      }
      if (!mode && walls) {
        if (nw === 'p' && se === 'p' && walls[z][x] && wallLinks(walls, x, z).nw) continue
        if (ne === 'p' && sw === 'p' && walls[z][x - 1] && wallLinks(walls, x - 1, z).ne) continue
      }
      const mixed = nw !== se || ne !== sw
      let down = mode ? mode === 'nw-se' : mixed ? nw === se : crosses(rows, x, z, nw, ne)
      if (!mode && mixed && (down ? nw : ne) !== 'w') {
        const continues = down
          ? diagonal(x, z - 1, 1, -1) && diagonal(x - 1, z, -1, 1)
          : diagonal(x - 1, z - 1, -1, -1) && diagonal(x, z, 1, 1)
        if (continues) down = !down
      }
      const a = down ? nw : ne
      const b = down ? se : sw
      const kind = transitionPriority.indexOf(a) > transitionPriority.indexOf(b) ? a : b
      if (down) {
        fill(x, z, 1, -1, kind, ne, ne !== sw)
        fill(x, z, -1, 1, kind, sw, ne !== sw)
      } else {
        fill(x, z, -1, -1, kind, nw, nw !== se)
        fill(x, z, 1, 1, kind, se, nw !== se)
      }
    }
  }
  for (const c of banks) {
    if (!tips.has(c.z * width + c.x)) corners.push(c)
  }
  if (!modes.size) return corners
  const reserved = new Map<number, TerrainCorner[]>()
  for (const c of corners) {
    if (!modes.has(c.z * width + c.x)) continue
    const key = cellIndex(c, width)
    const cell = reserved.get(key) ?? []
    cell.push(c)
    reserved.set(key, cell)
  }
  return corners.filter((c) => {
    if (modes.has(c.z * width + c.x)) return true
    const cell = reserved.get(cellIndex(c, width))
    if (!cell) return true
    for (const r of cell) {
      if (r.kind === c.kind || Math.abs(r.x - c.x) + Math.abs(r.z - c.z) !== 1) continue
      const room = 1 - r.size
      if (c.kind === 'p' && room < c.size) return false
      c.size = Math.min(c.size, room)
    }
    return true
  })
}

export function terrainCorners(rows: string[], walls?: unknown[][], joins?: Join[]) {
  return cornersFor(rows, walls, overrides(rows, joins))
}

function trimPaving(rows: string[], walls: unknown[][], cuts: TerrainCorner[][], modes: Map<number, Join['mode']>) {
  const width = rows[0].length
  for (const [z, row] of walls.entries()) {
    for (const [x, wall] of row.entries()) {
      if (!wall || rows[z][x] !== 'p') continue
      const { nw, ne, sw, se } = wallLinks(walls, x, z)
      if ((nw || se) === (ne || sw)) continue
      const index = z * width + x
      if (modes.size) {
        if (cuts[index]?.some(c => modes.has(c.z * width + c.x))) continue
        if ([index, index + 1, index + width, index + width + 1].some(key => modes.get(key) === 'square')) continue
      }
      const trim: TerrainCorner[] = []
      for (const dx of [-1, 1] as const) {
        const dz = nw || se ? (dx === 1 ? -1 : 1) : dx
        const a = rows[z][x - dx]
        const b = rows[z - dz]?.[x]
        if (a === 'p' || b === 'p') continue
        trim.push({
          x: dx < 0 ? x + 1 : x,
          z: dz < 0 ? z + 1 : z,
          dx,
          dz,
          size: 1,
          kind: (a ?? b ?? 'g') as Ground,
        })
      }
      if (trim.length) cuts[index] = trim
    }
  }
}

export function terrainSurface(rows: string[], walls?: unknown[][], joins?: Join[]) {
  const width = rows[0].length
  const cuts: TerrainCorner[][] = new Array(width * rows.length)
  const modes = overrides(rows, joins)
  for (const corner of cornersFor(rows, walls, modes)) {
    const cell = (cuts[cellIndex(corner, width)] ??= [])
    cell.push(corner)
  }
  if (walls) trimPaving(rows, walls, cuts, modes)

  function at(x: number, z: number) {
    const u = Math.max(0, Math.min(width - 1, Math.floor(x)))
    const v = Math.max(0, Math.min(rows.length - 1, Math.floor(z)))
    const cell = cuts[v * width + u]
    if (cell) {
      for (const c of cell)
        if (Math.abs(x - c.x) + Math.abs(z - c.z) < c.size) return c.kind
    }
    return rows[v][u] as Ground
  }
  return { at, cuts }
}
