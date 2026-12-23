import { Frustum, Group, Matrix4, Mesh, Sphere, Vector3, type OrthographicCamera } from 'three/webgpu'
import { ShapeBatch } from './batch.ts'

class Patch extends Group {
  bounds = new Sphere()
}

export function sceneryPatches(world: Group) {
  const patches = new Map<string, Patch>()
  const bounds = new Sphere()
  const children = world.children.slice()
  world.clear()
  for (const mesh of children) {
    if (!(mesh instanceof Mesh) || (!(mesh instanceof ShapeBatch) && !mesh.geometry.hasAttribute('grassRoot'))) {
      world.add(mesh)
      continue
    }
    const shape = mesh instanceof ShapeBatch ? mesh : mesh.geometry
    if (!shape.boundingSphere) shape.computeBoundingSphere()
    mesh.updateMatrixWorld()
    bounds.copy(shape.boundingSphere!).applyMatrix4(mesh.matrixWorld)
    const { x, z } = bounds.center
    const key = Math.floor(x / 16) + ',' + Math.floor(z / 16)
    let patch = patches.get(key)
    if (!patch) {
      patch = new Patch()
      patches.set(key, patch)
      world.add(patch)
    }
    patch.bounds.union(bounds)
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false
    patch.add(mesh)
  }
  const view = new Frustum()
  const matrix = new Matrix4()
  return (camera: OrthographicCamera, shadow: Frustum, ahead?: Mesh) => {
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    view.setFromProjectionMatrix(matrix, camera.coordinateSystem)
    for (const patch of patches.values()) {
      patch.visible = patch === ahead?.parent || view.intersectsSphere(patch.bounds) || shadow.intersectsSphere(patch.bounds)
    }
  }
}

export function nearbyScenery(world: Group, camera: OrthographicCamera) {
  const view = new Frustum()
  const margin = new Frustum()
  const projection = new Matrix4()
  const position = new Vector3()
  let right = 0
  let top = 0
  const pending: Mesh[] = []
  let cursor = 0
  let remaining = 0

  function refreshView() {
    position.copy(camera.position)
    right = camera.right / camera.zoom
    top = camera.top / camera.zoom
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    view.setFromProjectionMatrix(projection, camera.coordinateSystem)
    margin.copy(view)
    for (let i = 0; i < 4; i++) margin.planes[i].constant += 3
    remaining = pending.length
  }

  refreshView()
  const materials = new Set<Mesh['material']>()
  for (const mesh of world.children.flatMap(child => child instanceof Patch ? child.children : [child])) {
    if (!(mesh instanceof Mesh) || !mesh.visible || !mesh.frustumCulled ||
        Array.isArray(mesh.material) || !mesh.material.visible) continue
    if (view.intersectsObject(mesh)) materials.add(mesh.material)
    else pending.push(mesh)
  }
  const first: Mesh[] = []
  for (let i = pending.length - 1; i >= 0 && first.length < 4; i--) {
    const mesh = pending[i]
    if (materials.has(mesh.material) || !margin.intersectsObject(mesh)) continue
    first.push(mesh)
    materials.add(mesh.material)
    pending.splice(i, 1)
  }
  remaining = pending.length

  function next() {
    if (!pending.length) return
    if (position.distanceToSquared(camera.position) >= 1 ||
        right !== camera.right / camera.zoom || top !== camera.top / camera.zoom) refreshView()
    for (let i = 0; remaining > 0 && i < 64; i++) {
      remaining--
      if (cursor >= pending.length) cursor = 0
      const mesh = pending[cursor]
      if (!margin.intersectsObject(mesh)) {
        cursor++
        continue
      }
      pending.splice(cursor, 1)
      if (mesh.visible && mesh.frustumCulled && !view.intersectsObject(mesh)) return mesh
    }
  }

  return { first, next }
}
