import type { Tile } from './protocol.ts'
import { footprint, localTile, names, type MapObject, type WorldMap } from './world.ts'

export type Station = Tile & { kind: MapObject['kind'] | 'campfire' | 'fireplace'; room?: MapObject }

export const stationNames: Record<string, string> = {
  ...names,
  field: 'Field craft',
  heat: 'Heat source',
  fire: 'Open fire',
  campfire: 'Campfire',
  fireplace: 'Fireplace',
}

export function fireplaces(world: WorldMap) {
  const fires: Station[] = []
  for (const house of world.objects) {
    if (!['forge', 'lodge', 'bakery'].includes(house.kind)) continue
    const side = house.facing === 1 || house.facing === 2 ? 1 : -1
    fires.push({ ...localTile(house, (side * (footprint(house.kind) - 3)) / 2, 0), kind: 'fireplace', room: house })
    if (house.kind === 'forge') fires.push({ ...localTile(house, 2, 4), kind: 'fireplace' })
  }
  return fires
}
