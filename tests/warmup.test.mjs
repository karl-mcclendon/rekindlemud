import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, Frustum, Group, Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, WebGPUCoordinateSystem } from 'three/webgpu'
import { ShapeBatch } from '../web/town/batch.ts'
import { nearbyScenery, sceneryPatches } from '../web/town/warmup.ts'

function fixture() {
  const world = new Group()
  const camera = new OrthographicCamera(-5, 5, 5, -5, 0.1, 20)
  camera.coordinateSystem = WebGPUCoordinateSystem
  camera.updateProjectionMatrix()
  camera.position.z = 10
  camera.updateMatrixWorld()
  const geometry = new BoxGeometry()
  function add(x, material = new MeshBasicMaterial()) {
    const mesh = new Mesh(geometry, material)
    mesh.position.x = x
    world.add(mesh)
    return mesh
  }
  function prepare() {
    world.updateMatrixWorld()
    return nearbyScenery(world, camera)
  }
  return { world, camera, geometry, add, prepare }
}

test('scenery remains available for the camera, offscreen shadows and upcoming frames', () => {
  const { world, camera, geometry, add, prepare } = fixture()
  function place(x) {
    const matrix = new Float32Array(new Matrix4().makeTranslation(x, 0, 0).elements)
    const mesh = new ShapeBatch(geometry, new MeshBasicMaterial(), matrix, new Float32Array([1, 1, 1]))
    world.add(mesh)
    return mesh
  }
  const here = place(0), next = place(-7), shadow = place(40), far = place(90)
  const actor = add(40)
  const cull = sceneryPatches(world)
  const sun = camera.clone()
  sun.position.x = 40
  sun.updateMatrixWorld()
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse), sun.coordinateSystem)
  cull(camera, frustum)
  assert.equal(actor.parent, world)
  assert.ok(here.parent.visible && shadow.parent.visible)
  assert.ok(!next.parent.visible && !far.parent.visible)
  assert.deepEqual(prepare().first, [next])
  cull(camera, frustum, next)
  assert.ok(next.parent.visible)
  camera.position.x = 90
  camera.updateMatrixWorld()
  cull(camera, frustum)
  assert.ok(far.parent.visible && shadow.parent.visible)
  assert.ok(!here.parent.visible && !next.parent.visible)
})

test('initial preparation only selects new neighboring materials and preserves hidden objects', () => {
  const { world, add, prepare } = fixture()
  const visible = add(0)
  const near = add(7, visible.material)
  const river = add(-7)
  const bend = add(-8, river.material)
  const hidden = add(7)
  hidden.visible = false
  add(16)
  const actors = new Group()
  actors.add(add(7))
  world.add(actors)
  const { first, next } = prepare()
  assert.equal(first.length, 1)
  assert.ok(first.includes(river) || first.includes(bend))
  assert.deepEqual(new Set([...first, next(), next()]), new Set([near, river, bend]))
  assert.equal(next(), undefined)
  assert.equal(hidden.visible, false)
  assert.ok(world.children.every(child => child.frustumCulled))
})

test('initial material selection is capped and travel scans a bounded number of chunks per frame', () => {
  const { add, prepare } = fixture()
  const visible = add(0)
  for (let i = 0; i < 64; i++) add(40, visible.material)
  const edge = new Set(Array.from({ length: 8 }, () => add(7)))
  const { first, next } = prepare()
  assert.equal(first.length, 4)
  assert.equal(next(), undefined)
  assert.deepEqual(new Set([...first, next(), next(), next(), next()]), edge)
  assert.equal(next(), undefined)
})

test('travel uses instance bounds, skips visible chunks after a jump and never prepares a chunk twice', () => {
  const { world, camera, geometry, add, prepare } = fixture()
  const visible = add(0)
  add(12)
  const transform = new Float32Array(new Matrix4().makeTranslation(19, 0, 0).elements)
  const trees = new ShapeBatch(geometry, visible.material, transform, new Float32Array([1, 1, 1]))
  world.add(trees)
  const { first, next } = prepare()
  assert.deepEqual(first, [])
  assert.equal(next(), undefined)
  camera.position.x = 12
  camera.updateMatrixWorld()
  assert.equal(next(), trees)
  assert.equal(next(), undefined)
  camera.position.x = 0
  camera.updateMatrixWorld()
  assert.equal(next(), undefined)
})
