import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Group, Mesh, OrthographicCamera, Vector3 } from 'three/webgpu'
import { FlameGeometry, flameMaterial, sceneryFlames } from '../web/town/flames.ts'
import { Shapes } from '../web/town/geometry.ts'
import { workshop } from '../web/town/workshops.ts'

test('flame tips move independently, bases stay planted and replaying a frame is deterministic', () => {
  for (const kind of ['hearth', 'campfire', 'forge', 'oven', 'lodge', 'candle']) {
    const geometry = new FlameGeometry(kind)
    const points = geometry.getAttribute('position')
    geometry.animate(0, 98, 93)
    const start = points.array.slice()
    geometry.animate(.25, 98, 93)
    const rises = new Set()
    for (let j = 0; j < points.count; j++) {
      const position = new Vector3().fromBufferAttribute(points, j)
      assert.ok(geometry.boundingSphere.containsPoint(position), kind)
      const y = start[j * 3 + 1]
      if (y === 0) assert.deepEqual(position.toArray(), Array.from(start.slice(j * 3, j * 3 + 3)))
      if (y > 0) rises.add(position.y / y)
    }
    assert.ok(rises.size > (kind === 'candle' ? 0 : 3), kind)
    assert.notDeepEqual(points.array, start)
    geometry.animate(0, 98, 93)
    assert.deepEqual(points.array, start)
  }
})

test('a flame keeps its visible width when its stand rotates', () => {
  const world = new Group()
  const candle = new Mesh(new FlameGeometry('candle'), flameMaterial())
  world.add(candle)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  camera.position.set(5, 7, 5)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const flames = sceneryFlames(world, camera)
  const widths = []
  for (let i = 0; i < 8; i++) {
    candle.rotation.y = i * Math.PI / 4
    flames.collect()
    assert.ok(flames.animate(0))
    const points = candle.geometry.getAttribute('position')
    const base = []
    for (let j = 0; j < points.count; j++) {
      if (points.getY(j) !== 0) continue
      base.push(new Vector3().fromBufferAttribute(points, j).applyMatrix4(candle.matrixWorld).project(camera).x)
    }
    widths.push(Math.max(...base) - Math.min(...base))
  }
  assert.ok(Math.min(...widths) > 0)
  assert.ok(Math.max(...widths) - Math.min(...widths) < 1e-6)
})

test('a cooking fire follows its raised site and only animates when visible', () => {
  const world = new Group()
  const g = new Shapes(() => 2)
  g.upright(3, 5, () => workshop(g, 'hearth', 3, 5, 1))
  g.finish(world)
  const fire = world.children.find(mesh => mesh.geometry instanceof FlameGeometry)
  assert.deepEqual(fire.position.toArray(), [3, 2.219, 5])
  const camera = new OrthographicCamera(-4, 4, 4, -4, 0.1, 20)
  camera.position.set(3, 2, 10)
  camera.updateMatrixWorld()
  const flames = sceneryFlames(world, camera)
  assert.equal(flames.animate(1), true)
  const lit = fire.geometry.attributes.position.array.slice()
  camera.position.x = 30
  camera.updateMatrixWorld()
  assert.equal(flames.animate(2), false)
  assert.deepEqual(fire.geometry.attributes.position.array, lit)
  camera.position.x = 3
  camera.updateMatrixWorld()
  fire.visible = false
  flames.collect()
  assert.equal(flames.animate(3), false)
})
