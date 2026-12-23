import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { positionLocal } from 'three/tsl'
import { ShapeBatch } from '../web/town/batch.ts'
import { foliage } from '../web/town/boughs.ts'
import { foliageMotion } from '../web/town/foliage-motion.ts'
import { woodcutting } from '../web/town/harvest.ts'
import { landscape } from '../web/town/land.ts'
import { Projection } from '../web/town/projection.ts'
import { vegetationShadows } from '../web/town/vegetation-shadows.ts'
import { SUN } from '../web/town/world.ts'

function daylight() {
  const sun = new T.DirectionalLight()
  sun.position.copy(SUN)
  const camera = sun.shadow.camera
  Object.assign(camera, { left: -25, right: 25, bottom: -25, top: 25, far: 136 })
  camera.updateProjectionMatrix()
  sun.updateMatrixWorld()
  sun.shadow.updateMatrices(sun)
  return sun
}

test('static scenery drawn after a windblown branch keeps its own shadow position', () => {
  const scene = new T.Scene()
  scene.overrideMaterial = new T.MeshBasicNodeMaterial()
  scene.overrideMaterial.isShadowPassMaterial = true
  const camera = daylight().shadow.camera
  const branch = foliage(foliageMotion())
  const positions = []
  const renderer = { _handleObjectFunction: (_, material) => positions.push(material.positionNode) }
  for (const material of [branch, new T.MeshStandardMaterial()]) {
    const mesh = new T.Mesh(new T.BoxGeometry(), material)
    T.WebGPURenderer.prototype.renderObject.call(renderer, mesh, scene, camera, mesh.geometry, material)
  }
  assert.ok(positions[0])
  assert.equal(positions[1], null)
})

test('the shadow mesh keeps exact faces, including trees outside the view casting into it', () => {
  const camera = new T.OrthographicCamera(-4, 4, 4, -4, 0.1, 220)
  camera.position.set(50, 50 * Math.SQRT2, 50)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const sun = daylight()
  const upstream = new T.Vector3().copy(SUN).normalize().multiplyScalar(10)
  const downstream = new T.Vector3(-7, 0, 7)
  assert.ok(upstream.clone().project(camera).x > 1)
  assert.ok(downstream.clone().project(camera).x < -1)
  const matrices = [upstream, downstream].flatMap(p => new T.Matrix4().makeTranslation(p).elements)
  const box = new T.BoxGeometry()
  const source = new ShapeBatch(box, new T.MeshBasicMaterial(), new Float32Array(matrices), new Float32Array(6))
  source.geometry.setAttribute('treeRoot', new T.InstancedBufferAttribute(new Float32Array(8), 4))
  source.castShadow = true
  const update = vegetationShadows(camera, sun, { batches: [source], position: positionLocal })
  update(true)
  const [caster] = source.children
  const mesh = caster.geometry
  assert.ok(source.layers.test(camera.layers) && !source.layers.test(sun.shadow.camera.layers))
  assert.ok(caster.layers.test(sun.shadow.camera.layers) && !caster.layers.test(camera.layers))
  assert.equal(mesh.instanceCount, 1)
  assert.deepEqual(Array.from(mesh.attributes.shapeOrigin.data.array.slice(0, 16)), [...source.instanceMatrix.array.slice(0, 16)])
  assert.equal(mesh.attributes.position.count, 8)
  assert.equal(mesh.index.count, box.index.count)
  for (let i = 0; i < box.index.count; i++) {
    const point = (g) => new T.Vector3().fromBufferAttribute(g.attributes.position, g.index.getX(i))
    assert.deepEqual(point(mesh), point(box))
  }
  camera.zoom = 0.3
  camera.updateProjectionMatrix()
  update(false)
  assert.equal(mesh.instanceCount, 2)
  camera.zoom = 1
  camera.updateProjectionMatrix()
  update(false)
  assert.equal(mesh.instanceCount, 1)
  camera.position.add(downstream)
  camera.updateMatrixWorld()
  update(false)
  assert.equal(mesh.instanceCount, 2)
})

test('a stationary camera refreshes shadow transforms on felling and regrowth', () => {
  const tree = { kind: 'aspen', x: 5, z: 5 }
  const map = { terrain: Array(12).fill('g'.repeat(12)), objects: [tree] }
  const view = new Projection(map)
  view.follow(tree, 0, 1440, 900)
  const wood = woodcutting(map, view)
  const world = landscape(map, undefined, undefined, wood.registerPlant)
  const canopy = wood.bindWind()
  world.updateMatrixWorld()
  const update = vegetationShadows(view.camera, daylight(), canopy)
  update(true)
  const crown = canopy.batches.find(o => o.material.side === T.DoubleSide)
  const [caster] = crown.children
  const buffer = caster.geometry.attributes.shapeOrigin.data
  const standing = buffer.array.slice()
  const version = buffer.version
  wood.update(1, 1)
  update(false)
  assert.equal(buffer.version, version)
  wood.sync([], [tree])
  update(false)
  assert.notDeepEqual(buffer.array, standing)
  assert.equal(buffer.array[0], 0)
  assert.equal(buffer.array[5], 0)
  assert.equal(buffer.array[10], 0)
  wood.sync([], [], { time: 2 })
  wood.update(2.8, 2.8)
  update(false)
  assert.notDeepEqual(buffer.array, standing)
  wood.update(3.7, 3.7)
  update(false)
  assert.deepEqual(buffer.array, standing)
  assert.equal(crown.children.length, 1)
})
