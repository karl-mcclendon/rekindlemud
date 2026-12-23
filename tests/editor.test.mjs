import assert from 'node:assert/strict'
import { test } from 'node:test'
import { access, thin } from '../editor/access.ts'
import { arrival, blank, cornerMode, paint, resize, setJoin, stroke } from '../editor/paint.ts'
import { footprint, kinds, terrainColors, validateMap } from '../web/world.ts'

function field() {
  return {
    version: 1,
    name: 'Test',
    terrain: Array(8).fill('g'.repeat(10)),
    spawn: { x: 1, z: 1 },
    objects: [],
  }
}

test('long strokes cover every crossed column and clip to the map', () => {
  const map = field()
  stroke(map, { x: 0, z: 0 }, { x: 14, z: 0 }, 's', 3)
  assert.deepEqual(map.terrain.slice(0, 3), ['s'.repeat(10), 's'.repeat(10), 'g'.repeat(10)])
  validateMap(map)
})

for (const tool of [...Object.keys(terrainColors), ...kinds.filter(k => footprint(k) === 1), 'erase', 'spawn']) {
  test(`a diagonal ${tool} stroke saves only the selected tiles`, () => {
    const path = [{ x: 3, z: 1 }, { x: 4, z: 2 }, { x: 5, z: 3 }, { x: 6, z: 4 }]
    const flank = { x: 4, z: 1, kind: 'wall' }
    const map = field()
    if (tool === 'g') map.terrain.fill('dddddddddd')
    if (tool === 'erase') map.objects = [flank, ...path.map((tile) => ({ ...tile, kind: 'wall' }))]
    const expected = structuredClone(map)
    if (tool === 'spawn') expected.spawn = path.at(-1)
    else if (tool === 'erase') expected.objects = [flank]
    else if (kinds.includes(tool)) expected.objects = path.map((tile) => ({ ...tile, kind: tool }))
    else {
      for (const { x, z } of path) {
        const row = expected.terrain[z]
        expected.terrain[z] = row.slice(0, x) + tool + row.slice(x + 1)
      }
    }
    paint(map, path[0], tool, 1)
    stroke(map, path[0], path.at(-1), tool, 1)
    assert.deepEqual(validateMap(JSON.parse(JSON.stringify(map))), expected)
  })
}

test('ground, objects and spawn stay consistent across brush changes', () => {
  const map = field()
  const tile = { x: 4, z: 2 }
  paint(map, tile, 'd', 1)
  paint(map, tile, 'tree', 1)
  paint(map, tile, 'rock', 1)
  assert.deepEqual(map.objects, [{ ...tile, kind: 'rock' }])
  assert.ok(paint(map, tile, 'spawn', 1))
  paint(map, tile, 'erase', 1)
  assert.equal(map.terrain[2][4], 'd')
  paint(map, tile, 'wall', 1)
  paint(map, tile, 'w', 1)
  assert.deepEqual(map.objects, [])
  assert.ok(paint(map, tile, 'bush', 1))
  assert.ok(paint(map, tile, 'spawn', 1))
  paint(map, tile, 'g', 1)
  paint(map, tile, 'spawn', 1)
  assert.ok(paint(map, tile, 'w', 3))
  assert.equal(map.terrain[2].slice(3, 6), 'wgw')
  validateMap(map)
})

test('resizing keeps the origin, clips scenery and protects the spawn', () => {
  const map = field()
  paint(map, { x: 9, z: 3 }, 'tree', 1)
  paint(map, { x: 8, z: 7 }, 'spawn', 1)
  assert.throws(() => resize(map, 8, 8))
  resize(map, 9, 12)
  assert.deepEqual(map.objects, [])
  assert.deepEqual(map.terrain, Array(12).fill('g'.repeat(9)))
  validateMap(map)
})

