import type { WorldMap } from '../world.ts'
import { wallLinks } from '../wall-links.ts'
import { rand, tint, type Shapes } from './geometry.ts'

const half = 0.25
const offset = 0.5 - half
const diagonalReach = Math.SQRT1_2
const joinRecess = 0.002

type Wall = {
  x: number
  z: number
  dx: number
  dz: number
}

export function wallLayout(map: WorldMap) {
  const grid = map.terrain.map((row) => new Array<Wall | undefined>(row.length))
  for (const { x, z, kind } of map.objects) {
    if (kind === 'wall') grid[z][x] = { x, z, dx: 0, dz: 0 }
  }

  function align(start: Wall, stepX: number, stepZ: number) {
    if (grid[start.z - stepZ]?.[start.x - stepX]) return
    const run: Wall[] = []
    let side = 0
    let cell: Wall | undefined = start
    while (cell) {
      const { x, z }: Wall = cell
      run.push(cell)
      const floor = map.terrain[z][x]
      if (floor !== 'g') {
        if (map.terrain[z - stepX]?.[x - stepZ] === floor) side++
        if (map.terrain[z + stepX]?.[x + stepZ] === floor) side--
      }
      cell = grid[z + stepZ]?.[x + stepX]
    }
    if (!side) return
    const shift = Math.sign(side) * offset
    for (const wall of run) {
      if (stepX) wall.dz = shift
      else wall.dx = shift
    }
  }

  for (const row of grid) {
    for (const cell of row) {
      if (!cell) continue
      align(cell, 1, 0)
      align(cell, 0, 1)
    }
  }
  return grid
}

function masonry(g: Shapes, left: number, right: number) {
  if (right <= left) return
  g.shade((left + right) / 2, 0, 0, right - left + 0.819, 1.378)
  g.grade(left, right, half, drop => courses(g, left, right, drop))
}

function courses(g: Shapes, left: number, right: number, drop: number) {
  const center = (left + right) / 2
  const length = right - left
  for (let i = 0; i < 4; i++) {
    const depth = i === 0 ? drop : 0
    const y = 0.144 + i * 0.288 - depth / 2
    const stone = (a: number, b: number) =>
      g.block((a + b) / 2, y, 0, b - a, 0.288 + depth, 2 * half, tint(0x7a8087, 0.168))
    if (i % 2 === 0 && length > 0.5) {
      const seam = center + rand(-0.091, 0.091)
      stone(left, seam)
      stone(seam, right)
    } else stone(left, right)
  }
  g.block(center, 1.2235, 0, length, 0.143, 2 * half, tint(0xacaea9))
}

type Links = { west: boolean; east: boolean; north: boolean; south: boolean }

function junction(g: Shapes, { west, east, north, south }: Links, dx: number, dz: number, reach: number) {
  const horizontal = west || east
  const vertical = north || south
  if (horizontal) {
    const left = west || (!vertical && dz) ? -reach : (vertical ? dx : 0) - half
    const right = east || (!vertical && dz) ? reach : (vertical ? dx : 0) + half
    g.local(0, 0, dz, 0, () => masonry(g, left, right))
  }
  if (vertical) {
    g.local(dx, 0, 0, -Math.PI / 2, () => {
      if (!horizontal) masonry(g, north || dx ? -reach : -half, south || dx ? reach : half)
      else {
        if (north) masonry(g, -reach, dz - half)
        if (south) masonry(g, dz + half, reach)
      }
    })
  }
}

export function wall(g: Shapes, grid: ReturnType<typeof wallLayout>, x: number, z: number) {
  const { dx, dz } = grid[z][x]!
  const links = wallLinks(grid, x, z)
  const { west, east, north, south, nw, ne, sw, se } = links
  if (!west && !east && !north && !south) {
    if (nw || ne || sw || se) {
      const rotated = { west: nw, east: se, north: ne, south: sw }
      g.local(x, 0, z, -Math.PI / 4, () => junction(g, rotated, 0, 0, diagonalReach))
    } else {
      const span = !!dx !== !!dz ? 0.5 : half
      g.local(x + dx, 0, z + dz, dx ? -Math.PI / 2 : 0, () => masonry(g, -span, span))
    }
    return
  }
  g.local(x, 0, z, 0, () => junction(g, links, dx, dz, 0.5))
  let coreCovered = false
  function branch(sx: number, sz: number) {
    const edgeX = north || south ? half + sx * dx : 0.5
    const edgeZ = east || west ? half + sz * dz : 0.5
    const start = Math.SQRT2 * Math.min(edgeX, edgeZ) - half
    const left = coreCovered ? Math.max(start, half) : start
    g.local(x, -joinRecess, z, -Math.atan2(sz, sx), () => masonry(g, left, diagonalReach))
    if (start < half) coreCovered = true
  }
  if (nw) branch(-1, -1)
  if (ne) branch(1, -1)
  if (sw) branch(-1, 1)
  if (se) branch(1, 1)
}
