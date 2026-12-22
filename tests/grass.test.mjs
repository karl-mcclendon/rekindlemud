import assert from 'node:assert/strict'
import test from 'node:test'
import { Group } from 'three/webgpu'
import { uniform } from 'three/tsl'
import { terrainSurface } from '../web/terrain.ts'
import { grass } from '../web/town/grass.ts'
import { grassWake, wakeSpan } from '../web/town/grass-wake.ts'
import { heightAt } from '../web/elevation.ts'
import { objectCells } from '../web/world.ts'

const center = { x: 50, z: 52 }

function sample({ field, origin }, x, z) {
  const { width, data } = field.image
  const i = Math.floor((x - origin.x) * width / wakeSpan)
  const j = Math.floor((z - origin.y) * width / wakeSpan)
  const k = (i + j * width) * 4
  return data.slice(k, k + 3)
}

test('wakes stay in world space during camera movement and recover after contact ends', () => {
  const wake = grassWake()
  wake.update(center, 0)
  assert.ok(wake.field.image.data.every(n => !n))
  wake.press(center, undefined, 1)
  wake.update(center, 1)
  const contact = sample(wake, 50, 52)[2]
  assert.ok(contact > 200)
  const version = wake.field.version
  wake.press(center, undefined, 2)
  wake.update(center, 2)
  assert.equal(wake.field.version, version)
  const next = { x: 56, z: 52 }
  wake.press(next, 'deer', 2.8)
  wake.update(next, 2.8)
  assert.ok(Math.abs(sample(wake, 50, 52)[2] - contact / 2) <= 1)
  assert.equal(sample(wake, 53, 52)[2], 0)
  assert.ok(sample(wake, 56, 52)[2] > 200)
  wake.update(next, 3.7)
  assert.equal(sample(wake, 50, 52)[2], 0)
  wake.update(next, 4.5)
  assert.ok(wake.field.image.data.every(n => !n))
})

test('everyone parts the grass outwards, with wider tracks for larger wildlife', () => {
  function area(kind) {
    const wake = grassWake()
    wake.press(center, kind, 0)
    wake.update(center, 0)
    const left = sample(wake, 49.7, 52)
    const right = sample(wake, 50.3, 52)
    assert.ok(left[0] < left[2] / 2 && right[0] > right[2] / 2)
    return wake.field.image.data.filter((n, i) => i % 4 === 2 && n).length
  }
  assert.equal(area(undefined), area('villager'))
  assert.ok(area('deer') > area('villager'))
  assert.ok(area('bear') > area('deer'))
})

test('overlapping contact keeps the stronger bend and camera jumps cannot repeat it', () => {
  const wake = grassWake()
  wake.press(center, 'bear', 10)
  wake.press({ x: 50.6, z: 52 }, 'villager', 10)
  wake.update(center, 10)
  assert.ok(sample(wake, 50, 52)[2] > 240)
  wake.update({ x: center.x + wakeSpan, z: center.z }, 10.1)
  assert.ok(wake.field.image.data.every(n => !n))
})

function planting(map) {
  const group = new Group()
  const { at } = terrainSurface(map.terrain)
  grass(group, map, at, uniform(0))
  const points = []
  for (const { geometry, frustumCulled, castShadow, receiveShadow } of group.children) {
    assert.ok(frustumCulled && receiveShadow && !castShadow)
    const roots = geometry.getAttribute('grassRoot')
    assert.equal(geometry.instanceCount, roots.count)
    for (let i = 0; i < roots.count; i++) {
      const x = roots.getX(i), z = roots.getZ(i)
      assert.ok(Math.abs(heightAt(map, x, z) - roots.getY(i) - .018) < .0001)
      assert.ok(['g', 'd', 's'].includes(at(x + .5, z + .5)))
      points.push([x, z, roots.getW(i)])
    }
  }
  return points
}

test('repeatable planting follows slopes, keeps banks tall and leaves paving and work areas clear', () => {
  const map = {
    terrain: Array(16).fill('wggggggggggggpdd'),
    heights: Array.from({ length: 17 }, (_, z) => Array(17).fill(z / 8)),
    objects: [{ x: 6, z: 6, kind: 'cabin' }, { x: 10, z: 12, kind: 'sawbench' }],
  }
  const points = planting(map)
  assert.deepEqual(planting(map), points)
  const occupied = objectCells(map)
  const banks = [], verges = []
  for (const [x, z, h] of points) {
    const u = Math.round(x), v = Math.round(z)
    assert.ok(!occupied.has(v * 16 + u))
    assert.ok(v !== 9 || Math.abs(u - 6) > 1)
    assert.ok(Math.abs(u - 10) + Math.abs(v - 12) > 1)
    if (u === 1) banks.push(h)
    if (u === 14) verges.push(h)
    assert.ok(u < 15)
  }
  assert.ok(banks.length && verges.length)
  assert.ok(Math.min(...banks) > Math.max(...verges))
})
