import * as T from 'three/webgpu'
import { uniform, vec4 } from 'three/tsl'
import { axe } from '../figures/axe.ts'
import { Joint, Rig } from '../figures/rig.ts'
import { heightAt } from '../elevation.ts'
import type { Actor, Tile } from '../protocol.ts'
import type { MapObject, WorldMap } from '../world.ts'
import { ShapeBatch, shapePosition } from './batch.ts'
import { canopy, type Tree } from './canopy.ts'
import { wear, type Instance, type Plant } from './geometry.ts'
import type { Projection } from './projection.ts'
import { cutHeight } from './props.ts'

function shape(draw: (joint: Joint) => void) {
  const rig = new Rig()
  draw(new Joint(rig, 0, 0, 0))
  return rig.geometry()
}

function groundAxe(material: T.Material, map: WorldMap) {
  const tool = new T.Mesh(shape(g => axe(g, 0, -0.212, -0.051)), material)
  tool.rotation.set(0, 1.35, -Math.PI / 2, 'YXZ')
  tool.scale.setScalar(1.35)
  return (tile: Tile) => {
    const model = tool.clone()
    model.position.set(tile.x, heightAt(map, tile.x, tile.z) + 0.125, tile.z)
    return { model, tile }
  }
}

const stumpShade = 0.94
const shadeScale = new T.Vector3()

function scaleShade(matrix: T.Matrix4, original: T.Matrix4, fade = 0) {
  const width = shadeScale.setFromMatrixScale(original).x
  const ratio = T.MathUtils.lerp(stumpShade / width, 1, fade)
  matrix.copy(original).scale(shadeScale.set(ratio, 1, ratio))
}

function restore({ parts }: Tree, original: T.Matrix4[]) {
  parts.forEach(({ mesh, index }, i) => mesh.setMatrixAt(index, original[i]))
}

function fallAxis({ x, z }: Tile, cutter: Tile) {
  const dx = x - cutter.x
  const dz = z - cutter.z
  const side = dx >= dz ? 0.42 : -0.42
  return new T.Vector3(dz - side, 0, -dx - side).normalize()
}

function transition(tree: Tree, original: T.Matrix4[], wind: ReturnType<typeof canopy>, start: number, cutter?: Tile) {
  const { object: { x, z }, parts } = tree
  const pivot = new T.Group()
  pivot.position.set(x, tree.base + cutHeight, z)
  const axis = cutter && fallAxis(tree.object, cutter)
  const material = new T.MeshStandardNodeMaterial({
    positionNode: shapePosition, vertexColors: true,
    flatShading: true, roughness: 1, transparent: true, side: T.DoubleSide,
    blending: T.CustomBlending, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.ZeroFactor,
  })
  const opacity = uniform(axis ? 1 : 0)
  material.colorNode = wear
  material.opacityNode = opacity
  material.castShadowNode = vec4(0, 0, 0, opacity)
  const batches = new Map<ShapeBatch, number[]>()
  parts.forEach(({ mesh }, i) => {
    if (!mesh.castShadow) return
    if (!batches.has(mesh)) batches.set(mesh, [])
    batches.get(mesh)!.push(i)
  })
  const color = new T.Color()
  const local = new T.Matrix4().makeTranslation(-x, -pivot.position.y, -z)
  const matrix = new T.Matrix4()
  const pieces: { mesh: ShapeBatch; indices: number[] }[] = []
  function place(i: number) {
    matrix.copy(original[i])
    wind.bendPart(matrix, parts[i])
    return matrix.premultiply(local)
  }
  for (const [mesh, indices] of batches) {
    const matrices = new Float32Array(indices.length * 16)
    const colors = new Float32Array(indices.length * 3)
    indices.forEach((i, j) => {
      place(i).toArray(matrices, j * 16)
      mesh.getColorAt(parts[i].index, color)
      color.toArray(colors, j * 3)
    })
    const piece = new ShapeBatch(mesh.primitive.clone(), material, matrices, colors)
    piece.castShadow = piece.receiveShadow = true
    pieces.push({ mesh: piece, indices })
    pivot.add(piece)
  }
  parts[0].mesh.parent!.add(pivot)
  const shade = parts.findIndex(({ mesh }) => !mesh.castShadow)
  return {
    original,
    update(time: number) {
      if (!axis) {
        const fade = T.MathUtils.smoothstep(time - start, 0, 1.6)
        opacity.value = fade
        for (const { mesh, indices } of pieces) indices.forEach((i, j) => mesh.setMatrixAt(j, place(i)))
        if (shade >= 0) {
          const { mesh, index } = parts[shade]
          scaleShade(matrix, original[shade], fade)
          mesh.setMatrixAt(index, matrix)
        }
        return fade < 1
      }
      const t = T.MathUtils.clamp((time - start) / 0.82, 0, 1)
      const lean = Math.min(t / 0.86, 1)
      pivot.quaternion.setFromAxisAngle(axis, 1.38 * (0.18 * lean + 0.82 * lean * lean))
      opacity.value = 1 - T.MathUtils.smoothstep(t, 0.59, 1)
      return t < 1
    },
    dispose() {
      if (!axis) restore(tree, original)
      pivot.removeFromParent()
      for (const { mesh } of pieces) mesh.geometry.dispose()
      material.dispose()
    },
  }
}

