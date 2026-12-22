import { actorFigure, type Model } from '../web/figures/actor'
import type { Tile } from '../web/protocol'
import { createPreviewTown } from '../web/town'
import { TILE } from '../web/town/world'
import { spawnPositions, type WorldMap } from '../web/world'

function residents(map: WorldMap) {
  const tiles = spawnPositions(map)
  const actors: Model[] = [{ ...map.spawn, id: 'player', name: '', cloak: 0, skin: 1, style: 0 }]
  for (const { kind, name, count } of map.spawns ?? []) {
    let hash = 0
    for (const byte of new TextEncoder().encode(name)) hash = (hash * 31 + byte) >>> 0
    const hair = Math.floor(hash / 30) % 3
    const look = { cloak: hash % 6, skin: Math.floor(hash / 6) % 5, style: Number(hair === 2), hood: hair === 0 }
    for (let n = 0; n < count; n++) {
      const index = actors.length
      actors.push({ ...tiles[index - 1], ...look, id: 'n' + index, kind, name })
    }
  }
  return actors
}

export async function preview(canvas: HTMLCanvasElement, map: WorldMap, start: Tile = map.spawn) {
  const actors = residents(map)
  const town = await createPreviewTown(canvas, map)
  const figures = actors.map((actor, index) => {
    const figure = actorFigure(actor, !actor.kind, town.graded ? town.height : undefined)
    figure.root.position.set(actor.x, town.height(actor.x, actor.z), actor.z)
    const facing = actor.kind === 'villager' ? (index - 1) % 3 : actor.kind ? (index % 2) * 2 : 4
    figure.root.rotation.y = (facing * Math.PI) / 4
    figure.update(0, 0, false, false)
    town.scene.add(figure.root)
    return figure
  })
  const center = { ...start }
  let frame = 0
  let pendingZoom = 1

  function dispose() {
    cancelAnimationFrame(frame)
    for (const figure of figures) figure.dispose()
    town.dispose()
  }

  function draw() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (pendingZoom !== 1) town.zoomBy(pendingZoom)
      pendingZoom = 1
      town.snapCamera()
      town.render(0, 0, center, null, null)
    })
  }

  function pan(dx: number, dy: number) {
    const scale = TILE * town.zoom
    center.x = Math.max(0, Math.min(map.terrain[0].length - 1, center.x - (dx + dy) / scale))
    center.z = Math.max(0, Math.min(map.terrain.length - 1, center.z + (dx - dy) / scale))
    draw()
  }

  return {
    draw,
    pan,
    center: () => ({ x: Math.round(center.x), z: Math.round(center.z) }),
    zoom(factor: number) {
      pendingZoom *= factor
      draw()
    },
    reset() {
      Object.assign(center, map.spawn)
      draw()
    },
    dispose,
  }
}
