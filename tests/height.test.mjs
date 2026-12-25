import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Raycaster, Vector3 } from 'three/webgpu'
import { heightStroke, maxGrade } from '../editor/height.ts'
import { paint, resize } from '../editor/paint.ts'
import { cornerHeight, heightAt, heightConstraints, normalizeHeights } from '../web/elevation.ts'
import { landing } from '../web/stairs.ts'
import { woodcutting } from '../web/town/harvest.ts'
import { landscape } from '../web/town/land.ts'
import { groundLoot } from '../web/town/loot.ts'
import { Projection } from '../web/town/projection.ts'
import { resources } from '../web/town/resources.ts'
import { rooms } from '../web/town/rooms.ts'
import { sitePicker } from '../web/town/workshops.ts'
import { doorway, validateMap } from '../web/world.ts'

function field(width, depth, level) {
  const map = {
    version: 1, name: 'Hills', spawn: { x: 0, z: 0 },
    terrain: Array(depth).fill('g'.repeat(width)), objects: [],
  }
  if (level !== undefined) map.heights = Array.from({ length: depth + 1 }, () => Array(width + 1).fill(level))
  return map
}

test('flat maps need no grid and elevations require a complete grid of finite hundredths', () => {
  const map = field(13, 8)
  assert.equal(heightAt(validateMap(map), 2.2, 7), 0)
  const grid = field(13, 8, 0).heights
  for (const heights of [null, {}, grid.slice(1), [...grid.slice(1), null], [...grid.slice(1), grid[0].slice(1)]])
    assert.throws(() => validateMap({ ...map, heights }), /height/i)
  map.heights = grid
  for (const value of [null, '2', NaN, Infinity, -6.01, 12.01, .001]) {
    grid[8][13] = value
    assert.throws(() => validateMap(map), /height/i)
  }
  grid[8][13] = 0
  normalizeHeights(map)
  assert.ok(!Object.hasOwn(map, 'heights'))
})

test('resize preserves the shared perimeter, clips discarded corners and fills new ones at zero', () => {
  const map = field(13, 10, 0)
  map.heights[0][0] = -6
  map.heights[8][11] = .29
  map.heights[10][13] = 12
  validateMap(map)
  resize(map, 11, 8)
  assert.equal(cornerHeight(validateMap(map), 11, 8), .29)
  resize(map, 15, 12)
  validateMap(map)
  assert.equal(map.heights[0][0], -6)
  assert.equal(map.heights[8][11], .29)
  assert.equal(map.heights[10][13], 0)
})

test('a stroke covers skipped points, fades at its edges and applies only once per drag', () => {
  const map = field(16, 10)
  const start = { x: 3, z: 5 }, end = { x: 12, z: 5 }
  const brush = { tool: 'raise', size: 9 }
  const stroke = heightStroke(map, start, brush)
  const dab = stroke(start)
  assert.equal(dab.heights[5][3], .25)
  assert.ok(dab.heights[5][6] > 0 && dab.heights[5][6] < .25)
  assert.equal(dab.heights[5][8], 0)
  for (let x = start.x; x <= end.x; x++) stroke({ x, z: 5 })
  const sparse = heightStroke(map, start, brush)(end)
  assert.deepEqual(stroke(start).heights, sparse.heights)
  assert.equal(sparse.heights[5][8], .25)
  assert.equal(dab.heights[5][8], 0)
  assert.equal(map.heights, undefined)
})

test('strokes clamp both extremes, smooth from the original grid and include the last corner', () => {
  const map = field(13, 8, 0)
  map.heights[0][0] = 11.95
  map.heights[8][13] = -5.9
  map.heights[4][6] = .9
  const dab = (point, tool) => heightStroke(map, point, { tool, size: 1 })(point).heights
  assert.equal(dab({ x: 0, z: 0 }, 'raise')[0][0], 12)
  assert.equal(dab({ x: 13, z: 8 }, 'lower')[8][13], -6)
  const smooth = heightStroke(map, { x: 5, z: 4 }, { tool: 'smooth', size: 1 })
  assert.deepEqual(smooth({ x: 7, z: 4 }).heights[4].slice(5, 8), [.05, .5, .05])
  assert.equal(map.heights[4][6], .9)
})