export function woodcutting(map: WorldMap, view: Projection) {
  const group = new T.Group()
  const trees = new Map<number, Tree>()
  const plants: Tree[] = []
  const wind = canopy()
  const width = map.terrain[0].length
  const key = ({ x, z }: Tile) => z * width + x
  const material = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide })
  const tools = map.axes?.length ? map.axes.map(groundAxe(material, map)) : []
  for (const { model } of tools) group.add(model)
  const transform = new T.Matrix4()
  const cut = new Map<Tree, T.Matrix4[]>()
  const transitions = new Map<Tree, ReturnType<typeof transition>>()

  let highestBase = -Infinity
  function registerPlant(object: MapObject, { parts, roots }: Plant) {
    const base = heightAt(map, object.x, object.z)
    const plant = { object, parts, roots, base }
    plants.push(plant)
    if (object.kind === 'bush') return
    highestBase = Math.max(highestBase, base)
    trees.set(key(object), plant)
  }

  let present = new Set(tools.map(({ tile }) => key(tile)))
  const hasAxe = (tile: Tile) => present.has(key(tile))
  function finish(tree: Tree) {
    transitions.get(tree)?.dispose()
    transitions.delete(tree)
  }

  function sync(axes: Tile[], felled: Tile[], animation?: { time: number; cutters?: Actor[]; inScene?: (tile: Tile) => boolean }) {
    present = new Set(axes.map(key))
    for (const { model, tile } of tools) model.visible = hasAxe(tile)
    const cleared = new Set(felled.map(key))
    for (const [tree, original] of cut) {
      if (cleared.has(key(tree.object))) continue
      finish(tree)
      if (animation && (!animation.inScene || animation.inScene(tree.object)))
        transitions.set(tree, transition(tree, original, wind, animation.time))
      else restore(tree, original)
      cut.delete(tree)
    }
    for (const tile of felled) {
      const tree = trees.get(key(tile))
      if (!tree || cut.has(tree)) continue
      finish(tree)
      const original = tree.parts.map(({ mesh, index }) => {
        const stored = new T.Matrix4()
        mesh.getMatrixAt(index, stored)
        if (mesh.castShadow) transform.makeScale(0, 0, 0).setPosition(tile.x, tree.base - 1, tile.z)
        else scaleShade(transform, stored)
        mesh.setMatrixAt(index, transform)
        return stored
      })
      cut.set(tree, original)
      const cutter = animation?.cutters?.find(actor => actor.swing?.x === tile.x && actor.swing.z === tile.z)
      if (animation && cutter) transitions.set(tree, transition(tree, original, wind, animation.time, cutter))
    }
  }

  function axeAt(px: number, py: number) {
    let radius = Math.max(15, 22 * view.camera.zoom)
    let closest: Tile | undefined
    for (const { model, tile } of tools) {
      if (!model.visible) continue
      const { x, y } = view.project(tile.x, model.position.y, tile.z)
      const distance = Math.hypot(px - x, py - y)
      if (distance < radius && !view.occluded(x, y, model.position.y)) {
        closest = tile
        radius = distance
      }
    }
    return closest
  }

  const ray = new T.Raycaster()
  ray.ray.direction.set(-0.5, -Math.SQRT1_2, -0.5)
  const probe = new T.Mesh<T.BufferGeometry, T.Material | T.Material[]>(undefined, material)
  const hits: T.Intersection[] = []
  function intersect(part: Instance, sway: boolean, original?: T.Matrix4) {
    const { mesh, index } = part
    if (!mesh.castShadow) return
    probe.geometry = mesh.primitive
    probe.material = mesh.material
    if (original) probe.matrixWorld.copy(original)
    else mesh.getMatrixAt(index, probe.matrixWorld)
    if (sway) wind.bendPart(probe.matrixWorld, part)
    probe.raycast(ray, hits)
  }

  function treeAt(px: number, py: number) {
    if (!trees.size) return
    const floor = view.groundAt(px, py)
    const reach = 8 + (highestBase - floor.y) * Math.SQRT1_2
    if (reach <= 0) return
    ray.ray.origin.set(floor.x + reach, floor.y + reach * Math.SQRT2, floor.z + reach)
    ray.far = reach * 2
    let best: MapObject | undefined
    let nearest = Infinity
    for (let z = Math.max(0, Math.ceil(floor.z - 2)); z < map.terrain.length && z <= floor.z + reach; z++) {
      for (let x = Math.max(0, Math.ceil(floor.x - 2)); x < width && x <= floor.x + reach; x++) {
        const tree = trees.get(z * width + x)
        if (!tree || cut.has(tree) || !tree.parts[0].mesh.parent?.visible) continue
        hits.length = 0
        const growing = transitions.get(tree)
        for (const root of tree.roots) intersect(root, false)
        for (let i = 0; i < tree.parts.length; i++) intersect(tree.parts[i], true, growing?.original[i])
        for (const hit of hits) {
          if (hit.distance < nearest) {
            best = tree.object
            nearest = hit.distance
          }
        }
        if (nearest < Infinity || floor.x + floor.z - x - z > 0.42) continue
        const rise = (tree.base - floor.y) * Math.SQRT1_2
        const dx = floor.x + rise - x
        const dz = floor.z + rise - z
        if (Math.abs(dx - dz) < 0.48 && dx + dz > -2.4 && dx + dz < 0.42) best = tree.object
      }
    }
    return best
  }

  const chips = new T.InstancedMesh(new T.BoxGeometry(0.146, 0.051, 0.039), new T.MeshBasicMaterial(), 128)
  const spin = new T.Euler()
  chips.frustumCulled = false
  chips.count = 0
  for (let i = 0; i < chips.instanceMatrix.count; i++) chips.setColorAt(i, new T.Color([0xffde99, 0xc88a4e, 0xffc674][i % 3]))
  group.add(chips)
  const bursts: { tree: Tile; angle: number; start: number }[] = []
  function strike(tree: Tile, player: Tile, time: number) {
    bursts.push({ tree, angle: Math.atan2(player.x - tree.x, player.z - tree.z), start: time })
  }

  function update(time: number, windTime = 0) {
    wind.clock.value = windTime
    const moving = transitions.size > 0
    for (const [tree, change] of transitions) {
      if (!change.update(time)) finish(tree)
    }
    while (bursts.length && time - bursts[0].start > 0.65) bursts.shift()
    chips.count = 0
    for (const { tree, angle, start } of bursts) {
      const t = time - start
      const base = heightAt(map, tree.x, tree.z)
      for (let i = 0; i < 12 && chips.count < chips.instanceMatrix.count; i++) {
        const heading = angle + 1.64 * Math.sin(i * 2.4)
        const d = 0.14 + t * (1.49 + 0.65 * Math.sin(i * 3.9))
        const x = tree.x + d * Math.sin(heading)
        const z = tree.z + d * Math.cos(heading)
        const h = base + 0.74 + t * (2.04 + 1.24 * Math.cos(i * 1.56) - 8.1 * t)
        if (h <= heightAt(map, x, z)) continue
        transform.makeRotationFromEuler(spin.set(i + t * 8, heading + t * 11, i + t * 6)).setPosition(x, h, z)
        chips.setMatrixAt(chips.count++, transform)
      }
    }
    chips.visible = chips.count > 0
    if (chips.visible) chips.instanceMatrix.needsUpdate = true
    return moving
  }

  function bindWind() {
    const canopy = wind.bind(plants)
    plants.length = 0
    return canopy
  }

  return { group, registerPlant, bindWind, motion: wind.motion, sync, treeAt, axeAt, hasAxe, strike, update }
}
