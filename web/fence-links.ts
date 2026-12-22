import type { Tile } from './protocol.ts'
import { wallLinks } from './wall-links.ts'
import type { WorldMap } from './world.ts'

export function fenceLinks(map: WorldMap) {
  const grid = map.terrain.map(() => [] as boolean[])
  for (const { kind, x, z } of map.objects) if (kind === 'fence') grid[z][x] = true
  return (x: number, z: number) => {
    const { west, east, north, south, nw, ne, sw, se } = wallLinks(grid, x, z)
    const links: Tile[] = []
    if (west) links.push({ x: -1, z: 0 })
    if (east) links.push({ x: 1, z: 0 })
    if (north) links.push({ x: 0, z: -1 })
    if (south) links.push({ x: 0, z: 1 })
    if (nw) links.push({ x: -1, z: -1 })
    if (ne) links.push({ x: 1, z: -1 })
    if (sw) links.push({ x: -1, z: 1 })
    if (se) links.push({ x: 1, z: 1 })
    return links
  }
}
