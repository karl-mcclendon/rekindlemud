export function wallLinks(grid: unknown[][], x: number, z: number) {
  const west = !!grid[z][x - 1]
  const east = !!grid[z][x + 1]
  const north = !!grid[z - 1]?.[x]
  const south = !!grid[z + 1]?.[x]
  const nw = !north && !west && !!grid[z - 1]?.[x - 1]
  const ne = !north && !east && !!grid[z - 1]?.[x + 1]
  const sw = !south && !west && !!grid[z + 1]?.[x - 1]
  const se = !south && !east && !!grid[z + 1]?.[x + 1]
  return { west, east, north, south, nw, ne, sw, se }
}
