import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Group, Matrix4, Vector3 } from 'three/webgpu'
import { fenceLinks } from '../web/fence-links.ts'
import { doorway, footprint } from '../web/world.ts'
import { resetSeed, Shapes } from '../web/town/geometry.ts'
import { furnishings } from '../web/town/furnishings.ts'
import { houses } from '../web/town/houses.ts'
import { village } from '../web/town/village.ts'

function parts(kind, facing, fences) {
  const shapes = new Shapes()
  const scene = new Group()
  resetSeed(13, 9, 713)
  assert.equal(village(shapes, kind, 13, 9, facing, fences), true)
  shapes.finish(scene)
  const boxes = []
  const transform = new Matrix4()
  for (const mesh of scene.children) {
    if (!mesh.geometry.isInstancedBufferGeometry || mesh.material.transparent) continue
    mesh.geometry.computeBoundingBox()
    for (let i = 0; i < mesh.geometry.instanceCount; i++) {
      mesh.getMatrixAt(i, transform)
      boxes.push(mesh.geometry.boundingBox.clone().applyMatrix4(transform))
    }
    mesh.geometry.dispose()
  }
  return boxes
}

test('rotating village objects keeps solid geometry inside the footprint with a small allowance for trim', () => {
  for (const kind of [...Object.keys(houses), ...Object.keys(furnishings), 'well']) {
    const r = footprint(kind) / 2 + 0.1
    const height = kind === 'greathall' ? 13.6 : kind === 'lodge' ? 9.5 : kind === 'forge' ? 8.4 : 8
    const limit = new Box3(new Vector3(13 - r, -0.05, 9 - r), new Vector3(13 + r, height, 9 + r))
    for (let facing = 0; facing < 4; facing++) {
      const boxes = parts(kind, facing)
      assert.ok(boxes.length)
      for (const box of boxes) assert.ok(limit.containsBox(box), kind + ' ' + JSON.stringify(box))
    }
  }
})

test('each building has a front step at the entrance used for walking and interaction', () => {
  for (const kind of Object.keys(houses)) {
    for (let facing = 0; facing < 4; facing++) {
      const boxes = parts(kind, facing)
      const door = doorway({ kind, facing, x: 13, z: 9 })
      const inset = 1 - 1.2 / (footprint(kind) + 1)
      const step = new Vector3(13 + (door.x - 13) * inset, 0.08, 9 + (door.z - 9) * inset)
      assert.ok(boxes.some(box => box.containsPoint(step)), kind)
    }
  }
})

test('fence rails turn at neighboring posts and join isolated diagonals regardless of facing', () => {
  const fences = fenceLinks({
    terrain: Array(13).fill('g'.repeat(16)),
    objects: [[12, 9], [13, 9], [13, 10], [14, 8], [12, 10]].map(([x, z]) => ({ x, z, kind: 'fence' })),
  })
  assert.deepEqual(fences(13, 9), [{ x: -1, z: 0 }, { x: 0, z: 1 }, { x: 1, z: -1 }])
  assert.deepEqual(fences(14, 8), [{ x: -1, z: 1 }])
  for (let facing = 0; facing < 4; facing++) {
    const boxes = parts('fence', facing, fences)
    for (const { x, z } of fences(13, 9)) {
      for (const y of [0.36, 0.8]) {
        const end = new Vector3(13 + x * 0.499, y, 9 + z * 0.499)
        assert.ok(boxes.some(box => box.containsPoint(end)))
      }
    }
  }
})