test('axes stay on distinct walkable tiles through editing and cropping', () => {
  const map = field()
  const left = { x: 3, z: 3 }
  const right = { x: 9, z: 7 }
  for (const tile of [left, left, right]) paint(map, tile, 'axe', 1)
  assert.deepEqual(validateMap(map).axes, [left, right])
  assert.throws(() => validateMap({ ...map, axes: [left, left] }))
  assert.throws(() => validateMap({ ...map, axes: [{ ...right, floor: 1 }] }))
  assert.ok(paint(map, { x: 5, z: 3 }, 'cabin', 1))
  paint(map, left, 'd', 1)
  resize(map, 8, 8)
  assert.deepEqual(map.axes, [left])
  for (const tool of ['tree', 'w', 'erase']) {
    paint(map, left, 'axe', 1)
    paint(map, left, tool, 1)
    assert.equal(validateMap(map).axes, undefined)
    if (tool !== 'erase') assert.ok(paint(map, left, 'axe', 1))
    paint(map, left, 'erase', 1)
    paint(map, left, 'g', 1)
  }
})

test('path joins follow fast and reversed strokes, leaving incidental diagonal contacts square', () => {
  const map = field()
  paint(map, { x: 4, z: 2 }, 'd', 1)
  const start = { x: 3, z: 3 }
  const end = { x: 6, z: 6 }
  stroke(map, start, start, 'd', 1, true)
  stroke(map, start, end, 'd', 1, true)
  assert.deepEqual(map.joins, [
    { x: 4, z: 3, mode: 'square' },
    { x: 4, z: 4, mode: 'nw-se' },
    { x: 5, z: 5, mode: 'nw-se' },
    { x: 6, z: 6, mode: 'nw-se' },
  ])
  const saved = structuredClone(map)
  stroke(map, end, start, 'd', 1, true)
  assert.deepEqual(validateMap(map), saved)
  stroke(map, { x: 4, z: 2 }, start, 'd', 1, true)
  assert.deepEqual(map.joins[0], { x: 4, z: 3, mode: 'ne-sw' })
  assert.deepEqual(map.terrain, saved.terrain)
})

test('manual joins select the matching terrain without changing painted cells or a preview source', () => {
  const map = field()
  map.terrain[2] = 'gdddgggggg'
  map.terrain[3] = 'gsssdggggg'
  const tile = { x: 4, z: 3 }
  const choose = ground => cornerMode(map.terrain, tile, { action: 'join', ground })
  assert.equal(choose('g'), undefined)
  assert.equal(choose('s'), undefined)
  assert.equal(choose('d'), 'nw-se')
  setJoin(map, tile, choose('d'))
  const preview = { ...map }
  setJoin(preview, tile, 'square')
  assert.equal(map.joins[0].mode, 'nw-se')
  assert.equal(preview.joins[0].mode, 'square')
  assert.deepEqual(validateMap(JSON.parse(JSON.stringify(map))), map)
  setJoin(preview, tile, 'reset')
  assert.equal('joins' in preview, false)
  assert.deepEqual(map.terrain, preview.terrain)
})

test('repainting and cropping remove only invalid joins', () => {
  const map = field()
  const start = { x: 6, z: 2 }
  paint(map, start, 'p', 1)
  stroke(map, start, { x: 9, z: 5 }, 'p', 1, true)
  resize(map, 9, 8)
  assert.equal(map.joins.length, 2)
  paint(map, start, 'p', 1)
  assert.equal(map.joins.length, 2)
  paint(map, start, 's', 1)
  assert.deepEqual(map.joins, [{ x: 8, z: 4, mode: 'nw-se' }])
  paint(map, { x: 8, z: 3 }, 'p', 1)
  assert.deepEqual(map.joins, [{ x: 8, z: 4, mode: 'nw-se' }])
  paint(map, { x: 7, z: 4 }, 'p', 1)
  assert.equal('joins' in validateMap(map), false)
})

