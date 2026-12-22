import type { Tile } from './protocol.ts'
import { localTile, relativeTo, type MapObject } from './world.ts'

export const floorHeight = 3.2
export const ground = 0.4
const slope = floorHeight / 4

function side(hall: MapObject) {
  return hall.facing === 1 || hall.facing === 2 ? 6 : -6
}

export function landing(hall: MapObject, upper: boolean) {
  return localTile(hall, side(hall), upper ? -3 : 2)
}

export function onStairs(hall: MapObject, tile: Tile) {
  const { x, z } = relativeTo(hall, tile.x, tile.z)
  return Math.abs(x - side(hall)) <= 0.5 && z >= -2.5 && z <= 1.5
}

export function hallHeight(hall: MapObject, x: number, z: number, floor: number) {
  const local = relativeTo(hall, x, z)
  if (Math.abs(local.x - side(hall)) <= 0.5 && local.z >= -2.5 && local.z <= 1.5)
    return ground + (1.5 - local.z) * slope
  return ground + floor * floorHeight
}

export function hitsStairs(hall: MapObject, floorX: number, floorZ: number) {
  const local = relativeTo(hall, floorX, floorZ)
  const direction = (hall.facing ?? 0) < 2 ? 1 : -1
  const lift = (ground + slope * (1.5 - local.z)) / (Math.SQRT2 + slope * direction)
  return onStairs(hall, { x: floorX + lift, z: floorZ + lift })
}

export function furnished(hall: MapObject, tile: Tile, floor: number) {
  const { x, z } = relativeTo(hall, tile.x, tile.z)
  return floor === 1
    ? Math.abs(x) <= 1 && z === 0
    : (Math.abs(x) >= 2 && Math.abs(x) <= 4 && Math.abs(z) <= 2) || (Math.abs(x) <= 2 && z <= -5)
}
