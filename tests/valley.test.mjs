import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Group } from 'three/webgpu'
import { access } from '../editor/access.ts'
import { heightAt } from '../web/elevation.ts'
import { bridges } from '../web/town/bridges.ts'
import { contains, doorway, footprint, hasFront, inBounds, inside, indoorStations, localTile, objectCells, spawnPositions, validateMap } from '../web/world.ts'

const map = validateMap(JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8')))
const width = map.terrain[0].length
const occupied = objectCells(map)
const buildings = map.objects.filter(o => hasFront(o.kind))
const neighbors = (x, z) => [[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]]
const distance = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))
const spans = bridges(new Group(), map)

function connected(start, allowed) {
  const reached = new Set([start])
  for (const key of reached) {
    for (const [x, z] of neighbors(key % width, Math.floor(key / width))) {
      const next = z * width + x
      if (inBounds(map, x, z) && allowed(next, map.terrain[z][x])) reached.add(next)
    }
  }
  return reached
}

test('the valley reserves mountain borders and a corner for the buried heads', () => {
  assert.deepEqual([width, map.terrain.length], [384, 384])
  for (const [z, row] of map.terrain.entries()) {
    const depth = z < 24 || z >= map.terrain.length - 24 ? width : 24
    assert.ok(row.startsWith('m'.repeat(depth)) && row.endsWith('m'.repeat(depth)), `Mountain border at row ${z}`)
  }
  const heads = map.objects.filter(o => o.kind === 'stonehead')
  assert.ok(heads.length >= 4)
  for (const head of heads) {
    assert.ok(head.x > width * .75 && head.z < map.terrain.length * .25)
    assert.ok(heads.some(other => other !== head && distance(head, other) <= 10))
  }
})

test('houses have space between walls, and the wells have three clear lanes on every side', () => {
  for (const [i, a] of buildings.entries()) {
    for (const b of buildings.slice(i + 1)) {
      const gap = distance(a, b) - (footprint(a.kind) + footprint(b.kind)) / 2
      assert.ok(gap >= 4, `${a.kind} and ${b.kind} near ${a.x}, ${a.z} have only ${gap} tiles between walls`)
    }
  }
  const wells = map.objects.filter(o => o.kind === 'well')
  assert.ok(wells.length)
  for (const well of wells) {
    for (let x = well.x - 4; x <= well.x + 4; x++) {
      for (let z = well.z - 4; z <= well.z + 4; z++) {
        if (distance(well, { x, z }) <= 1) continue
        assert.ok(!occupied.has(z * width + x) && !'wm'.includes(map.terrain[z][x]), `Blocked well lane at ${x}, ${z}`)
      }
    }
  }
})

test('a three-tile-wide route from spawn reaches every door, stall and well approach', () => {
  const { cells } = access(map, true)
  const start = map.spawn.z * width + map.spawn.x
  assert.equal(cells[start], 3)
  const wide = connected(start, key => cells[key] === 3)
  for (const building of buildings) {
    const { x, z } = localTile(building, 0, (footprint(building.kind) + 3) / 2)
    assert.ok(wide.has(z * width + x), `Narrow ${building.kind} approach at ${x}, ${z}`)
  }
})

test('three separate farms grow corn and wheat outside the town center', () => {
  const crops = map.objects.filter(o => o.kind === 'wheat' || o.kind === 'corn')
  const farms = map.objects.filter(o => o.kind === 'cabin' && distance(o, map.spawn) > 40)
    .filter(house => ['corn', 'wheat'].every(kind =>
      crops.filter(o => o.kind === kind && distance(o, house) <= 24).length >= 8))
  const separate = []
  for (const farm of farms) {
    if (separate.every(other => distance(farm, other) > 48)) separate.push(farm)
  }
  assert.ok(separate.length >= 3, 'Expected three distinct farmsteads')
})

test('the Great Hall overlooks the river and the hillside rises above the forge terrace', () => {
  const hall = map.objects.find(o => o.kind === 'greathall')
  const forge = map.objects.find(o => o.kind === 'forge')
  const ridge = { x: forge.x + 14, z: forge.z + 1 }
  const altitude = ({ x, z }) => heightAt(map, x, z)
  const hillside = heightAt(map, (forge.x + 5 + ridge.x) / 2, ridge.z)
  assert.ok(altitude(hall) > 0)
  assert.equal(altitude(forge), 2)
  assert.ok(altitude(forge) < hillside && hillside < altitude(ridge))
})

