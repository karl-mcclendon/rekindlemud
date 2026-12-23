import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Group } from 'three/webgpu'
import { underBridges } from '../web/bridges.ts'
import { bridges } from '../web/town/bridges.ts'
import { crossings } from '../web/town/crossings.ts'
import { riverField } from '../web/town/river-field.ts'
import { currents } from '../web/town/river-flow.ts'
import { terrainSurface } from '../web/terrain.ts'
import { basins, edges } from '../web/town/river-shore.ts'

test('banks close around intersecting diagonal cuts and editor overrides without crossing water', () => {
  const rows = ['ggggg', 'gwgwg', 'ggwgg', 'ggwgg', 'ggggg']
  for (const joins of [undefined, [{ x: 2, z: 2, mode: 'square' }], [{ x: 3, z: 2, mode: 'nw-se' }]]) {
    const ground = terrainSurface(rows, undefined, joins)
    const { wet } = basins(rows, ground)
    const ends = new Map()
    for (const [i, water] of wet.entries()) {
      if (!water) continue
      edges(ground, 5, i % 5, Math.floor(i / 5), (ax, az, bx, bz, nx, nz) => {
        for (const t of [0.05, 0.5, 0.95]) {
          const x = ax + (bx - ax) * t + 0.5, z = az + (bz - az) * t + 0.5
          assert.equal(ground.at(x + nx * 0.001, z + nz * 0.001), 'w')
          assert.notEqual(ground.at(x - nx * 0.001, z - nz * 0.001), 'w')
        }
        for (const [x, z] of [[ax, az], [bx, bz]]) {
          const key = x.toFixed(6) + ',' + z.toFixed(6)
          ends.set(key, (ends.get(key) ?? 0) + 1)
        }
      })
    }
    assert.ok(ends.size > 0)
    for (const count of ends.values()) assert.equal(count % 2, 0)
  }
})

test('water remains visible in still ponds and flows along narrow channels', () => {
  const rows = Array.from({ length: 12 }, (_, z) => z >= 3 && z <= 8 ? 'gwggwwwwwwgg' : 'gwgggggggggg')
  const rotated = [...rows[0]].map((_, x) => rows.map(row => row[x]).join(''))
  for (const grid of [rows, rotated]) {
    const ground = terrainSurface(grid)
    const { wet, level } = basins(grid, ground)
    const current = currents(grid, ground)
    assert.equal(wet[6 * 12 + 6], 1)
    assert.deepEqual(current(6, 6), [0, 0])
    if (grid === rows) assert.deepEqual(current(1, 3), [0, 1])
    else assert.deepEqual(current(3, 1), [1, 0])
    assert.ok(level(1, 1) > level(6, 6) && level(1, 1) < 0)
  }
})

test('the current follows both bends of a horseshoe and reverses its heading', () => {
  const rows = Array.from({ length: 14 }, (_, z) => z < 11 ? 'wwwggggggggggwww' : 'w'.repeat(16))
  const current = currents(rows, terrainSurface(rows))
  assert.ok(current(1, 5)[1] > 0.95)
  assert.ok(current(7.5, 12)[0] > 0.95)
  assert.ok(current(14, 5)[1] < -0.95)
  const [x, z] = current(1, 12)
  assert.ok(x > 0.4 && z > 0.4)
})

test('the current dies out as a river enters a lake from the east', () => {
  const rows = Array.from({ length: 11 }, (_, z) => 'w'.repeat(10) + (z >= 4 && z <= 6 ? 'w' : 'g').repeat(17))
  const current = currents(rows, terrainSurface(rows))
  assert.ok(current(19, 5)[0] < -0.95)
  for (let z = 0; z < rows.length; z++) {
    for (let x = 0; x < 10; x++) assert.deepEqual(current(x, z), [0, 0])
  }
})

test('Kestrel Vale flows under both bridges, turns southeast then east, and stops at the lake', () => {
  const map = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8'))
  const spans = bridges(new Group(), map)
  const rows = map.terrain.map((row, z) =>
    [...row].map((tile, x) => spans.has(z * row.length + x) ? 'w' : tile).join(''))
  const current = currents(rows, terrainSurface(rows, undefined, map.joins))
  for (const cell of spans) assert.ok(current(cell % rows[0].length, Math.floor(cell / rows[0].length))[1] > 0.8)
  const [x, z] = current(222, 251)
  assert.ok(x > 0.6 && z > 0.6)
  assert.ok(current(254, 267)[0] > 0.9)
  const speeds = Array.from({ length: 48 }, (_, i) => Math.hypot(...current(254 + i, 267)))
  assert.ok(speeds.some(v => v > 0.1 && v < 0.9))
  for (const [u, v] of [[302, 267], [111, 121]]) {
    assert.equal(rows[v][u], 'w')
    assert.deepEqual(current(u, v), [0, 0])
  }
})

test('the northern bridge splits the current upstream and the lost route breaks it downstream', () => {
  const map = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8'))
  const piers = []
  const spans = bridges(new Group(), map, piers)
  const terrain = underBridges(map.terrain, spans)
  const ground = terrainSurface(terrain, undefined, map.joins)
  const current = currents(terrain, ground)
  const { level } = basins(terrain, ground)
  const landing = map.objects.find(o => o.kind === 'oldcrossing')
  const north = Math.min(...piers.map(p => p.z))
  function wakes(objects) {
    const list = []
    const field = {
      silhouette(points) { assert.ok(points.flat().every(Number.isFinite)) },
      obstacle(x, z, r, flow) {
        assert.equal(map.terrain[Math.round(z)][Math.round(x)], 'w')
        assert.deepEqual(flow, current(x, z))
        assert.ok(r > 0 && flow[1] > .8)
        list.push({ x, z })
      },
    }
    const clear = crossings(new Group(), { ...map, terrain, objects }, spans, piers, field, current, level)
    for (const tile of clear) assert.ok(!spans.has(tile))
    return list
  }
  const all = wakes(map.objects)
  const upstream = all.filter(p => p.z < north)
  assert.deepEqual(upstream.map(p => p.x), piers.filter(p => p.z === north).map(p => p.x))
  const route = all.filter(p => p.z > north).sort((a, b) => a.x - b.x)
  assert.equal(route.length, 3)
  assert.ok(landing.x < route[0].x && route[0].z < route[1].z && route[1].z < route[2].z)
  assert.deepEqual(wakes([{ ...landing, facing: 3 }]), [])
  assert.deepEqual(wakes([]), [])
})

test('rock wakes point downstream on a diagonal and disappear in still water', () => {
  const field = riverField(-5, -5, 10, 10)
  field.obstacle(0, 0, 0.5, [-Math.SQRT1_2, Math.SQRT1_2])
  field.obstacle(2, 2, 0.5, [0, 0])
  const texture = field.bake()
  const { width, data } = texture.image
  const wake = (x, z) => data[4 * (Math.floor((z + 5) * width / 10) * width + Math.floor((x + 5) * width / 10)) + 3]
  assert.ok(wake(-1, 1) > 0)
  assert.equal(wake(1, -1), 0)
  assert.equal(wake(2, 2), 0)
  texture.dispose()
})
