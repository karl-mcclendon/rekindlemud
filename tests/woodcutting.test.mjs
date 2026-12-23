import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Color, DoubleSide, Group, Matrix4, Vector3 } from 'three/webgpu'
import { canopy } from '../web/town/canopy.ts'
import { resetSeed, Shapes } from '../web/town/geometry.ts'
import { woodcutting } from '../web/town/harvest.ts'
import { landscape } from '../web/town/land.ts'
import { Projection } from '../web/town/projection.ts'
import { cutHeight, prop } from '../web/town/props.ts'
import { rooms } from '../web/town/rooms.ts'

function grove(kind) {
  const tree = { x: 5, z: 5, kind }
  const map = { terrain: Array(10).fill('g'.repeat(10)), objects: [tree] }
  const wood = woodcutting(map, new Projection(map))
  const shapes = new Shapes()
  const scene = new Group()
  resetSeed(tree.x, tree.z, 713)
  const parts = shapes.instances(() => prop(shapes, kind, tree.x, tree.z))
  shapes.finish(scene)
  wood.registerPlant(tree, parts)
  wood.bindWind()
  function solid() {
    const parts = []
    scene.updateMatrixWorld()
    scene.traverse(mesh => {
      if (!mesh.geometry?.isInstancedBufferGeometry || !mesh.castShadow) return
      for (let i = 0; i < mesh.geometry.instanceCount; i++) {
        const matrix = new Matrix4()
        const color = new Color()
        mesh.getMatrixAt(i, matrix)
        mesh.getColorAt(i, color)
        matrix.premultiply(mesh.matrixWorld)
        const box = new Box3().setFromBufferAttribute(mesh.geometry.attributes.position).applyMatrix4(matrix)
        const opacity = mesh.material.opacityNode?.value ?? mesh.material.opacity
        if (box.max.y > 0) parts.push({ matrix, color, box, opacity, timber: mesh.primitive.type === 'BoxGeometry' })
      }
    })
    return parts
  }
  return { tree, wood, solid }
}

test('wind moves crowns above the local cut while roots and neighboring scenery stay fixed', () => {
  const shapes = new Shapes(() => 3)
  const scene = new Group()
  const trees = ['aspen', 'spruce', 'fir', 'tree'].map((kind, i) => {
    const object = { x: i * 4, z: 5, kind }
    const { x, z } = object
    resetSeed(x, z, 713)
    const parts = shapes.instances(() => shapes.upright(x, z, () => prop(shapes, kind, x, z)))
    return { object, parts, base: 3 }
  })
  const rock = shapes.instances(() => prop(shapes, 'rock', 7, 8))
  const post = shapes.instances(() => shapes.box(8, 1, 8, 0.2, 2, 0.2, 0x504138))
  shapes.finish(scene)
  const batches = scene.children.length
  const wind = canopy()
  const canopyBatches = wind.bind(trees).batches
  const crowns = canopyBatches.filter(mesh => mesh.material.side === DoubleSide)
  assert.ok(crowns.length)
  for (const { material } of crowns) {
    assert.ok(material.mrtNode)
    assert.ok(material.positionNode)
  }
  assert.equal(scene.children.length, batches)
  for (const { parts, object, base } of trees) {
    let reach = 0
    for (const part of parts) {
      const { mesh, index } = part
      if (!mesh.castShadow) continue
      const roots = mesh.geometry.getAttribute('treeRoot')
      assert.deepEqual([roots.getX(index), roots.getZ(index)], [object.x, object.z])
      assert.ok(Math.abs(roots.getY(index) - base - cutHeight) < 1e-6)
      const rest = new Matrix4()
      mesh.getMatrixAt(index, rest)
      const still = rest.clone()
      wind.clock.value = 0
      wind.bendPart(still, part)
      assert.deepEqual(still, rest)
      for (const time of [1, 2, 3, 4]) {
        const bent = rest.clone()
        wind.clock.value = time
        wind.bendPart(bent, part)
        const delta = Math.abs(bent.elements[14] - rest.elements[14])
        assert.ok(delta <= mesh.boundsPadding)
        reach = Math.max(reach, delta)
      }
      assert.equal(mesh.instanceMatrix.version, 0)
    }
    assert.ok(reach > .015, object.kind)
  }
  for (const { mesh } of rock) {
    assert.equal(mesh.geometry.hasAttribute('treeRoot'), false)
  }
  const timber = trees[0].parts.find(({ mesh }) => mesh.primitive.type === 'BoxGeometry').mesh
  assert.equal(post[0].mesh, timber)
  assert.equal(timber.material.mrtNode, null)
  const roots = timber.geometry.getAttribute('treeRoot')
  assert.equal(roots.getW(post[0].index), 0)
})

