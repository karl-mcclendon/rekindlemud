import type { Tile } from './protocol.ts'
import { footprint, localTile, names, type MapObject, type WorldMap } from './world.ts'

export type Station = Tile & { kind: MapObject['kind'] | 'campfire' | 'fireplace' | 'teller'; room?: MapObject }

export const stationNames: Record<string, string> = {
  ...names,
  field: 'Field craft',
  heat: 'Heat source',
  fire: 'Open fire',
  campfire: 'Campfire',
  fireplace: 'Fireplace',
}

export { indoorStations } from './world.ts'

export function fireplaces(world: WorldMap) {
  const fires: Station[] = []
  for (const house of world.objects) {
    if (!['forge', 'lodge', 'bakery'].includes(house.kind)) continue
    const far = house.facing === 1 || house.facing === 2 ? 1 : -1
    const radius = (footprint(house.kind) - 1) / 2
    const wall = house.kind === 'lodge' ? localTile(house, 0, 1 - radius) : localTile(house, far * (radius - 1), 0)
    fires.push({ ...wall, kind: 'fireplace', room: house })
    if (house.kind === 'forge') fires.push({ ...localTile(house, 2, radius), kind: 'fireplace' })
  }
  return fires
}
