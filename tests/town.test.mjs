import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Group } from 'three'
import { inBounds, kinds, open, validateMap } from '../web/world.ts'
import { Shapes } from '../web/town/geometry.ts'
import { landscape } from '../web/town/land.ts'
import { Projection } from '../web/town/projection.ts'
import { wall, wallLayout } from '../web/town/walls.ts'

function field(width = 12, height = 8) {
  return {
    version: 1,
    name: 'Meadow',
    spawn: { x: 0, z: 0 },
    terrain: Array(height).fill('g'.repeat(width)),
    objects: [],
  }
}

test('the world shipped with the server has a legal spawn', () => {
  const source = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8'))
  const world = validateMap(source)
  assert.deepEqual(world, source)
  assert.ok(open(world, world.spawn.x, world.spawn.z))
})

test('rectangular maps use zero-based columns for x and rows for z', () => {
  for (const [width, height] of [
    [8, 96],
    [96, 8],
    [8, 128],
    [128, 8],
    [128, 128],
    [192, 192],
    [256, 8],
    [8, 256],
    [256, 256],
    [384, 8],
    [8, 384],
    [384, 384],
    [41, 41],
  ]) {
    const map = validateMap(field(width, height))
    for (const [x, z] of [
      [0, 0],
      [width - 1, height - 1],
    ]) {
      assert.ok(inBounds(map, x, z))
      assert.ok(open(map, x, z))
    }
    for (const [x, z] of [
      [-1, 0],
      [0, -1],
      [width, 0],
      [0, height],
    ]) {
      assert.equal(inBounds(map, x, z), false)
      assert.equal(open(map, x, z), false)
    }
  }
})

test('water, mountains and scenery block movement while ordinary land stays walkable', () => {
  const map = field()
  map.terrain[2] = 'gdpswmgggggg'
  map.objects = ['tree', 'rock', 'wall', 'bush'].map((kind, x) => ({ kind, x, z: 4 }))
  assert.deepEqual(validateMap(JSON.parse(JSON.stringify(map))), map)
  for (let x = 0; x < 4; x++) {
    assert.ok(open(map, x, 2))
    assert.equal(open(map, x, 4), false)
  }
  assert.ok(inBounds(map, 4, 2))
  assert.equal(open(map, 4, 2), false)
  assert.equal(open(map, 5, 2), false)
  assert.ok(open(map, 2, 5))
  const sizes = {
    greathall: 7, forge: 5, hall: 4, cabin: 2, lodge: 5, store: 4, clinic: 3, bank: 3, bakery: 5,
    weavery: 5, joinery: 5, tanyard: 5, well: 1, stall: 1, stonehead: 1,
  }
  for (const kind of kinds) {
    const site = field(19, 19)
    site.objects = [{ kind, x: 9, z: 9 }]
    validateMap(site)
    const radius = sizes[kind] ?? 0
    for (let z = 0; z <= 18; z++)
      for (let x = 0; x <= 18; x++)
        assert.equal(open(site, x, z), Math.max(Math.abs(x - 9), Math.abs(z - 9)) > radius, kind)
  }
})

test('malformed or incompatible files fail validation before rendering', () => {
  const map = field()
  const invalid = [
    null,
    [],
    {},
    { ...map, version: 2 },
    { ...map, description: 'Old location text.' },
    { ...map, unexpected: false },
    { ...map, name: ' ' },
    { ...map, name: 'x'.repeat(49) },
    { ...map, spawn: [2, 2] },
    { ...map, objects: [{ kind: { tree: null }, x: 1, z: 2 }] },
    { ...map, objects: [['tree', 1, 2]] },
    field(7, 8),
    field(8, 7),
    field(385, 8),
    field(8, 385),
    { ...map, terrain: [...map.terrain, 'g'.repeat(11)] },
    { ...map, terrain: [...map.terrain, 'x'.repeat(12)] },
    { ...map, terrain: [...map.terrain, null] },
  ]
  for (const row of invalid) assert.throws(() => validateMap(row), Error)
})

