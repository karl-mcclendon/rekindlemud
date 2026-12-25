import { terrainCorners } from '../web/terrain.ts'
import { doorway, hasDoor, inside, inBounds, objectCells, spawnPositions, type WorldMap } from '../web/world.ts'
import type { Tile } from '../web/protocol.ts'

export const wilderness = ['tree', 'spruce', 'fir', 'aspen', 'snag', 'stump', 'boulder', 'rock', 'bush']

function land(map: WorldMap) {
  const { terrain, spawn } = map
  const width = terrain[0].length
  const cells = new Uint8Array(width * terrain.length)
  const crossings = new Set<number>()
  for (const { x, z, kind } of terrainCorners(terrain, undefined, map.joins))
    if (kind !== 'w') crossings.add(z * width + x)
  for (const [z, row] of terrain.entries())
    for (let x = 0; x < width; x++)
      if (!'wm'.includes(row[x])) cells[z * width + x] = 1
  const occupied = objectCells(map)
  for (const key of occupied.keys()) cells[key] = 0
  function neighbors(key: number) {
    const x = key % width
    const z = Math.floor(key / width)
    const adjacent: number[] = []
    for (let i = Math.max(0, z - 1); i <= Math.min(z + 1, terrain.length - 1); i++) {
      for (let j = Math.max(0, x - 1); j <= Math.min(x + 1, width - 1); j++) {
        if (i !== z && j !== x) {
          if (terrain[i][x] !== 'w' || terrain[z][j] !== 'w' || terrain[z][x] !== terrain[i][j]) continue
          if (!crossings.has(Math.max(i, z) * width + Math.max(j, x))) continue
        }
        if (i !== z || j !== x) adjacent.push(i * width + j)
      }
    }
    return adjacent
  }
  function flood(start: number) {
    const queue = [start]
    cells[start] = 2
    for (const key of queue) {
      for (const next of neighbors(key)) {
        if (cells[next] !== 1) continue
        cells[next] = 2
        queue.push(next)
      }
    }
    return queue.length
  }
  const count = flood(spawn.z * width + spawn.x)
  return { cells, count, neighbors, flood, occupied }
}

export function thin(map: WorldMap) {
  const width = map.terrain[0].length
  const { cells, neighbors, flood } = land(map)
  const woods = new Set<number>()
  for (const obj of map.objects)
    if (wilderness.includes(obj.kind)) woods.add(obj.z * width + obj.x)
  const removed = new Set<number>()
  const parent = new Int32Array(cells.length)
  const adjacent = new Map([...woods].map(key => [key, neighbors(key)]))
  while (cells.includes(1)) {
    parent.fill(-1)
    const frontier: number[] = []
    for (const key of woods) {
      if (!adjacent.get(key)!.some(next => cells[next] === 2)) continue
      frontier.push(key)
      parent[key] = -2
    }
    let end = -1
    for (const key of frontier) {
      for (const next of adjacent.get(key)!) {
        if (cells[next] === 1) {
          end = key
          break
        }
        if (!woods.has(next) || parent[next] !== -1) continue
        frontier.push(next)
        parent[next] = key
      }
      if (end >= 0) break
    }
    if (end < 0) break
    for (let key = end; key >= 0; key = parent[key]) {
      woods.delete(key)
      removed.add(key)
      cells[key] = 1
    }
    flood(end)
  }
  if (removed.size) map.objects = map.objects.filter(obj => !removed.has(obj.z * width + obj.x))
  return removed.size
}

function clearance(cells: Uint8Array, width: number) {
  const offsets = [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1]
  return cells.map((cell, key) => {
    const x = key % width
    if (cell !== 2 || x === 0 || x === width - 1) return cell
    return offsets.every(offset => cells[key + offset] === 2) ? 3 : cell
  })
}

export function access(map: WorldMap, showClearance = false) {
  const { cells, count, occupied } = land(map)
  const reachable = (tile: Tile) => {
    const width = map.terrain[0].length
    const building = occupied.get(tile.z * width + tile.x)
    const { x, z } = building && inside(building, tile) ? doorway(building) : tile
    return inBounds(map, x, z) && cells[z * width + x] === 2
  }
  const doors = map.objects.filter(obj => hasDoor(obj.kind) || obj.kind === 'stall').map(doorway)
  const residents = spawnPositions(map, occupied)
  const isolated = cells.reduce((sum, value) => sum + Number(value === 1), 0)
  return {
    cells: showClearance ? clearance(cells, map.terrain[0].length) : cells,
    doors, residents, reachable, isolated,
    report: [
      count + ' reachable · ' + (cells.length - isolated - count) + ' blocked',
      isolated + ' isolated tiles in red',
      doors.filter(reachable).length + '/' + doors.length + ' entrances · ' +
        residents.filter(reachable).length + '/' + residents.length + ' actors reachable',
    ].join('\n'),
  }
}