test('water and dry terrain can shape opposite sides of a bank without repainting cells', () => {
  const map = field()
  map.terrain[2] = 'ggggwggggg'
  map.terrain[3] = 'gggwwwgggg'
  const saved = structuredClone(map)
  const inner = { x: 4, z: 3 }
  const outer = { x: 4, z: 2 }
  for (const [tile, ground] of [[inner, 'w'], [outer, 'g']]) {
    const mode = cornerMode(map.terrain, tile, { action: 'join', ground })
    assert.equal(mode, 'ne-sw')
    setJoin(map, tile, mode)
    assert.throws(() => validateMap({ ...map, joins: [{ ...tile, mode: 'nw-se' }] }))
  }
  assert.equal(validateMap(map).joins.length, 2)
  setJoin(map, inner, 'reset')
  setJoin(map, outer, 'reset')
  assert.deepEqual(map, saved)
  stroke(map, { x: 4, z: 3 }, { x: 5, z: 3 }, 'w', 1, true)
  assert.deepEqual(map, saved)
})

test('world validation rejects invalid, stale and duplicate overrides', () => {
  const map = field()
  map.terrain[2] = 'gggdgggggg'
  map.terrain[3] = 'gggsdggggg'
  const j = { x: 4, z: 3, mode: 'nw-se' }
  validateMap({ ...map, joins: [j] })
  for (const joins of [
    null, {}, [null], [j, j], [{ ...j, extra: 1 }], [{ ...j, mode: 'ne-sw' }], [{ ...j, mode: 'auto' }],
    [{ ...j, x: 0 }], [{ ...j, z: 8 }], [{ ...j, x: 3.5 }], [{ ...j, x: 1, mode: 'square' }],
  ]) assert.throws(() => validateMap({ ...map, joins }))
})

test('blank reset creates a centered grass world and drops every authored layer', () => {
  const map = field()
  paint(map, { x: 3, z: 2 }, 'spruce', 1)
  arrival(map, { x: 2, z: 2, w: 4, h: 4 })
  map.spawns = [{ kind: 'bear', name: 'Bear', count: 1, area: { x: 6, z: 3, w: 1, h: 1 }, range: { x: 5, z: 2, w: 2, h: 2 } }]
  for (const size of [128, 192, 256, 384]) {
    const next = blank(validateMap(map), size, size)
    const center = size / 2
    assert.deepEqual(validateMap(next), {
      ...field(), terrain: Array(size).fill('g'.repeat(size)), spawn: { x: center, z: center },
    })
  }
})

test('expansion preserves the northwest origin and supports painting and access through tile 383,383', () => {
  const map = blank(field(), 192, 192)
  paint(map, { x: 0, z: 0 }, 'm', 1)
  paint(map, { x: 191, z: 191 }, 'tree', 1)
  resize(map, 384, 384)
  const far = { x: 383, z: 383 }
  stroke(map, { x: 382, z: 382 }, far, 'd', 1, true, { shape: 'line' })
  assert.deepEqual(map.joins, [{ ...far, mode: 'nw-se' }])
  assert.equal(map.terrain[0][0], 'm')
  assert.deepEqual(map.objects, [{ x: 191, z: 191, kind: 'tree' }])
  const area = { ...far, w: 1, h: 1 }
  map.spawns = [{ kind: 'deer', name: 'East', count: 1, area, range: { x: 0, z: 0, w: 384, h: 384 } }]
  const survey = access(validateMap(JSON.parse(JSON.stringify(map))))
  assert.equal(survey.cells.length, 384 * 384)
  assert.deepEqual(survey.residents, [far])
  assert.ok(survey.reachable(far))
  assert.equal(survey.isolated, 0)
  assert.throws(() => validateMap(blank(map, 385, 384)))
  assert.throws(() => validateMap(blank(map, 384, 385)))
})

