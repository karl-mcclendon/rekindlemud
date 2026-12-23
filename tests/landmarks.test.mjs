import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Projection } from '../web/town/projection.ts'
import { house } from '../web/town/houses.ts'
import { footprint, kinds } from '../web/world.ts'

function pick(objects) {
  const view = new Projection({ terrain: Array(19).fill('g'.repeat(19)), objects })
  view.follow({ x: 9, z: 9 }, 0.1, 390, 844)
  return (x, height, z) => {
    const point = view.project(x, height, z)
    return view.hit(point.x, point.y)
  }
}

test('clicking a roof or facade walks to the entrance for every facing', () => {
  for (const kind of kinds.filter(kind => footprint(kind) > 1 && kind !== 'stonehead')) {
    const r = (footprint(kind) + 1) / 2
    const doors = [[9, 9 + r], [9 + r, 9], [9, 9 - r], [9 - r, 9]]
    for (const [facing, [x, z]] of doors.entries()) {
      const building = { x: 9, z: 9, kind, facing }
      const hit = pick([building])
      const expected = { tile: { x, z }, building }
      const shape = house(kind)
      assert.deepEqual(hit(9, shape ? shape.height + shape.rise : 3, 9), expected)
      assert.deepEqual(hit(9, 1, 8 + r), expected)
      assert.deepEqual(hit(9 + r, 0, 9), { tile: { x: 9 + r, z: 9 } })
    }
  }
})

test('a buried head blocks its footprint without a doorway', () => {
  const hit = pick([{ kind: 'stonehead', x: 9, z: 9 }])
  for (let x = 8; x <= 10; x++)
    for (let z = 8; z <= 10; z++) assert.equal(hit(x, 0, z), null)
  assert.deepEqual(hit(9, 0, 11), { tile: { x: 9, z: 11 } })
})

test('clicking a building never routes into an obstructed doorway', () => {
  const hit = pick([{ kind: 'clinic', x: 9, z: 9 }, { kind: 'crate', x: 9, z: 13 }])
  assert.equal(hit(9, 2, 9), null)
})