test('the grade readout includes sharp peaks and only triangles incident to the corner', () => {
  const map = field(13, 8, 0)
  const point = { x: 6, z: 4 }
  const peak = heightStroke(map, point, { tool: 'raise', size: 1, step: 1 })(point)
  assert.equal(maxGrade({ ...map, heights: peak.heights }, point), Math.SQRT2)
  map.heights[3][5] = 4
  assert.equal(maxGrade(map, point), 0)
  map.heights[3][7] = 2
  assert.equal(maxGrade(map, point), 2)
  map.heights[8][13] = -1
  assert.equal(maxGrade(map, { x: 13, z: 8 }), Math.SQRT2)
})

test('moving a shape endpoint replaces the preview and preserves the original target', () => {
  const map = field(12, 9)
  const start = { x: 2, z: 2 }
  for (const shape of ['line', 'rect', 'ellipse']) {
    const stroke = heightStroke(map, start, { tool: 'level', size: 1, shape, target: -1.75 })
    stroke({ x: 11, z: 8 })
    const { heights } = stroke({ x: 6, z: 6 })
    assert.equal(heights[7][10], 0)
    assert.equal(heights[4][4], -1.75)
    assert.equal(heights[2][6], shape === 'rect' ? -1.75 : 0)
    assert.equal(heights[4][2], shape === 'line' ? 0 : -1.75)
  }
})

test('water and the full bridge deck stay at zero in either orientation, with editable approaches', () => {
  const river = 'gggwwwwggg'
  const bank = 'ggppppppgg'
  const rows = [river, river, bank, bank, bank, river, river, river]
  for (const vertical of [false, true]) {
    const map = field(vertical ? 8 : 10, vertical ? 10 : 8, 0)
    map.terrain = vertical ? [...river].map((_, x) => rows.map(row => row[x]).join('')) : rows
    const at = (x, z) => vertical ? { x: z, z: x } : { x, z }
    const p = at(5, 3)
    map.heights[p.z][p.x] = 1
    assert.throws(() => validateMap(map), /bridge/i)
    normalizeHeights(map)
    assert.equal(heightStroke(map, p, { tool: 'raise', size: 3 })(p).boundary.length, 0)
    for (const shape of ['brush', 'line', 'rect', 'ellipse']) {
      const stroke = heightStroke(map, at(1, 2), { tool: 'raise', shape, size: 3 })
      const { boundary } = stroke(at(9, 4))
      const banks = boundary.flatMap(([x0, z0, x1, z1]) => vertical ? [z0, z1] : [x0, x1])
      assert.deepEqual(new Set(banks), new Set([2.5, 7.5]))
    }
    map.heights = heightStroke(map, p, { tool: 'raise', size: 9 })(p).heights
    validateMap(map)
    const approach = at(2, 3)
    assert.ok(map.heights[approach.z][approach.x] > 0)
    for (let x = 3; x <= 7; x++) {
      for (let z = 0; z <= 8; z++) {
        const corner = at(x, z)
        assert.equal(map.heights[corner.z][corner.x], 0)
      }
    }
  }
})

test('a dry tile flanked by perpendicular banks keeps its far corner at water level', () => {
  for (const dx of [-1, 1]) {
    for (const dz of [-1, 1]) {
      const map = field(10, 9, 0)
      const far = { x: dx > 0 ? 4 : 5, z: dz > 0 ? 4 : 5 }
      assert.equal(paint(map, { x: 4 + dx, z: 4 }, 'w', 1), '')
      const raise = { tool: 'raise', size: 1 }
      map.heights = heightStroke(map, far, raise)(far).heights
      assert.equal(map.heights[far.z][far.x], .25)
      assert.equal(paint(map, { x: 4, z: 4 + dz }, 'w', 1), '')
      assert.equal(cornerHeight(validateMap(map), far.x, far.z), 0)
      assert.equal(heightStroke(map, far, raise)(far).heights, undefined)
    }
  }
})

