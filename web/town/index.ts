import { sceneryFlames } from './flames.ts'
import * as T from 'three/webgpu'
import { createRenderer, disposeRenderer } from '../gpu.ts'
import { inBounds, type WorldMap } from '../world.ts'
import { heightAt } from '../elevation.ts'
import { lighting } from './light.ts'
import { landscape } from './land.ts'
import { woodcutting } from './harvest.ts'
import { groundLoot } from './loot.ts'
import { campfires } from './campfires.ts'
import { resources } from './resources.ts'
import { Projection } from './projection.ts'
import { rooms } from './rooms.ts'
import { river } from './river.ts'
import { wind } from './wind.ts'
import { nearbyScenery } from './warmup.ts'
import { sitePicker } from './workshops.ts'
import type { Actor, Position, Tile } from '../protocol.ts'
import { ground } from '../stairs.ts'

function tileMarker(group: T.Group, color: number, opacity: number, thickness: number) {
  const corners = []
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const corner = new T.Shape()
      const inset = 0.5 - thickness
      corner.moveTo(0.24 * x, 0.5 * z)
      corner.lineTo(0.5 * x, 0.5 * z)
      corner.lineTo(0.5 * x, 0.24 * z)
      corner.lineTo(inset * x, 0.24 * z)
      corner.lineTo(inset * x, inset * z)
      corner.lineTo(0.24 * x, inset * z)
      corners.push(corner)
    }
  }
  const mesh = new T.Mesh(
    new T.ShapeGeometry(corners).rotateX(-Math.PI * 0.5),
    new T.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, depthTest: false })
  )
  mesh.renderOrder = 8
  group.add(mesh)
  return mesh
}

export async function createPreviewTown(canvas: HTMLCanvasElement, map: WorldMap) {
  const renderer = await createRenderer(canvas)
  try {
    return buildTown(renderer, map, new Projection(map, 'preview'))
  } catch (error) {
    disposeRenderer(renderer)
    throw error
  }
}

