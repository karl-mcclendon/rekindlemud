import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Group } from 'three/webgpu'
import { heightAt } from '../web/elevation.ts'
import { bridges } from '../web/town/bridges.ts'
import { doorway, hasDoor, inBounds, objectCells, spawnPositions, validateMap } from '../web/world.ts'

const map = validateMap(JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8')))
const width = map.terrain[0].length
const occupied = objectCells(map)
const neighbors = (x, z) => [[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]]

test('the Great Hall overlooks the river and the hillside rises above the forge terrace', () => {
  const hall = map.objects.find(o => o.kind === 'greathall')
  const forge = map.objects.find(o => o.kind === 'forge')
  const ridge = { x: 131, z: 80 }
  const altitude = ({ x, z }) => heightAt(map, x, z)
  const hillside = heightAt(map, (forge.x + 4 + ridge.x) / 2, ridge.z)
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
  const reached = new Set([path.values().next().value])
  for (const key of reached) {
    for (const [x, z] of neighbors(key % width, Math.floor(key / width))) {
      if (inBounds(map, x, z) && path.has(z * width + x)) reached.add(z * width + x)
    }
  }
  assert.equal(reached.size, path.size)
})

test('the shipped valley connects arrivals, entrances, villagers, axes and both river crossings by land', () => {
  const reached = new Set([map.spawn.z * width + map.spawn.x])
  for (const key of reached) {
    for (const [x, z] of neighbors(key % width, Math.floor(key / width))) {
      if (!inBounds(map, x, z) || 'wm'.includes(map.terrain[z][x])) continue
      if (!occupied.has(z * width + x)) reached.add(z * width + x)
    }
  }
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
  for (const obj of map.objects)
    if (hasDoor(obj.kind) || obj.kind === 'stall') check(doorway(obj), obj.kind)
  assert.ok(map.axes.length >= 2)
  for (const axe of map.axes) check(axe, 'Axe')
  const positions = spawnPositions(map, occupied)
  let index = 0
  for (const spawn of map.spawns) {
    if (spawn.kind === 'villager') check(positions[index], spawn.name)
    index += spawn.count
  }

  const spans = [...bridges(new Group(), map)]
  assert.ok(spans.some(key => Math.floor(key / width) < map.spawn.z), 'Northern crossing')
  assert.ok(spans.some(key => Math.floor(key / width) > map.spawn.z), 'Southern crossing')
  for (const key of spans) {
    const x = key % width
    const z = Math.floor(key / width)
    check({ x, z }, 'Bridge')
    assert.equal(heightAt(map, x, z), 0)
    for (const [u, v] of neighbors(x, z))
      if (map.terrain[v][u] === 'p') check({ x: u, z: v }, 'Bridge approach')
  }
})