test('extending a bank cannot silently reset a nearby elevated foundation', () => {
  const map = field(14, 12)
  const home = { x: 7, z: 7 }
  assert.equal(paint(map, home, 'cabin', 1), '')
  map.heights = heightStroke(map, home, { tool: 'level', size: 1, target: 2 })(home).heights
  assert.equal(paint(map, { x: 4, z: 3 }, 'w', 1), '')
  assert.ok(paint(map, { x: 3, z: 4 }, 'w', 1))
  assert.equal(map.terrain[4][3], 'g')
  assert.equal(heightAt(validateMap(map), 7, 7), 2)
})

test('an adjoining foundation inherits its neighbor’s elevation and rejects conflicting levels', () => {
  const map = field(24, 16)
  const cabin = { x: 5, z: 7 }
  assert.equal(paint(map, cabin, 'cabin', 1), '')
  map.heights = heightStroke(map, cabin, { tool: 'level', size: 1, target: 2 })(cabin).heights
  for (const [kind, x] of [['w', 13], ['cabin', 15]]) {
    const blocked = structuredClone(map)
    assert.equal(paint(blocked, { x, z: 7 }, kind, 1), '')
    const before = structuredClone(blocked)
    assert.ok(paint(blocked, { x: 10, z: 7 }, 'cabin', 1))
    assert.deepEqual(blocked, before)
  }
  assert.equal(paint(map, { x: 15, z: 7 }, 'greathall', 1), '')
  assert.equal(heightAt(validateMap(map), 15, 7), 2)
  assert.equal(heightAt(map, 5, 7), 2)
})

test('only direct leveling moves connected foundations and a shoreline locks the whole group', () => {
  const map = field(26, 13)
  const p = { x: 4, z: 5 }
  map.objects = [
    { ...p, kind: 'cabin', facing: 1 }, { x: 19, z: 5, kind: 'well' },
    { x: 12, z: 5, kind: 'hall', facing: 1 },
  ]
  const level = { tool: 'level', target: -2.25, size: 1 }
  map.heights = heightStroke(map, p, level)(p).heights
  validateMap(map)
  assert.equal(map.heights[5][8], -2.25)
  assert.equal(map.heights[7][21], -2.25)
  assert.equal(map.heights[8][21], 0)
  const edge = { x: 21, z: 7 }
  for (const tool of ['raise', 'lower', 'smooth'])
    assert.deepEqual(heightStroke(map, edge, { tool, size: 1 })(edge).heights, map.heights)
  const near = { x: 22, z: 7 }
  const graze = heightStroke(map, near, { ...level, size: 7, target: 4 })(near)
  assert.equal(graze.heights[7][21], -2.25)
  assert.ok(paint(map, { x: 21, z: 6 }, 'w', 1))
  assert.equal(map.terrain[6][21], 'g')
  map.terrain[6] = 'g'.repeat(21) + 'wgggg'
  normalizeHeights(map)
  assert.equal(cornerHeight(map, p.x, p.z), 0)
  assert.equal(heightStroke(map, p, level)(p).heights, undefined)
})

test('placing a building levels the threshold without wrapping an off-map door to another row', () => {
  const map = field(14, 10, 2)
  map.heights[5][9] = 3
  assert.equal(paint(map, { x: 11, z: 5 }, 'cabin', 1, { facing: 1 }), '')
  assert.equal(validateMap(map).heights[5][9], 2)
  assert.equal(heightConstraints(map).pads.size, 36)
  map.heights[5][9] = 3
  assert.throws(() => validateMap(map), /level/i)
})