test('objects cannot overlap or occupy water or mountains, and the spawn must remain open', () => {
  const map = field()
  map.terrain[3] = 'w'.repeat(12)
  map.terrain[4] = 'm'.repeat(12)
  const tree = { kind: 'tree', x: 2, z: 1 }
  for (const objects of [
    [tree, { ...tree, kind: 'rock' }],
    [{ ...tree, kind: 'oak' }],
    [{ ...tree, z: 3 }],
    [{ ...tree, z: 4 }],
    [{ ...tree, facing: 4 }],
    [{ ...tree, x: 12 }],
    [{ ...tree, z: -1 }],
    [{ ...tree, x: 1.5 }],
    [null],
    null,
  ])
    assert.throws(() => validateMap({ ...map, objects }), Error)
  for (const spawn of [
    { x: 2, z: 1 },
    { x: 0, z: 3 },
    { x: 0, z: 4 },
    { x: 12, z: 1 },
    { x: -1, z: 0 },
    { x: 1, z: 0.5 },
    null,
  ])
    assert.throws(() => validateMap({ ...map, spawn, objects: [tree] }), Error)
})

test('the native camera preserves 44-pixel diamonds and picks only walkable tiles', () => {
  const map = field()
  map.terrain[3] = 'ggggwggggggg'
  map.objects = [{ kind: 'rock', x: 2, z: 5 }]
  const view = new Projection(map)
  assert.equal(view.hit(0, 0), null)
  for (const [width, height] of [
    [870, 614],
    [390, 844],
    [1440, 900],
  ]) {
    view.snapCamera()
    view.follow({ x: 5, z: 4 }, 0.1, width, height)
    if (width === 870) {
      const span = view.project(6, 0, 4).x - view.project(5, 0, 5).x
      assert.ok(Math.abs(span - 44) < 1e-5)
    }
    for (let z = -1; z <= map.terrain.length; z++) {
      for (let x = -1; x <= map.terrain[0].length; x++) {
        const point = view.project(x, 0, z)
        assert.deepEqual(view.hit(point.x, point.y), open(map, x, z) ? { tile: { x, z } } : null)
      }
    }
  }
})

test('large worlds keep the last row and column selectable at native scale', () => {
  const map = field(384, 384)
  map.spawn = { x: 383, z: 383 }
  map.objects = [{ kind: 'fir', x: 382, z: 383 }]
  const view = new Projection(validateMap(map))
  view.follow(map.spawn, 0.1, 870, 614)
  const hit = (x, z) => {
    const point = view.project(x, 0, z)
    return view.hit(point.x, point.y)
  }
  assert.deepEqual(hit(383, 383), { tile: map.spawn })
  assert.equal(hit(382, 383), null)
  assert.equal(hit(384, 383), null)
  assert.equal(hit(383, 384), null)
})

test('editor pans and player tracking translate scenery by whole render pixels at fixed zoom', () => {
  for (const [width, height, pixelsWide, pixelsHigh] of [
    [870, 614, 870, 614],
    [390, 844, 780, 1688],
    [1441, 853, 2251, 1332],
  ]) {
    const view = new Projection(field(41, 41), 'preview')
    const follow = (target) => view.follow(target, 1 / 60, width, height, pixelsWide, pixelsHigh)
    const start = { x: 18, z: 24 }
    const target = { x: 18.53, z: 23.71 }
    follow(start)
    view.zoomBy(1.37)
    view.snapCamera()
    follow(start)
    const wall = view.project(18.5, 1.3, 24.5)
    const sx = pixelsWide / width
    const sy = pixelsHigh / height
    for (let frame = 0; frame < 120; frame++) {
      follow(target)
      const point = view.project(18.5, 1.3, 24.5)
      for (const delta of [(point.x - wall.x) * sx, (point.y - wall.y) * sy]) {
        assert.ok(Math.abs(delta - Math.round(delta)) < 1e-6)
      }
    }
    const settled = view.project(target.x, 1, target.z)
    assert.ok(Math.abs(settled.x - width / 2) * sx <= 0.5)
    assert.ok(Math.abs(settled.y - height / 2) * sy <= 0.5)
    view.snapCamera()
    follow(start)
    assert.deepEqual(view.project(18.5, 1.3, 24.5), wall)
    const edge = view.project(18.4999, 0, 23.5001)
    assert.deepEqual(view.hit(edge.x, edge.y), { tile: start })
  }
})