export function buildTown(renderer: T.WebGPURenderer, map: WorldMap, view = new Projection(map)) {
  const canvas = renderer.domElement
  const scene = new T.Scene()
  const houses = rooms(map)
  const siteAt = sitePicker(map, view)
  const loot = groundLoot(view)
  const fires = campfires(view)
  const gathering = resources(map.terrain[0].length)
  const wood = woodcutting(map, view)
  let water: ReturnType<typeof river> | undefined
  const world = landscape(map, houses.add, houses.registerObstruction, wood.registerPlant,
    (...args) => { water = river(wood.motion, ...args) }, gathering.register)
  const canopy = wood.bindWind()
  const weather = wind(world, map, world.groundAt, wood.motion)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  world.add(houses.group, wood.group, loot.group, fires.group)
  scene.add(world)
  const flames = sceneryFlames(world, view.camera)

  const light = lighting(renderer, scene, view, world, canopy)
  const hoverMark = tileMarker(world, 0xefe1be, 0.76, 0.038)
  const goalMark = tileMarker(world, 0xe1ad57, 1, 0.067)
  let ahead: (() => T.Mesh | undefined) | undefined

  async function warmup(signal: AbortSignal) {
    signal.throwIfAborted()
    const scenery = nearbyScenery(world, view.camera)
    if (!hoverMark.visible && !goalMark.visible) scenery.first.push(hoverMark)
    await light.warmup(scenery.first)
    signal.throwIfAborted()
    ahead = scenery.next
  }

  function visible(x: number, z: number) {
    return inBounds(map, Math.round(x), Math.round(z)) && houses.visible(x, z)
  }

  function mark(mesh: T.Mesh, tile: Tile | null, floor: number) {
    mesh.visible = !!tile && floor === (houses.current?.floor ?? 0) && visible(tile.x, tile.z)
    if (!tile || !mesh.visible) return
    if (map.heights && (mesh.position.x !== tile.x || mesh.position.z !== tile.z || !mesh.geometry.boundingSphere)) {
      const vertices = mesh.geometry.attributes.position
      const center = heightAt(map, tile.x, tile.z)
      for (let i = 0; i < vertices.count; i++) {
        const y = heightAt(map, tile.x + vertices.getX(i), tile.z + vertices.getZ(i))
        vertices.setY(i, y - center)
      }
      vertices.needsUpdate = true
      mesh.geometry.computeBoundingSphere()
    }
    mesh.position.set(tile.x, houses.height(tile.x, tile.z, floor) + 0.055, tile.z)
  }

  let width = 0
  let height = 0
  let density = 0
  function enter(dt: number, player: Tile, floor: number) {
    const previous = houses.current
    const level = previous?.floor
    houses.update(dt, player, floor)
    if (previous !== houses.current || level !== houses.current?.floor) flames.collect()
    loot.group.visible = !houses.occupied
    fires.group.visible = !houses.occupied
  }

  function render(dt: number, time: number, player: Tile & { y?: number }, hover: Tile | null, goal: Position | null, confirmed = player) {
    if (document.hidden || !canvas.clientHeight || !canvas.clientWidth) return false
    if (width !== canvas.clientWidth || height !== canvas.clientHeight || density !== devicePixelRatio) {
      width = canvas.clientWidth
      height = canvas.clientHeight
      density = devicePixelRatio
      light.resize(width, height, density)
    }
    const lift = player.y === undefined ? 0 : Math.max(0, player.y - heightAt(map, player.x, player.z) - ground)
    view.follow(player, dt, width, height, canvas.width, canvas.height, lift, confirmed)
    const outside = !houses.current && !reduced.matches
    const animating = wood.update(time, outside ? time : 0)
    const elapsed = reduced.matches ? 0 : time
    water?.update(elapsed)
    weather.update(elapsed, player, !!houses.current, time)
    fires.animate(elapsed)
    const burning = flames.animate(elapsed)
    mark(hoverMark, hover && wood.hasAxe(hover) ? null : hover, houses.current?.floor ?? 0)
    mark(goalMark, goal, goal?.floor ?? 0)
    light.daylight(player, elapsed, houses.current?.building)
    light.draw(elapsed, ahead?.())
    return animating || outside || (burning && !reduced.matches)
  }

  function dispose() {
    water?.dispose()
    weather.dispose()
    const materials = new Set<T.Material>()
    const geometry = new Set<T.BufferGeometry>()
    world.traverse((node) => {
      if (node instanceof T.InstancedMesh) node.dispose()
      if (node instanceof T.Mesh) {
        geometry.add(node.geometry)
        if (Array.isArray(node.material)) node.material.forEach((item) => materials.add(item))
        else materials.add(node.material)
      }
    })
    for (const item of geometry) item.dispose()
    for (const item of materials) {
      if (item instanceof T.MeshBasicMaterial || item instanceof T.MeshBasicNodeMaterial ||
          item instanceof T.MeshStandardMaterial || item instanceof T.MeshStandardNodeMaterial) item.map?.dispose()
      item.dispose()
    }
    light.dispose()
    disposeRenderer(renderer)
  }

  return {
    scene,
    camera: view.camera,
    graded: !!map.heights,
    height: houses.height,
    enter,
    pressGrass: weather.press,
    doors: houses.sync,
    harvest(axes: Tile[], stumps: Tile[], inScene?: (tile: Tile) => boolean, cutters?: Actor[]) {
      const animate = inScene && !document.hidden && !reduced.matches
      wood.sync(axes, stumps, animate ? { time: performance.now() * 0.001, cutters, inScene } : undefined)
    },
    treeAt: wood.treeAt,
    mountainAt: (p: { x: number; y: number }, player: Tile) => world.mountainAt?.(view.groundAt(p.x, p.y), player),
    axeAt: wood.axeAt,
    siteAt(point: { x: number; y: number }) {
      const room = houses.current
      if (room?.floor === 1) return
      if (room) {
        const site = siteAt(point, room.building)
        if (site || houses.occupied) return site
      }
      return fires.pick(point) ?? siteAt(point)
    },
    campfires: fires.sync,
    previewFire: fires.show,
    reserved: fires.reserved,
    loot: loot.sync,
    lootAt: loot.lootAt,
    depletion: gathering.sync,
    strike: wood.strike,
    isOpen: houses.isOpen,
    get room() { return houses.occupied?.building },
    visible,
    actionPoint({ x, z, floor = 0 }: Position) {
      if (floor !== (houses.current?.floor ?? 0) || !houses.visible(x, z, true)) return
      return view.project(x, houses.height(x, z, floor), z)
    },
    occluded(x: number, y: number, z: number) {
      if (!map.heights) return false
      const point = view.project(x, y, z)
      return view.occluded(point.x, point.y, y)
    },
    hit: (px: number, py: number) => view.hit(px, py, houses.current),
    project: (x: number, y: number, z: number) => view.project(x, y, z),
    snapCamera: () => view.snapCamera(),
    zoomBy: (factor: number) => view.zoomBy(factor),
    get defaultGroundDiagonal() { return view.defaultGroundDiagonal },
    get zoom() {
      return view.camera.zoom
    },
    render,
    warmup,
    dispose,
  }
}