test('the land mesh and sampled ground agree across both sides of the NE–SW diagonal', () => {
  const map = field(12, 8, 0)
  map.heights[2].splice(3, 2, -2, 4)
  map.heights[3].splice(3, 2, 2, 9)
  const scene = landscape(map)
  scene.updateMatrixWorld()
  const land = scene.children.find(mesh => mesh.material?.map)
  for (const [x, z, y] of [[2.5, 1.5, -2], [2.75, 1.75, .5], [3, 2, 3], [3.25, 2.25, 6], [3.5, 2.5, 9]]) {
    assert.equal(heightAt(map, x, z), y)
    const ray = new Raycaster(new Vector3(x, 20, z), new Vector3(0, -1, 0))
    assert.ok(Math.abs(ray.intersectObject(land)[0].point.y - y) < 1e-5)
  }
})

test('terrain cuts water out of both passes without changing the shared shadow alpha threshold', () => {
  const map = field(8, 8, 0)
  map.terrain[4] = 'wwwwwwww'
  const land = landscape(map).children.find(mesh => mesh.material?.map)
  assert.ok(land.castShadow)
  assert.equal(land.material.alphaTest, 0)
  assert.ok(land.material.alphaTestNode && land.material.castShadowNode)
})

test('cut paving follows both terrain triangles through a diagonal join', () => {
  const map = field(8, 8, 0)
  map.terrain = map.terrain.map((row, z) => row.slice(0, z) + 'p' + row.slice(z + 1))
  map.heights = map.heights.map((row, z) => row.map((_, x) => (x + z) % 2 * 2))
  const scene = landscape(map)
  scene.updateMatrixWorld()
  for (const [x, z] of [[1.2, .88], [1.12, .8], [1.65, 1.31], [1.71, 1.41]]) {
    const ray = new Raycaster(new Vector3(x, 20, z), new Vector3(0, -1, 0))
    const gap = ray.intersectObject(scene)[0].point.y - heightAt(map, x, z)
    assert.ok(gap > .01 && gap < .02)
  }
})

test('projected slopes pick the original tile up to either side of a seam at every zoom', () => {
  const map = field(17, 10, 0)
  map.heights = map.heights.map((row, z) => row.map((_, x) => (35 * x + 13 * z - 320) / 100))
  const view = new Projection(validateMap(map), 'preview')
  for (const scale of [1, .62, 3.8]) {
    view.zoomBy(scale)
    view.snapCamera()
    view.follow({ x: 8, z: 5 }, .1, 1024, 640)
    for (let x = 0; x < 17; x++) {
      for (let z = 0; z < 10; z++) {
        for (const d of [0, .49, -.49]) {
          const p = view.project(x + d, heightAt(map, x + d, z - d), z - d)
          const tile = view.hit(p.x, p.y)?.tile
          assert.ok(tile?.x === x && tile.z === z, JSON.stringify({ x, z, d, scale, tile }))
        }
      }
    }
  }
})

test('a nearer ridge intercepts clicks on hidden ground, axes, loot and graves', () => {
  const map = field(12, 10, 0)
  for (const row of map.heights.slice(5)) row.fill(4.24, 5)
  const hidden = { x: 3, z: 3 }
  map.axes = [hidden]
  const view = new Projection(map)
  view.follow({ x: 4, z: 4 }, .1, 1024, 640)
  const p = view.project(3, 0, 3)
  assert.deepEqual(view.hit(p.x, p.y), { tile: { x: 6, z: 6 } })
  const axe = view.project(3, .125, 3)
  assert.equal(woodcutting(map, view).axeAt(axe.x, axe.y), undefined)
  const loot = groundLoot(view)
  loot.sync([{ ...hidden, item: 'logs', count: 2 }], null)
  assert.equal(loot.lootAt(view.project(3, .2, 3)), undefined)
  loot.sync([], hidden)
  assert.equal(loot.lootAt(view.project(3, .56, 3)), undefined)
})

