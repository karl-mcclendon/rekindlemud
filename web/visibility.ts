import { heightAt } from './elevation.ts'
import type { Actor, Tile } from './protocol.ts'
import { cameraZoom, SUN, TILE } from './town/world.ts'
import type { WorldMap } from './world.ts'

const gameplay = { left: 1, right: 1, top: 1, bottom: 1 }
const movingSteps = 2
const maxActorHeight = 3
const shadowScale = maxActorHeight / (2 * SUN.y)
const render = {
  left: movingSteps,
  right: movingSteps + (SUN.x - SUN.z) * shadowScale,
  top: movingSteps + Math.SQRT1_2 - (SUN.x + SUN.z) * shadowScale,
  bottom: movingSteps + (maxActorHeight - 1) * Math.SQRT1_2,
}

export function cameraBounds(
  map: WorldMap, from: Tile, width: number, height: number, pass: 'gameplay' | 'render' = 'gameplay',
) {
  const tile = TILE * cameraZoom(width, height)
  const pad = pass === 'render' ? render : gameplay
  const left = -width / (2 * tile) - pad.left, right = width / (2 * tile) + pad.right
  const top = -height / (2 * tile) - pad.top, bottom = height / (2 * tile) + pad.bottom
  const base = heightAt(map, from.x, from.z)
  return ({ x, z }: Tile) => {
    const dx = x - from.x, dz = z - from.z
    const across = (dx - dz) / 2
    if (across < left || across > right) return false
    const rise = heightAt(map, x, z) - base
    const down = (dx + dz) / 2 - Math.SQRT1_2 * rise
    return down >= top && down <= bottom
  }
}

export type ActorChanges = { changed: Actor[]; removed: string[] }

export function visibleActors(
  visible: Map<string, Actor>,
  subscribed: Map<string, Actor>,
  inView: (tile: Tile) => boolean,
  delta?: ActorChanges,
) {
  const changed: Actor[] = []
  const removed: string[] = []
  for (const id of delta?.removed ?? visible.keys()) {
    if (!subscribed.has(id) && visible.delete(id)) removed.push(id)
  }
  for (const actor of delta?.changed ?? subscribed.values()) {
    if (inView(actor)) {
      if (visible.get(actor.id) === actor) continue
      visible.set(actor.id, actor)
      changed.push(actor)
    } else if (visible.delete(actor.id)) removed.push(actor.id)
  }
  return { changed, removed }
}
