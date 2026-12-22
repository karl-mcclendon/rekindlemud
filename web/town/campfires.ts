import { FlameGeometry, flameMaterial } from './flames.ts'
import { gust } from './air.ts'
import * as T from 'three/webgpu'
import type { Tile } from '../protocol.ts'
import { Joint, Rig } from '../figures/rig.ts'
import { heightAt } from '../elevation.ts'
import { doorway, hasDoor } from '../world.ts'
import { wear } from './geometry.ts'
import type { Projection } from './projection.ts'

function firepit() {
  const rig = new Rig()
  const g = new Joint(rig, 0, 0, 0)
  g.loft(0x332b29, 0, [[-.11, .32, .33], [.052, .4, .389]], 9)
  const stones = [0x68615b, 0x46474b, 0x72665c, 0x565452]
  for (let i = 0; i < 9; i++) {
    const a = 2 * Math.PI * i / 9
    g.gem(stones[i % 4], .403 * Math.sin(a), .067, .407 * Math.cos(a),
      .17, .131 + .018 * Math.cos(4 * a), .165, .31 * Math.sin(a))
  }
  for (const s of [-1, 1]) {
    g.box(0x502f22, 0, .127, .147 * s, .683, .118, .124, .074 * s, .251)
    g.box(0x392a23, .142 * s, .212, 0, .135, .101, .621, .151, .204 * s)
    g.box(0x9a5632, .142 * s, .155, .31 * s, .113, .081, .013, .151, .204 * s)
  }
  return rig.geometry()
}

export function campfires(view: Projection) {
  const group = new T.Group()
  const material = new T.MeshStandardNodeMaterial({ vertexColors: true, flatShading: true, roughness: 1 })
  material.colorNode = wear
  const pits = new T.InstancedMesh(firepit(), material, 256)
  pits.castShadow = pits.receiveShadow = true
  const burning = new T.InstancedMesh(new FlameGeometry('campfire'), flameMaterial(), 256)
  const preview = new T.Mesh(pits.geometry, material)
  preview.visible = false
  pits.count = burning.count = 0
  group.add(pits, burning, preview)
  const matrix = new T.Matrix4()
  const up = new T.Vector3(0, 1, 0)
  const normal = new T.Vector3()
  const tilt = new T.Quaternion()
  const { map } = view
  const entrances = map.objects.filter(o => hasDoor(o.kind)).map(doorway)
  let fires: Tile[] = []
  let lastTime = -1

  function position({ x, z }: Tile) {
    normal.set(heightAt(map, x - .5, z) - heightAt(map, x + .5, z),
      1, heightAt(map, x, z - .5) - heightAt(map, x, z + .5)).normalize()
    return matrix.makeRotationFromQuaternion(tilt.setFromUnitVectors(up, normal)).setPosition(x, heightAt(map, x, z), z)
  }

  function sync(next: Tile[]) {
    fires = next
    pits.count = burning.count = fires.length
    for (const [i, tile] of fires.entries()) pits.setMatrixAt(i, position(tile))
    pits.instanceMatrix.needsUpdate = true
    pits.boundingSphere = burning.boundingSphere = null
    lastTime = -1
    animate(0)
  }

  function animate(t: number) {
    if (!fires.length || !group.visible || lastTime === t) return
    lastTime = t
    burning.geometry.animate(t, 0, 0)
    for (let i = 0; i < fires.length; i++) {
      pits.getMatrixAt(i, matrix)
      const phase = t * 10 + fires[i].x * 1.87 + fires[i].z * 3.57
      const height = .92 + .101 * Math.sin(phase) + .083 * Math.sin(phase * 2.63)
      matrix.elements[13] += .158
      matrix.elements[5] *= height
      const wind = gust(fires[i].x, fires[i].z, t)
      matrix.elements[4] += .088 * Math.sin(phase * .71) - .09 * wind
      matrix.elements[6] += .56 * wind
      burning.setMatrixAt(i, matrix)
    }
    burning.instanceMatrix.needsUpdate = true
  }

  function pick(p: { x: number; y: number }) {
    if (!fires.length || !group.visible) return
    let closest: Tile | undefined
    let radius = 23 * view.camera.zoom
    for (let i = 0; i < fires.length; i++) {
      const tile = fires[i]
      pits.getMatrixAt(i, matrix)
      const y = matrix.elements[13] + .274
      const point = view.project(tile.x, y, tile.z)
      const distance = Math.hypot(point.x - p.x, point.y - p.y)
      if (distance < radius && !view.occluded(point.x, point.y, y)) {
        closest = tile
        radius = distance
      }
    }
    if (closest) return { ...closest, kind: 'campfire' as const }
  }

  function show(tile?: Tile) {
    preview.visible = !!tile
    if (tile) position(tile).decompose(preview.position, preview.quaternion, preview.scale)
  }

  function reserved(tile: Tile) {
    return entrances.some(t => t.x === tile.x && t.z === tile.z) ||
      map.axes?.some(t => t.x === tile.x && t.z === tile.z)
  }

  return { group, sync, animate, pick, show, reserved }
}