test('the tree trunk cannot be selected through a bank even when the canopy is visible', () => {
  const map = field(12, 12, 0)
  for (const row of map.heights.slice(4)) row.fill(2.83, 4)
  const tree = { kind: 'fir', x: 3, z: 3 }
  map.objects.push(tree)
  const view = new Projection(map)
  const wood = woodcutting(map, view)
  landscape(map, undefined, undefined, wood.registerPlant)
  view.follow({ x: 4, z: 4 }, .1, 1024, 640)
  const trunk = view.project(3, .65, 3)
  const top = view.project(3, 3.2, 3)
  assert.equal(wood.treeAt(trunk.x, trunk.y), undefined)
  assert.equal(wood.treeAt(top.x, top.y), tree)
})

test('the elevated Great Hall uses its foundation for roof, stair and floor picking', () => {
  const map = field(25, 25, 0)
  const hall = { kind: 'greathall', x: 12, z: 12 }
  map.objects.push(hall)
  map.heights = heightStroke(map, hall, { tool: 'level', size: 1, target: 4 })(hall).heights
  const town = rooms(map)
  town.add(hall)
  const view = new Projection(validateMap(map))
  view.follow(doorway(hall), .1, 1024, 640)
  const roof = view.project(12, 10.5, 12)
  assert.deepEqual(view.hit(roof.x, roof.y), { tile: doorway(hall), building: hall })
  for (const floor of [0, 1]) {
    const step = landing(hall, floor === 1)
    town.update(.1, step, floor)
    town.group.updateMatrixWorld()
    const y = 4.4 + 3.2 * floor
    assert.ok(Math.abs(town.height(13, 13, floor) - y) < 1e-6)
    const tile = view.project(13, y, 13)
    assert.deepEqual(view.hit(tile.x, tile.y, town.current), { tile: { x: 13, z: 13 } })
    const stairs = view.project(6, floor ? y : y + 1.2, 12)
    assert.deepEqual(view.hit(stairs.x, stairs.y, town.current), { tile: step, stairs: floor ? 'Downstairs' : 'Upstairs' })
  }
})

test('a click on a high mountain slope targets the exposed face toward the miner', () => {
  for (const y of [-6, 12]) {
    const map = field(16, 16, y)
    for (let z = 3; z <= 8; z++) map.terrain[z] = 'gggmmmmmmggggggg'
    const player = { x: 11, z: 11 }
    const view = new Projection(validateMap(map))
    const scene = landscape(map)
    view.follow(player, .1, 1024, 640)
    function pick(point) {
      return scene.mountainAt(view.groundAt(point.x, point.y), player)
    }
    assert.equal(pick(view.project(11, y, 11)), undefined)
    const slope = view.project(6, y + 3, 6)
    assert.deepEqual(pick(slope), { x: 8, z: 8 })
    map.objects.push({ kind: 'tree', x: 9, z: 8 }, { kind: 'rock', x: 8, z: 9 })
    assert.equal(landscape(map).mountainAt(view.groundAt(slope.x, slope.y), player), undefined)
  }
})

test('trees, axes, wheat and dropped packs remain selectable at both height limits', () => {
  for (const y of [-6, 12]) {
    const map = field(16, 16, y)
    const tree = { kind: 'fir', x: 4, z: 4 }, wheat = { kind: 'wheat', x: 11, z: 5 }
    map.objects.push(tree, wheat)
    map.axes = [{ x: 6, z: 8 }]
    const view = new Projection(validateMap(map))
    const wood = woodcutting(map, view)
    landscape(map, undefined, undefined, wood.registerPlant)
    view.follow({ x: 8, z: 8 }, .1, 1024, 640)
    for (const rise of [.6, 3.2]) {
      const hit = view.project(4, y + rise, 4)
      assert.equal(wood.treeAt(hit.x, hit.y), tree)
    }
    const axe = view.project(6, y + .125, 8)
    assert.equal(wood.axeAt(axe.x, axe.y), map.axes[0])
    assert.equal(sitePicker(map, view, () => false)(view.project(11, y + .6, 5)), wheat)
    const loot = groundLoot(view)
    const tile = { x: 8, z: 9 }
    loot.sync([{ ...tile, item: 'logs', count: 1 }], null)
    assert.deepEqual(loot.lootAt(view.project(8, y + .2, 9)), tile)
  }
})