test('filled shapes use inclusive bounds and deterministic scatter only adds objects on empty grass', () => {
  const map = field()
  const from = { x: 0, z: 0 }
  const to = { x: 9, z: 7 }
  stroke(map, { x: 6, z: 5 }, { x: 2, z: 3 }, 'w', 3, false, { shape: 'ellipse' })
  assert.deepEqual(map.terrain.slice(3, 6), ['gggwwwgggg', 'ggwwwwwggg', 'gggwwwgggg'])
  stroke(map, from, { x: 9, z: 0 }, 'd', 1, false, { shape: 'line' })
  assert.equal(map.terrain[0], 'd'.repeat(10))
  paint(map, { x: 9, z: 7 }, 'rock', 1)
  const options = { shape: 'rect', density: 55, seed: 12 }
  const copy = structuredClone(map)
  stroke(map, from, to, 'fir', 1, false, options)
  stroke(copy, to, from, 'fir', 1, false, options)
  assert.deepEqual(map, copy)
  assert.equal(map.objects[0].kind, 'rock')
  assert.ok(map.objects.length > 15 && map.objects.length < 55)
  assert.ok(map.objects.every(({ x, z }) => map.terrain[z][x] === 'g'))
  stroke(map, from, to, 'fir', 1, false, options)
  assert.deepEqual(validateMap(map), copy)
  stroke(map, to, from, 'erase', 1, false, { shape: 'rect' })
  assert.deepEqual(map.objects, [])
})

for (const kind of kinds.filter(k => footprint(k) > 1)) {
  test(kind + ' needs its entire footprint and erases from any occupied tile', () => {
    const map = field()
    const r = (footprint(kind) - 1) / 2
    const center = { x: r + 2, z: r + 2 }
    const corner = { x: center.x + r, z: center.z + r }
    resize(map, Math.max(8, corner.x + 1), Math.max(8, corner.z + 1))
    assert.ok(paint(map, { x: 0, z: 2 }, kind, 1))
    paint(map, corner, 'rock', 1)
    assert.ok(paint(map, center, kind, 1))
    paint(map, corner, 'erase', 1)
    assert.equal(paint(map, center, kind, 1, { facing: 2 }), '')
    assert.ok(paint(map, corner, 'w', 1))
    assert.deepEqual(validateMap(map).objects, [{ ...center, kind, facing: 2 }])
    paint(map, corner, 'erase', 1)
    assert.deepEqual(map.objects, [])
  })
}

test('rotating a great hall updates its exterior approach and retains the same footprint', () => {
  const map = field()
  resize(map, 19, 19)
  const center = { x: 9, z: 9 }
  const approaches = [{ x: 9, z: 17 }, { x: 17, z: 9 }, { x: 9, z: 1 }, { x: 1, z: 9 }]
  for (const [facing, approach] of approaches.entries()) {
    assert.equal(paint(map, center, 'greathall', 1, { facing }), '')
    const survey = access(validateMap(map))
    assert.deepEqual(survey.doors, [approach])
    assert.ok(survey.reachable(approach))
    assert.equal(survey.cells.filter(c => c === 0).length, 225)
  }
  resize(map, 11, 15)
  assert.deepEqual(map.objects, [])
})

test('arrival chooses the nearest open tile and the access layer detects isolated doors and actors', () => {
  const map = field()
  paint(map, { x: 2, z: 2 }, 'tree', 1)
  const rect = { x: 1, z: 1, w: 3, h: 3 }
  assert.equal(arrival(map, rect), '')
  assert.deepEqual(map.spawn, { x: 2, z: 1 })
  assert.deepEqual(map.arrival, rect)
  resize(map, 17, 12)
  stroke(map, { x: 4, z: 0 }, { x: 4, z: 11 }, 'm', 1, false, { shape: 'line' })
  paint(map, { x: 10, z: 5 }, 'lodge', 1)
  const area = { x: 10, z: 11, w: 1, h: 1 }
  map.spawns = [{ kind: 'villager', name: 'Innkeeper', count: 1, area, range: area }]
  const before = access(validateMap(map))
  assert.equal(before.doors.length, 1)
  assert.equal(before.reachable(before.doors[0]), false)
  assert.equal(before.reachable(before.residents[0]), false)
  paint(map, { x: 4, z: 11 }, 'g', 1)
  assert.equal(access(map).reachable(area), true)
})

