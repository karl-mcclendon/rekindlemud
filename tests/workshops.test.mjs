import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Box3, Group } from 'three/webgpu'
import { heightAt } from '../web/elevation.ts'
import { ground } from '../web/stairs.ts'
import { fireplaces, indoorStations } from '../web/stations.ts'
import { campfires } from '../web/town/campfires.ts'
import { corn, wheat } from '../web/town/fields.ts'
import { resetSeed, Shapes } from '../web/town/geometry.ts'
import { groundLoot } from '../web/town/loot.ts'
import { Projection } from '../web/town/projection.ts'
import { resources } from '../web/town/resources.ts'
import { stoneHead } from '../web/town/stonehead.ts'
import { sitePicker, workshop } from '../web/town/workshops.ts'
import { inside, isSite, open, validateMap } from '../web/world.ts'

const world = validateMap(JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8')))
const resourcesOutside = world.objects.filter(o => isSite(o.kind))
const sites = [...resourcesOutside, ...world.objects.flatMap(indoorStations)]

test('summer crops stay waist-high and the ruined heads vary in burial depth', () => {
  const heads = []
  for (const { kind, x, z } of world.objects) {
    if (kind !== 'corn' && kind !== 'wheat' && kind !== 'stonehead') continue
    const shapes = new Shapes()
    resetSeed(x, z, 713)
    if (kind === 'stonehead') stoneHead(shapes)
    else if (kind === 'corn') corn(shapes)
    else wheat(shapes)
    const group = new Group()
    shapes.finish(group)
    const box = new Box3().setFromObject(group)
    assert.ok(box.min.y < .05)
    if (kind === 'stonehead') {
      assert.ok(box.max.y > 1.75 && box.min.y < 0)
      heads.push(box.max.y)
    } else assert.ok(box.max.y >= .9 && box.max.y <= 1.15, kind)
    for (const mesh of group.children) mesh.geometry.dispose()
  }
  assert.ok(Math.max(...heads) - Math.min(...heads) > .5)
})

test('the valley has an accessible workshop for every station recipe and space to harvest each resource', () => {
  const { recipes } = JSON.parse(readFileSync(new URL('../data/crafting.json', import.meta.url), 'utf8'))
  const placed = new Set(sites.map(site => site.kind))
  for (const { station, sources = [station] } of recipes) {
    if (station !== 'field') assert.ok(sources.some(kind => placed.has(kind)), station)
  }
  for (const kind of ['wheat', 'hearth']) assert.ok(placed.has(kind), kind)
  for (const { x, z, kind } of resourcesOutside) {
    assert.equal(kind, 'wheat', `Outdoor ${kind} at ${x}, ${z}`)
    const accessible = [-1, 1].some(d => open(world, x + d, z) || open(world, x, z + d))
    assert.ok(accessible, kind + ' at ' + x + ', ' + z)
  }
  for (const { room, x, z } of sites) {
    if (room) assert.ok(inside(room, { x, z }))
  }
})

test('workshops and resource patches have selectable centers at different camera scales', () => {
  const view = new Projection(world, 'preview')
  const pick = sitePicker(world, view, () => false)
  for (const site of sites) {
    const { x, z, kind, facing, room } = site
    const y = heightAt(world, x, z) + (room ? ground : 0)
    const shapes = new Shapes()
    resetSeed(x, z, 713)
    workshop(shapes, kind, x, z, facing)
    const group = new Group()
    shapes.finish(group)
    const bounds = new Box3()
    for (const mesh of group.children) {
      if (mesh.castShadow) bounds.expandByObject(mesh)
      if (mesh.isInstancedMesh) mesh.dispose()
      else mesh.geometry.dispose()
    }
    assert.ok(bounds.min.y < .05 && bounds.max.y > .75, kind)
    for (const scale of [1, .62, 3.8]) {
      view.zoomBy(scale)
      view.snapCamera()
      view.follow({ x: x + 2, z: z - 1 }, 1 / 60, 1440, 900)
      const point = view.project(x, y + .75, z)
      assert.deepEqual(pick(point, room), site, kind)
      assert.deepEqual(pick(view.project(x, y + bounds.max.y * .5, z), room), site, kind)
      if (room) assert.equal(pick(point), undefined)
    }
  }
})

test('campfires can be picked at the stones and flame until extinguished', () => {
  const view = new Projection(world)
  const placed = campfires(view)
  const [pit, flames, preview] = placed.group.children
  const { x, z } = world.spawn
  const fire = { x: x + 1, z: z + 1 }
  const y = heightAt(world, fire.x, fire.z)
  view.follow({ x, z }, 1 / 60, 1440, 900)
  const aim = h => view.project(fire.x, y + h, fire.z)
  placed.show(fire)
  assert.equal(preview.visible, true)
  assert.equal(placed.pick(aim(.2)), undefined)
  placed.show()
  placed.sync([fire, { x, z: z + 1 }])
  assert.equal(preview.visible, false)
  assert.equal(pit.count, 2)
  const stone = pit.instanceMatrix.array.slice(0, 16)
  const lit = flames.instanceMatrix.array.slice(0, 16)
  placed.animate(.25)
  assert.deepEqual(pit.instanceMatrix.array.slice(0, 16), stone)
  assert.notDeepEqual(flames.instanceMatrix.array.slice(0, 16), lit)
  placed.animate(0)
  assert.deepEqual(flames.instanceMatrix.array.slice(0, 16), lit)
  for (const [width, height] of [[1440, 900], [1024, 640]]) {
    view.snapCamera()
    view.follow({ x, z }, 1 / 60, width, height)
    for (const h of [0, .3, .67]) assert.deepEqual(placed.pick(aim(h)), { ...fire, kind: 'campfire' })
  }
  placed.sync([])
  assert.equal(placed.pick(aim(.2)), undefined)
  assert.equal(pit.count + flames.count, 0)
})

test('fireplaces are selectable on the correct side of the building', () => {
  const view = new Projection(world)
  const pick = sitePicker(world, view, () => false)
  const fires = fireplaces(world)
  assert.ok(fires.some(f => !f.room) && fires.some(f => f.room))
  for (const { x, z, room } of fires) {
    view.snapCamera()
    view.follow(room ?? { x, z: z + 1 }, 1 / 60, 1440, 900)
    const y = heightAt(world, x, z)
    const point = room ? view.project(x + Math.sign(x - room.x) * .57, y + .8, z + Math.sign(z - room.z) * .57)
      : view.project(x + .33, y + 1.15, z - .15)
    assert.deepEqual(pick(point, room), fires.find(f => f.x === x && f.z === z))
    if (room) assert.equal(pick(point)?.kind, undefined)
  }
})

test('a grave and a dropped pack can be selected until removed, even on the same tile', () => {
  const view = new Projection(world)
  view.follow(world.spawn, 1 / 60, 1440, 900)
  const loot = groundLoot(view)
  const { x, z } = world.spawn
  const y = heightAt(world, x, z)
  const bag = [{ x, z, item: 'logs', count: 2 }]
  const low = view.project(x, y + .2, z)
  const high = view.project(x, y + 1, z)
  loot.sync(bag, world.spawn)
  assert.equal(loot.lootAt(low), world.spawn)
  assert.equal(loot.lootAt(high), world.spawn)
  loot.sync(bag, null)
  assert.equal(loot.lootAt(high), undefined)
  assert.deepEqual(loot.lootAt(low), { x, z })
  loot.sync([], null)
  assert.equal(loot.lootAt(low), undefined)
  for (const mesh of loot.group.children) {
    if (mesh.isInstancedMesh) mesh.dispose()
    mesh.geometry.dispose()
    mesh.material.dispose()
  }
})

test('harvesting changes only the selected resource in a shared batch and restores it exactly', () => {
  const shapes = new Shapes()
  const group = new Group()
  const gathering = resources(32)
  const tiles = [2, 5].map(x => ({ kind: 'wheat', x, z: 2 }))
  for (const { kind, x, z } of tiles) workshop(shapes, kind, x, z, 0, gathering.register)
  shapes.finish(group)
  const snapshot = () => group.children.map(mesh =>
    (mesh.instanceMatrix ?? mesh.geometry.attributes.position).array.slice())
  const start = snapshot()
  for (const tile of tiles) {
    gathering.sync([tile])
    const changed = snapshot()
    let removed = 0
    for (const [i, array] of changed.entries()) {
      const stride = group.children[i].instanceMatrix ? 16 : 3
      for (let j = stride === 16 ? 12 : 0; j < array.length; j += stride) {
        if (array[j + 1] === start[i][j + 1]) continue
        assert.ok(Math.abs(array[j] - tile.x) < 1)
        assert.ok(array[j + 1] < 0)
        removed++
      }
    }
    assert.ok(removed > 0, tile.kind)
    gathering.sync([tile])
    assert.deepEqual(snapshot(), changed)
    gathering.sync([])
    assert.deepEqual(snapshot(), start)
  }
})

test('a teller can be picked from outside only when in sight', () => {
  const bank = world.objects.find(o => o.kind === 'bank')
  const view = new Projection(world)
  const { x, z } = bank
  view.follow({ x, z: z + 4 }, 1 / 60, 1440, 900)
  const point = view.project(x, heightAt(world, x, z) + ground + .9, z - 1)
  let visible = false
  const pick = sitePicker(world, view, room => visible && room === bank)
  assert.equal(pick(point), undefined)
  visible = true
  const teller = { kind: 'teller', room: bank, x, z: z - 1 }
  assert.deepEqual(pick(point), teller)
  assert.deepEqual(pick(point, bank), teller)
})
