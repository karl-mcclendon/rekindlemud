import type { Tile } from './protocol.ts'
import type { Kind, MapObject } from './world.ts'

const sizes: Partial<Record<Kind, number>> = {
  stonehead: 3,
  cabin: 5, store: 9, clinic: 7, hall: 9, greathall: 15, bank: 7, stall: 3, well: 3,
  lodge: 11, forge: 11, bakery: 11, weavery: 11, joinery: 11, tanyard: 11,
}

export function footprint(kind: Kind) {
  return sizes[kind] ?? 1
}

export function hasDoor(kind: Kind) {
  return footprint(kind) >= 5
}

export function hasFront(kind: Kind) {
  return hasDoor(kind) || kind === 'stall' || kind === 'well'
}

const axes = [[0, 1], [1, 0], [0, -1], [-1, 0]]

export function localTile({ x, z, facing = 0 }: Tile & { facing?: number }, across: number, forward: number): Tile {
  const [dx, dz] = axes[facing]
  return { x: x + forward * dx + across * dz, z: z + forward * dz - across * dx }
}

export function relativeTo(building: MapObject, x: number, z: number): Tile {
  const [dx, dz] = axes[building.facing ?? 0]
  x -= building.x
  z -= building.z
  return { x: x * dz - z * dx, z: x * dx + z * dz }
}

export function doorway(building: MapObject): Tile {
  return localTile(building, 0, (footprint(building.kind) + 1) / 2)
}

export function threshold(building: MapObject): Tile {
  return localTile(building, 0, (footprint(building.kind) - 1) / 2)
}

export function inside(building: MapObject, tile: Tile) {
  const radius = (footprint(building.kind) - 3) / 2
  return hasDoor(building.kind) && Math.max(Math.abs(building.x - tile.x), Math.abs(building.z - tile.z)) <= radius
}
