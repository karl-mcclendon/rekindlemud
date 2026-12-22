import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Group, OrthographicCamera, Vector3 } from 'three/webgpu'
import { FlameGeometry, sceneryFlames } from '../web/town/flames.ts'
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
