import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three/webgpu'
import { Shapes } from '../web/town/geometry.ts'

function boxes(count) {
  const shapes = new Shapes()
  const group = new T.Group()
  for (let i = 0; i < count; i++) shapes.box(i * 4, 1, 0, 1, 2, 3, i ? 0x803040 : 0x305080, i * .2)
  shapes.finish(group)
  assert.equal(group.children.length, 1)
  return group.children[0]
}

test('scene batches generate identical WebGPU shaders across the uniform array limit', () => {
  const renderer = new T.WebGPURenderer({ canvas: { width: 640, height: 480 } })
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera()
  const lightsNode = new T.LightsNode()
  let reference
  for (const count of [1, 27, 1000, 1001]) {
    const mesh = boxes(count)
    const { geometry, instanceMatrix } = mesh
    assert.equal(geometry.instanceCount, count)
    assert.equal(instanceMatrix.array.length, count * 16)
    assert.equal(instanceMatrix.stride, 16)
    const columns = Object.entries(geometry.attributes).filter(([, a]) => a.data === instanceMatrix)
    assert.deepEqual(columns.map(([, a]) => [a.offset, a.itemSize]), [[0, 4], [4, 4], [8, 4], [12, 4]])
    assert.ok(geometry.attributes.color.isInstancedBufferAttribute)
    assert.equal(geometry.attributes.color.count, count)
    assert.ok(mesh.castShadow && mesh.receiveShadow && mesh.material.positionNode)
    const builder = renderer.backend.createNodeBuilder(mesh, renderer)
    Object.assign(builder, { scene, camera, lightsNode })
    builder.build()
    for (const [name] of columns) assert.ok(builder.vertexShader.includes(name))
    const shaders = [builder.vertexShader, builder.fragmentShader]
    reference ??= shaders
    assert.deepEqual(shaders, reference)
    geometry.dispose()
  }
})

test('batch transforms preserve native instance bounds, color and picking after live edits', () => {
  const batch = boxes(2)
  const native = new T.InstancedMesh(batch.primitive, batch.material, 2)
  const matrix = new T.Matrix4()
  const color = new T.Color()
  const ray = new T.Raycaster(new T.Vector3(14, 5, 0), new T.Vector3(0, -1, 0))
  batch.position.x = native.position.x = 10
  batch.updateMatrixWorld()
  native.updateMatrixWorld()
  for (let i = 0; i < 2; i++) {
    batch.getMatrixAt(i, matrix)
    native.setMatrixAt(i, matrix)
    batch.getColorAt(i, color)
    assert.equal(color.getHex(), i ? 0x803040 : 0x305080)
  }
  function checkBoundsAndHit() {
    native.computeBoundingSphere()
    native.computeBoundingBox()
    batch.computeBoundingBox()
    const hit = ray.intersectObject(batch)[0]
    assert.equal(hit.object, batch)
    assert.equal(hit.instanceId, 1)
    assert.deepEqual(hit.point, ray.intersectObject(native)[0].point)
    assert.deepEqual(batch.boundingSphere, native.boundingSphere)
    assert.deepEqual(batch.boundingBox, native.boundingBox)
  }
  checkBoundsAndHit()
  const version = batch.instanceMatrix.version
  matrix.setPosition(12, 1, 0)
  batch.setMatrixAt(1, matrix)
  native.setMatrixAt(1, matrix)
  assert.ok(batch.instanceMatrix.version > version)
  assert.equal(batch.boundingSphere, null)
  assert.equal(batch.boundingBox, null)
  assert.equal(ray.intersectObject(batch).length, 0)
  ray.ray.origin.x = 22
  checkBoundsAndHit()
  native.dispose()
  batch.geometry.dispose()
})