test('bushes sway from the slope surface without becoming woodcutting targets', () => {
  const bush = { kind: 'bush', x: 5, z: 5 }
  const map = {
    objects: [bush],
    terrain: Array(10).fill('g'.repeat(10)),
    heights: Array.from({ length: 11 }, () => Array.from({ length: 11 }, (_, x) => x * .25)),
  }
  const view = new Projection(map)
  const wood = woodcutting(map, view)
  const world = landscape(map, undefined, undefined, wood.registerPlant)
  wood.bindWind()
  const base = 5.5 * .25
  const pivot = new Vector3(bush.x, base, bush.z)
  const parts = world.children.filter(mesh => mesh.geometry.hasAttribute('treeRoot'))
  assert.ok(parts.some(mesh => mesh.material.side === DoubleSide))
  for (const mesh of parts) {
    const roots = mesh.geometry.getAttribute('treeRoot')
    for (let i = 0; i < roots.count; i++) {
      assert.deepEqual(new Vector3().fromBufferAttribute(roots, i), pivot)
      assert.ok(roots.getW(i) > 0)
    }
  }
  view.follow(bush, 0, 1440, 900)
  const hit = view.project(bush.x, base + .5, bush.z)
  assert.equal(wood.treeAt(hit.x, hit.y), undefined)
})

test('a felled tree keeps its exact bark and footprint and regrows without replaying a fall', () => {
  for (const kind of ['aspen', 'spruce', 'fir', 'tree', 'snag']) {
    const { tree, wood, solid } = grove(kind)
    const standing = solid()
    const base = standing.filter(part => part.timber && part.box.max.y < cutHeight + 0.1)
    assert.ok(base.some(part => part.box.min.y < 0.05 && part.box.max.y > 0.5), kind)
    wood.sync([], [tree])
    assert.equal(wood.update(0), false)
    assert.deepEqual(solid(), base, kind)
    wood.sync([], [])
    assert.deepEqual(solid(), standing, kind)
  }
})

test('a fresh cut tips the canopy away from the cutter and clears it once', () => {
  const { tree, wood, solid } = grove('aspen')
  const cutter = { x: 4, z: 5, swing: { ...tree, hit: 3 } }
  const bounds = () => solid().reduce((bounds, part) => bounds.union(part.box), new Box3())
  const before = bounds()
  wood.sync([], [tree], { cutters: [cutter], time: 1 })
  assert.equal(wood.update(1), true)
  assert.ok(Math.abs(bounds().max.y - before.max.y) < 0.01)
  assert.equal(wood.update(1.45), true)
  assert.ok(bounds().max.x > before.max.x + 1)
  assert.ok(bounds().max.y < before.max.y)
  wood.sync([], [tree], { cutters: [cutter], time: 1.5 })
  wood.update(1.9)
  assert.equal(wood.update(2), false)
  assert.ok(bounds().max.y < cutHeight + 0.1)
  wood.sync([], [])
  assert.deepEqual(bounds(), before)
})

test('a stump leaving the view restores the tree without a regrowth animation', () => {
  const { tree, wood, solid } = grove('aspen')
  const standing = solid()
  wood.sync([], [tree])
  wood.sync([], [], { time: 1, inScene: () => false })
  assert.equal(wood.update(1.2), false)
  assert.deepEqual(solid(), standing)
})