test('editor zoom scales scenery around the center without changing the default ground span', () => {
  const view = new Projection(field(96, 96), 'preview')
  const target = { x: 72.5, z: 83.4 }
  const frame = () => view.follow(target, 1 / 60, 1441, 853, 2882, 1706)
  frame()
  const wall = () => view.project(71.25, 0.576, 84.5)
  const start = wall()
  const zoom = view.camera.zoom
  const groundSpan = view.defaultGroundDiagonal
  for (const factor of [0.63, 2.3, 1.32, 0.7]) {
    view.zoomBy(factor)
    for (let i = 0; i < 60; i++) {
      if (i === 59) view.snapCamera()
      frame()
      assert.equal(view.defaultGroundDiagonal, groundSpan)
      const center = view.project(target.x, 1, target.z)
      assert.ok(Math.abs(center.x - 720.5) < 1e-6 && Math.abs(center.y - 426.5) < 1e-6)
      const scale = view.camera.zoom / zoom
      for (const axis of ['x', 'y']) {
        const expected = center[axis] + (start[axis] - center[axis]) * scale
        assert.ok(Math.abs(wall()[axis] - expected) < 1e-6)
      }
    }
  }
})

function footprint(grid, x, z) {
  const shapes = new Shapes()
  const group = new Group()
  wall(shapes, grid, x, z)
  shapes.finish(group)
  const blocks = group.children.find((mesh) => mesh.primitive?.type === 'BoxGeometry')
  blocks.computeBoundingBox()
  const { min, max } = blocks.boundingBox
  for (const mesh of group.children) mesh.geometry.dispose()
  return [min.x, min.z, max.x, max.z].map((n) => Math.round(n * 1000) / 1000)
}

test('walls follow the outer paving edge past a garden and meet at the corners', () => {
  const map = field(8, 8)
  map.terrain = [
    'gggggggg',
    'gppppppd',
    'gpggpppg',
    'gpggpppg',
    'gpggpppg',
    'gpggpppg',
    'gppppppd',
    'gggggggg',
  ]
  for (let i = 1; i <= 6; i++) {
    map.objects.push({ x: i, z: 1, kind: 'wall' }, { x: i, z: 6, kind: 'wall' })
    if (i > 1 && i < 6) map.objects.push({ x: 1, z: i, kind: 'wall' })
  }
  const grid = wallLayout(map)
  for (let i = 2; i <= 6; i++) {
    assert.deepEqual(footprint(grid, i, 1), [i - 0.5, 0.5, i + 0.5, 1])
    assert.deepEqual(footprint(grid, i, 6), [i - 0.5, 6, i + 0.5, 6.5])
    if (i < 6) assert.deepEqual(footprint(grid, 1, i), [0.5, i - 0.5, 1, i + 0.5])
  }
  assert.deepEqual(footprint(grid, 1, 1), [0.5, 0.5, 1.5, 1.5])
  assert.deepEqual(footprint(grid, 1, 6), [0.5, 5.5, 1.5, 6.5])
})

test('east walls finish flush at both open ends while interior walls stay centered', () => {
  const map = field(8, 8)
  for (let z = 1; z <= 5; z++) {
    map.terrain[z] = 'gppppppp'
    map.objects.push({ x: 7, z, kind: 'wall' }, { x: 4, z, kind: 'wall' })
  }
  const grid = wallLayout(map)
  assert.deepEqual(footprint(grid, 7, 1), [7, 0.5, 7.5, 1.5])
  assert.deepEqual(footprint(grid, 7, 5), [7, 4.5, 7.5, 5.5])
  assert.deepEqual(footprint(grid, 4, 3), [3.75, 2.5, 4.25, 3.5])
})

test('empty and decorated fields build finite, nonempty geometry', () => {
  const grove = field()
  grove.terrain[1] = 'gdpswggggggg'
  grove.objects = ['tree', 'rock', 'wall', 'bush'].map((kind, x) => ({ kind, x, z: 3 }))
  for (const map of [field(8, 8), grove, field(41, 41)]) {
    let count = 0
    const scene = landscape(validateMap(map))
    scene.traverse((node) => {
      if (!node.isMesh) return
      count++
      assert.ok(node.geometry.attributes.position.array.every(Number.isFinite))
      if (node.instanceMatrix) assert.ok(node.instanceMatrix.array.every(Number.isFinite))
      if (node.isInstancedMesh) node.dispose()
      node.geometry.dispose()
      node.material.map?.dispose()
      node.material.dispose()
    })
    assert.ok(count > 0)
  }
})
