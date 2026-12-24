import { Raycaster, Vector2, type Intersection, type SkinnedMesh } from 'three/webgpu'
import type { Point } from './actors.ts'
import type { wildlife } from './figures/wildlife.ts'
import type { Actor, Corpse } from './protocol.ts'
import type { Projection } from './town/projection.ts'

type Resident = { actor: Actor; exposed: boolean; position: Point; animal?: SkinnedMesh }
type Body = { body: Corpse; figure: ReturnType<typeof wildlife> }

export function residentPicker(
  view: Pick<Projection, 'camera' | 'project'>,
  figures: ReadonlyMap<string, Resident>,
  bodies: ReadonlyMap<number, Body>,
) {
  const ray = new Raycaster()
  const cursor = new Vector2()
  const hits: Intersection[] = []
  return function residentAt(point: Point, width: number, height: number) {
    ray.setFromCamera(cursor.set(2 * point.x / width - 1, 1 - 2 * point.y / height), view.camera)
    let nearest: Actor | Corpse | undefined
    let best = 1
    let depth = Infinity
    function intersect(model: SkinnedMesh, target: Actor | Corpse) {
      hits.length = 0
      model.raycast(ray, hits)
      for (const hit of hits) {
        if (hit.distance >= depth) continue
        depth = hit.distance
        nearest = target
      }
    }
    for (const { actor, exposed, position, animal } of figures.values()) {
      if (!actor.kind || !exposed) continue
      if (animal) intersect(animal, actor)
      if (depth < Infinity) continue
      const dx = (point.x - position.x) / view.camera.zoom
      const dy = (point.y - position.y) / view.camera.zoom
      const score = actor.kind === 'villager'
        ? (dx / 14) ** 2 + ((dy - 36) / 34) ** 2
        : actor.kind === 'sheep' ? (dx / 23) ** 2 + ((dy - 47) / 18) ** 2
        : (dx / (actor.kind === 'bear' ? 30 : 24)) ** 2 + ((dy - 42) / 24) ** 2
      if (score < best) {
        best = score
        nearest = actor
      }
    }
    for (const { body, figure } of bodies.values()) {
      if (!figure.root.visible) continue
      intersect(figure.model, body)
      if (depth < Infinity) continue
      const { x, y, z } = figure.root.position
      const bear = body.kind === 'bear'
      const center = view.project(x, y + (bear ? 0.52 : 0.32), z)
      const angle = figure.root.rotation.y
      const tip = view.project(x + Math.sin(angle), y + (bear ? 0.52 : 0.32), z + Math.cos(angle))
      const ax = (tip.x - center.x) / view.camera.zoom
      const ay = (tip.y - center.y) / view.camera.zoom
      const dx = (point.x - center.x) / view.camera.zoom
      const dy = (point.y - center.y) / view.camera.zoom
      const along = Math.max(bear ? -0.66 : -0.5, Math.min(1.1, (dx * ax + dy * ay) / (ax * ax + ay * ay)))
      const score = ((dx - along * ax) ** 2 + (dy - along * ay) ** 2) / (bear ? 23 : 17) ** 2
      if (score < best) {
        best = score
        nearest = body
      }
    }
    return nearest
  }
}