test('harvesting on steep ground hides the wheat even on the downhill side', () => {
  const map = field(12, 12, 0)
  for (const row of map.heights) row.fill(6, 0, 6)
  const wheat = { kind: 'wheat', x: 5, z: 5 }
  map.objects.push(wheat)
  const gathering = resources(12)
  let crop
  landscape(map, undefined, undefined, undefined, undefined, (tile, section) => {
    crop = section
    gathering.register(tile, section)
  })
  const { surface, start, end } = crop
  const vertices = surface.geometry.attributes.position.array
  const original = vertices.slice(start, end)
  gathering.sync([wheat])
  for (let i = start; i < end; i += 3)
    assert.ok(vertices[i + 1] < heightAt(map, vertices[i], vertices[i + 2]))
  gathering.sync([])
  assert.deepEqual(vertices.slice(start, end), original)
})

test('staggered cobbles cross the seam between street sections once on a continuous grade', () => {
  const map = field(20, 8, 0)
  map.terrain.fill('p'.repeat(20))
  map.heights = map.heights.map((row, z) => row.map((_, x) => (12 * x + 7 * z) / 100))
  const scene = landscape(map)
  scene.updateMatrixWorld()
  for (const z of [3.67, 4, 4.33]) {
    const x = 15.5
    const y = heightAt(map, x, z)
    const ray = new Raycaster(new Vector3(x, y + 0.05, z), new Vector3(0, -1, 0), 0, 0.049)
    assert.equal(ray.intersectObject(scene).length, 1)
  }
})

test('cobbles follow both halves of sloped street tiles', () => {
  const map = field(8, 8, 0)
  map.terrain.fill('p'.repeat(8))
  map.heights = map.heights.map((row, z) => row.map((_, x) => (x + z) % 2 * 0.5))
  const scene = landscape(map)
  scene.updateMatrixWorld()
  for (const x of [3.69, 3.83, 4.17, 4.31]) {
    for (const z of [3.69, 3.83, 4.17, 4.31]) {
      const ray = new Raycaster(new Vector3(x, 20, z), new Vector3(0, -1, 0))
      const gap = ray.intersectObject(scene)[0].point.y - heightAt(map, x, z)
      assert.ok(gap > 0.01 && gap < 0.022, JSON.stringify({ x, z, gap }))
    }
  }
})

test('a low stone curb follows the street grade, turns the corner and leaves the road open', () => {
  const map = field(8, 8, 0)
  map.terrain.fill('dddddddd')
  map.terrain.fill('ddppppgg', 2, 6)
  map.heights = map.heights.map((row, z) => row.map((_, x) => (12 * x + 7 * z) / 100))
  const scene = landscape(map)
  scene.updateMatrixWorld()
  function rise(x, z) {
    const ray = new Raycaster(new Vector3(x, 20, z), new Vector3(0, -1, 0))
    return ray.intersectObject(scene)[0].point.y - heightAt(map, x, z)
  }
  for (const [x, z] of [[1.6, 3.17], [2.23, 1.6], [5.4, 3.17], [4.14, 5.4], [1.6, 1.6]]) {
    const h = rise(x, z)
    assert.ok(h > .065 && h < .12, JSON.stringify({ x, z, h }))
  }
  for (const [x, z] of [[2.4, 3.17], [3.58, 2.3], [1.27, 3.17]]) assert.ok(rise(x, z) < .04)
})