test('mountains and wilderness leave one walkable tile in either painting order', () => {
  const map = field()
  const peak = { x: 5, z: 3 }
  paint(map, peak, 'fir', 5)
  paint(map, peak, 'm', 1)
  assert.equal(map.objects.length, 16)
  paint(map, peak, 'spruce', 5)
  assert.equal(map.objects.length, 16)
  assert.ok(map.objects.every(o => Math.max(Math.abs(o.x - peak.x), Math.abs(o.z - peak.z)) === 2))
  assert.match(paint(map, { x: 4, z: 4 }, 'tree', 1), /one tile/)
  assert.equal(paint(map, { x: 4, z: 4 }, 'axe', 1), '')
  assert.match(paint(map, { x: 4, z: 4 }, 'boulder', 1), /one tile/)
  assert.deepEqual(map.axes, [{ x: 4, z: 4 }])
  validateMap(map)
})

test('mountain strokes at the map edge preserve nearby structures and never wrap rows', () => {
  const map = field()
  paint(map, { x: 1, z: 3 }, 'fence', 1)
  paint(map, { x: 9, z: 3 }, 'fir', 1)
  paint(map, { x: 1, z: 4 }, 'stump', 1)
  paint(map, { x: 0, z: 3 }, 'm', 1)
  assert.deepEqual(map.objects.map(o => o.kind), ['fence', 'fir'])
  validateMap(map)
})

test('clearance highlights open 3×3 centers without changing reachability', () => {
  const map = field()
  stroke(map, { x: 5, z: 0 }, { x: 5, z: 7 }, 'm', 1, false, { shape: 'line' })
  paint(map, { x: 3, z: 3 }, 'fir', 1)
  const basic = access(map)
  const wide = access(map, true)
  assert.equal(wide.report, basic.report)
  assert.equal(wide.reachable(map.spawn), true)
  assert.equal(basic.cells[11], 2)
  assert.equal(wide.cells[11], 3)
  assert.equal(wide.cells[10], 2)
  assert.equal(wide.cells[22], 2)
  assert.equal(wide.cells[33], 0)
  assert.equal(wide.cells[37], 1)
})

test('thinning links pockets with the shortest clearings and never changes terrain or town props', () => {
  const map = field()
  const top = x => ({ x, z: 0 })
  const bottom = x => ({ x, z: 7 })
  stroke(map, top(2), bottom(3), 'fir', 1, false, { shape: 'rect' })
  stroke(map, top(6), bottom(6), 'rock', 1, false, { shape: 'rect' })
  stroke(map, top(8), bottom(8), 'fence', 1, false, { shape: 'rect' })
  paint(map, top(5), 'w', 1)
  const rows = [...map.terrain]
  const fence = map.objects.filter(o => o.kind === 'fence')
  assert.ok(access(map).isolated > 8)
  assert.equal(thin(map), 3)
  assert.deepEqual(map.terrain, rows)
  assert.deepEqual(map.objects.filter(o => o.kind === 'fence'), fence)
  assert.equal(access(validateMap(map)).isolated, 8)
  assert.equal(thin(map), 0)
})

test('thinning leaves buildings, fences, land behind water and mountains intact', () => {
  const map = field()
  paint(map, { x: 4, z: 3 }, 'cabin', 1)
  for (const z of [0, 6, 7]) paint(map, { x: 4, z }, 'wall', 1)
  for (const z of [0, 1, 2, 3, 4, 5, 6, 7]) paint(map, { x: 8, z }, z % 2 ? 'm' : 'w', 1)
  assert.equal(paint(map, { x: 6, z: 0 }, 'spruce', 1), '')
  const before = structuredClone(validateMap(map))
  assert.ok(access(map).isolated)
  assert.equal(thin(map), 0)
  assert.deepEqual(map, before)
})