test('the mountain footpath stays open and connected without cutting diagonal corners', () => {
  const path = new Set()
  for (const [z, row] of map.terrain.entries()) {
    const nearby = map.terrain.slice(Math.max(0, z - 1), z + 2)
    for (let x = 0; x < width; x++) {
      if (row[x] === 'm') continue
      if (!nearby.some(line => line.slice(Math.max(0, x - 1), x + 2).includes('m'))) continue
      const key = z * width + x
      assert.ok(row[x] !== 'w' && !occupied.has(key), `Blocked mountain path at ${x}, ${z}`)
      path.add(key)
    }
  }
  assert.ok(path.size)
  const reached = connected(path.values().next().value, key => path.has(key))
  assert.equal(reached.size, path.size)
})

test('the shipped valley connects arrivals, entrances, villagers and both river crossings by land', () => {
  const reached = connected(map.spawn.z * width + map.spawn.x, (key, tile) => !'wm'.includes(tile) && !occupied.has(key))
  function check({ x, z }, name) {
    assert.ok(inBounds(map, x, z) && reached.has(z * width + x), `${name} unreachable at ${x}, ${z}`)
  }

  for (const [z, row] of map.terrain.entries()) {
    for (let x = 0; x < width; x++) {
      if ('wm'.includes(row[x]) || occupied.has(z * width + x)) continue
      check({ x, z }, 'Exterior tile')
    }
  }
  const area = map.arrival
  for (let z = area.z; z < area.z + area.h; z++)
    for (let x = area.x; x < area.x + area.w; x++) check({ x, z }, 'Arrival')
  for (const obj of buildings) {
    const front = doorway(obj)
    check(front, obj.kind)
    for (const villager of map.spawns.filter(s => s.kind === 'villager'))
      assert.ok(!contains(villager.range, front.x, front.z), `${villager.name} patrols the ${obj.kind} entrance`)
  }
  const positions = spawnPositions(map, occupied)
  let index = 0
  for (const spawn of map.spawns) {
    if (spawn.kind === 'villager') {
      const tile = positions[index]
      const room = occupied.get(tile.z * width + tile.x)
      if (room) {
        assert.ok(inside(room, tile))
        assert.ok(!indoorStations(room).some(s => s.x === tile.x && s.z === tile.z))
      }
      if (spawn.name === 'Inga the Tanner') assert.equal(room?.kind, 'tanyard')
      check(room ? doorway(room) : tile, spawn.name)
    }
    index += spawn.count
  }

  assert.ok([...spans].some(key => Math.floor(key / width) < map.spawn.z), 'Northern crossing')
  assert.ok([...spans].some(key => Math.floor(key / width) > map.spawn.z), 'Southern crossing')
  for (const key of spans) {
    const x = key % width
    const z = Math.floor(key / width)
    check({ x, z }, 'Bridge')
    assert.equal(heightAt(map, x, z), 0)
    for (const [u, v] of neighbors(x, z))
      if (map.terrain[v][u] === 'p') check({ x: u, z: v }, 'Bridge approach')
  }
})

test('roads reach every entrance and cross the river only at a bridge', () => {
  const start = map.spawn.z * width + map.spawn.x
  const road = (key, tile) => 'pd'.includes(tile) && !occupied.has(key)
  const roads = connected(start, road)
  const west = connected(start, (key, tile) => road(key, tile) && !spans.has(key))
  for (const key of spans) assert.ok(roads.has(key), 'Disconnected bridge')
  for (const building of buildings) {
    const { x, z } = doorway(building)
    assert.ok(roads.has(z * width + x), `No road to ${building.kind} at ${x}, ${z}`)
    if (building.kind === 'forge') assert.ok(!west.has(z * width + x), 'Road bypasses bridges')
  }
  for (const [z, row] of map.terrain.entries()) {
    for (let x = 0; x < width; x++) {
      if (!'pd'.includes(row[x]) || spans.has(z * width + x)) continue
      const prop = occupied.get(z * width + x)
      if (prop && prop.kind !== 'well')
        assert.ok(row[x] === 'd' && ['corn', 'wheat'].includes(prop.kind), `${prop.kind} on path at ${x}, ${z}`)
      const adjacent = neighbors(x, z)
      if (adjacent.some(([u, v]) => map.terrain[v][u] === 'w'))
        assert.ok(adjacent.some(([u, v]) => spans.has(v * width + u)), `Unbridged path at ${x}, ${z}`)
    }
  }
})