test('live regrowth fades the original tree above a solid stump and releases the temporary meshes', () => {
  for (const kind of ['aspen', 'spruce', 'fir', 'tree', 'snag']) {
    const { tree, wood, solid } = grove(kind)
    const standing = solid()
    wood.sync([], [tree])
    const base = solid()
    wood.sync([], [], { time: 10 })
    for (const [time, alpha] of [[10, 0], [10.4, 0.15625], [10.8, 0.5], [11.2, 0.84375]]) {
      assert.equal(wood.update(time), true)
      const pieces = solid()
      assert.equal(pieces.length, standing.length)
      assert.deepEqual(pieces.filter(p => p.opacity === 1), base)
      for (const part of pieces.filter(p => p.opacity !== 1)) {
        assert.ok(Math.abs(part.opacity - alpha) < 1e-6, kind)
        assert.ok(standing.some(p => p.color.equals(part.color) &&
          p.matrix.elements.every((n, i) => Math.abs(part.matrix.elements[i] - n) < 1e-5)), kind)
      }
      wood.sync([], [], { time })
    }
    assert.equal(wood.update(11.61), true)
    assert.equal(wood.update(11.7), false)
    assert.deepEqual(solid(), standing)
  }
})

test('a new cut during a fade cannot revive the tree at the end of the old transition', () => {
  const { tree, wood, solid } = grove('aspen')
  const standing = solid()
  wood.sync([], [tree])
  const stump = solid()
  wood.sync([], [], { time: 0 })
  wood.update(0.8)
  wood.sync([], [tree], { time: 0.9 })
  assert.equal(wood.update(2), false)
  assert.deepEqual(solid(), stump)
  wood.sync([], [])
  assert.deepEqual(solid(), standing)
})

test('picking follows visible ground axes, trunks, canopies and tree regrowth', () => {
  const axes = [{ x: 6, z: 5 }, { x: 7, z: 5 }]
  const trees = [
    { kind: 'aspen', x: 4, z: 4 },
    { kind: 'spruce', x: 4, z: 11 },
    { kind: 'fir', x: 11, z: 4 },
    { kind: 'tree', x: 11, z: 11 },
  ]
  const terrain = Array(16).fill('g'.repeat(16))
  const cabin = { kind: 'cabin', x: 8, z: 8 }
  const map = { terrain, axes, objects: [...trees, cabin] }
  const houses = rooms(map)
  const view = new Projection(map)
  const wood = woodcutting(map, view)
  landscape(map, houses.add, houses.registerObstruction, wood.registerPlant)
  wood.bindWind()
  view.follow({ x: 7, z: 7 }, 0, 1280, 800)
  const locations = trees.map(({ x, z }, i) => [
    view.project(x, 0.6, z),
    view.project(x, [2.8, 1.5, 3.2, 3.8][i], z),
  ])
  function aspenEdge({ x, y }) {
    for (let dx = 0; dx < 90; dx++) {
      if (wood.treeAt(x - dx, y) !== trees[0]) return dx
    }
    assert.fail('No edge to the aspen')
  }
  const [trunk, crown] = locations[0]
  const still = locations[0].map(aspenEdge)
  wood.update(1, 1)
  assert.equal(aspenEdge(trunk), still[0])
  assert.ok(aspenEdge(crown) > still[1])
  wood.update(2, 0)
  assert.deepEqual(locations[0].map(aspenEdge), still)
  wood.update(3, 3)
  const [left, right] = axes.map(({ x, z }) => view.project(x, 0.125, z))
  const check = removed => {
    wood.sync(axes.slice(removed.length), removed, { time: 2 })
    for (const [i, tree] of trees.entries()) {
      for (const p of locations[i]) {
        assert.equal(wood.treeAt(p.x, p.y), removed.includes(tree) ? undefined : tree)
      }
    }
  }
  check([])
  assert.equal(wood.axeAt(left.x, left.y), axes[0])
  assert.equal(wood.axeAt(left.x * 0.45 + right.x * 0.55, left.y * 0.45 + right.y * 0.55), axes[1])
  check([trees[3]])
  assert.equal(wood.axeAt(left.x, left.y), undefined)
  check(trees)
  check([trees[2]])
  check([])
  assert.equal(wood.axeAt(left.x, left.y), axes[0])
})

test('empty editor worlds never send empty instance buffers to the GPU', () => {
  const map = { terrain: Array(8).fill('g'.repeat(8)), objects: [] }
  const wood = woodcutting(map, new Projection(map))
  wood.sync([], [])
  wood.update(0)
  wood.group.traverse(mesh => {
    if (mesh.instanceMatrix) assert.ok(mesh.instanceMatrix.count > 0)
  })
})
