import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Group, Matrix4, Vector2 } from 'three/webgpu'
import { resetSeed, Shapes } from '../web/town/geometry.ts'
import { wall, wallLayout } from '../web/town/walls.ts'

const tolerance = 1e-5

function masonry(cells, ground = () => 'g') {
  const terrain = Array.from({ length: 8 }, (_, z) => Array.from({ length: 8 }, (_, x) => ground(x, z)).join(''))
  const objects = cells.map(([x, z]) => ({ kind: 'wall', x, z }))
  const grid = wallLayout({ terrain, objects })
  const shapes = new Shapes()
  for (const [x, z] of cells) {
    resetSeed(x, z)
    wall(shapes, grid, x, z)
  }
  const scene = new Group()
  shapes.finish(scene)
  const blocks = []
  const matrix = new Matrix4()
  for (const mesh of scene.children) {
    if (mesh.primitive?.type === 'BoxGeometry') {
      for (let i = 0; i < mesh.geometry.instanceCount; i++) {
        mesh.getMatrixAt(i, matrix)
        const m = matrix.elements
        const axis = new Vector2(m[0], m[2])
        const length = axis.length()
        const center = new Vector2(m[12], m[14])
        const depth = Math.hypot(m[8], m[10])
        const top = m[13] + m[5] / 2
        const axes = [axis.normalize(), new Vector2(m[8], m[10]).normalize()]
        const radius = (v) => (Math.abs(v.dot(axes[0])) * length + Math.abs(v.dot(axes[1])) * depth) / 2
        blocks.push({ center, length, axes, radius, top, bottom: top - m[5] })
      }
    }
    mesh.geometry.dispose()
  }
  return blocks
}

function covers(blocks, x, z, y) {
  const point = new Vector2(x, z)
  return blocks.some(({ center, axes, radius, top, bottom }) =>
    bottom <= y && top >= y && axes.every((v) => Math.abs(point.dot(v) - center.dot(v)) <= radius(v) + tolerance)
  )
}

function checkCaps(blocks) {
  const caps = blocks.filter((block) => block.top > 1.28)
  assert.ok(caps.length)
  for (const [i, a] of caps.entries()) {
    for (const b of caps.slice(i + 1)) {
      if (Math.abs(a.top - b.top) > tolerance) continue
      const delta = a.center.clone().sub(b.center)
      assert.ok([...a.axes, ...b.axes].some((v) =>
        Math.abs(delta.dot(v)) >= a.radius(v) + b.radius(v) - tolerance
      ), 'coplanar caps must not overlap')
    }
  }
  return caps
}

test('both diagonal slopes form full-width continuous courses to the map edge', () => {
  for (const direction of [-1, 1]) {
    const z = direction === 1 ? 0 : 7
    const blocks = masonry([0, 1, 2, 3].map((x) => [x, z + direction * x]))
    const caps = checkCaps(blocks)
    assert.equal(caps.length, 4)
    assert.ok(Math.abs(caps.reduce((sum, cap) => sum + cap.length, 0) - (3 * Math.SQRT2 + 0.5)) < tolerance)
    for (const y of [0.14, 0.43, 0.72, 1.01, 1.22]) {
      for (let i = 0; i <= 48; i++) {
        const x = i / 16
        for (const d of [-0.176, 0, 0.176]) assert.ok(covers(blocks, x + d, z + direction * (x - d), y))
      }
    }
    assert.ok(!covers(blocks, 1.2, z + direction * 0.8, 1.22))
  }
})

test('an existing cardinal route around either side of a corner suppresses the diagonal', () => {
  for (const via of [[[2, 3]], [[3, 2]], [[2, 3], [3, 2]]]) {
    const caps = checkCaps(masonry([[2, 2], [3, 3], ...via]))
    assert.ok(caps.every(({ axes: [v] }) => Math.abs(v.x * v.y) < tolerance))
  }
})

test('diagonal forks and four-way crossings share a single covered center', () => {
  const arms = [[2, 2], [4, 2], [2, 4], [4, 4]]
  for (let count = 2; count <= 4; count++) {
    const blocks = masonry([[3, 3], ...arms.slice(0, count)])
    checkCaps(blocks)
    for (const [x, z] of arms.slice(0, count)) {
      for (let i = 0; i <= 16; i++) assert.ok(covers(blocks, 3 + (x - 3) * i / 16, 3 + (z - 3) * i / 16, 1.22))
    }
  }
})

test('diagonal branches reach both edges of shifted horizontal and vertical paving runs', () => {
  for (const vertical of [true, false]) {
    const tile = (x, z) => vertical ? [z, x] : [x, z]
    for (const side of [-1, 0, 1]) {
      const cells = [tile(2, 3), tile(3, 3), tile(4, 2), tile(4, 4)]
      const blocks = masonry(cells, (x, z) => [3, 3 + side].includes(vertical ? x : z) ? 'p' : 'g')
      checkCaps(blocks)
      assert.ok(covers(blocks, ...tile(2.5, 3 - 0.25 * side), 1.22))
      for (const sign of [-1, 1]) {
        for (let i = 0; i <= 32; i++) {
          const point = tile(3 + i / 32, 3 + sign * i / 32)
          assert.ok(covers(blocks, ...point, 1.22))
          assert.ok(covers(blocks, ...point, 0.43))
        }
      }
    }
  }
})
