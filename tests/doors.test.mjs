import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Group, Raycaster, Vector3 } from 'three/webgpu'
import { Shapes } from '../web/town/geometry.ts'
import { hallInterior } from '../web/town/hall-interior.ts'
import { Projection } from '../web/town/projection.ts'
import { rooms } from '../web/town/rooms.ts'
import { houses } from '../web/town/houses.ts'
import { doorway, footprint, localTile, threshold } from '../web/world.ts'
import { ground, landing } from '../web/stairs.ts'

test('the great hall floor and top step meet without overlapping beside the rug', () => {
  const shapes = new Shapes()
  const room = new Group()
  hallInterior(shapes, 1, 0)
  shapes.finish(room)
  room.updateMatrixWorld()
  for (const x of [-1.9, 1.9]) {
    for (const z of [6.1, 7.01]) {
      const ray = new Raycaster(new Vector3(x, ground + 0.1, z), new Vector3(0, -1, 0), 0, 0.15)
      const hits = ray.intersectObject(room)
      assert.equal(hits.length, 1, `at ${x}, ${z}`)
      assert.ok(Math.abs(hits[0].point.y - ground) < 0.00001)
    }
  }
})

function checkFloors(kind, radius) {
  for (let facing = 0; facing < 4; facing++) {
    const hall = { x: 12, z: 12, kind, facing }
    const map = { terrain: Array(25).fill('g'.repeat(25)), objects: [hall] }
    const town = rooms(map)
    const view = new Projection(map)
    town.add(hall)
    for (const floor of [0, 1, 0]) {
      const side = facing === 1 || facing === 2 ? radius : -radius
      const step = landing(hall, floor === 1)
      town.update(0.1, step, floor)
      town.group.updateMatrixWorld()
      view.snapCamera()
      view.follow(step, 0.1, 1140, 720, 2280, 1440, floor * 3.2)
      assert.equal(town.current.floor, floor)
      for (let across = -radius; across <= radius; across++) {
        for (let forward = -radius; forward <= radius; forward++) {
          const tile = localTile(hall, across, forward)
          const stair = across === side && forward >= -2 && forward <= 1
          const height = town.height(tile.x, tile.z, floor)
          const y = stair && !floor ? 0.4 + (1.5 - forward) * 0.8 : 0.4 + 3.2 * floor
          if (!stair || !floor) assert.ok(Math.abs(height - y) < 0.001)
          const point = view.project(tile.x, y, tile.z)
          const hit = view.hit(point.x, point.y, town.current)
          if (stair) {
            assert.deepEqual(hit, { tile: step, stairs: floor ? 'Downstairs' : 'Upstairs' })
          } else {
            const x = Math.abs(across)
            let blocked = floor === 1 && x <= 1 && forward === 0
            if (kind === 'lodge') blocked = floor ? [2, 3].includes(x) && [-2, 0, 2].includes(forward)
              : x === 2 && Math.abs(forward) <= 1
            if (kind === 'greathall' && !floor)
              blocked = (x >= 2 && x <= 4 && Math.abs(forward) <= 2) || (x <= 2 && forward <= -5)
            assert.deepEqual(hit, blocked ? null : { tile }, JSON.stringify({ kind, facing, floor, tile }))
          }
        }
      }
    }
  }
}

test('the great hall, store and inn pick the current floor, sloped stairs and stair opening', () => {
  checkFloors('greathall', 6)
  checkFloors('store', 3)
  checkFloors('lodge', 4)
})

test('the hall stays solid while nearby steps behind it remain selectable', () => {
  const hall = { x: 12, z: 12, kind: 'greathall', facing: 1 }
  const rock = { x: 4, z: 5, kind: 'rock' }
  const map = { terrain: Array(25).fill('g'.repeat(25)), objects: [hall, rock] }
  const town = rooms(map)
  const view = new Projection(map)
  town.add(hall)
  const behind = { x: 4, z: 4 }
  const path = { x: 5, z: 4 }
  const entrance = { tile: doorway(hall), building: hall }
  function hit({ x, z }) {
    const point = view.project(x, 0, z)
    return view.hit(point.x, point.y, town.current)
  }
  view.follow(behind, 0.2, 1024, 768)
  town.update(0.2, behind)
  town.group.traverseVisible(node => {
    if (node.isMesh) assert.ok(!node.material.maskNode)
  })
  assert.deepEqual(hit(path), { tile: path })
  view.follow({ x: 3, z: 4 }, 0.2, 1024, 768, 1024, 768, 0, behind)
  assert.deepEqual(hit(path), { tile: path })
  view.follow(behind, 0.2, 1024, 768)
  assert.equal(hit(rock), null)
  assert.deepEqual(hit({ x: 5, z: 5 }), entrance)
  town.update(0.2, entrance.tile)
  view.follow(entrance.tile, 0.2, 1024, 768)
  assert.deepEqual(hit(path), entrance)
})

test('a hall door beside the player still takes priority over walking in all four orientations', () => {
  for (let facing = 0; facing < 4; facing++) {
    const hall = { x: 12, z: 12, kind: 'greathall', facing }
    const view = new Projection({ terrain: Array(25).fill('g'.repeat(25)), objects: [hall] })
    const tile = doorway(hall)
    view.follow(tile, 0.2, 1024, 768)
    const step = threshold(hall)
    const point = view.project(step.x, 0, step.z)
    assert.deepEqual(view.hit(point.x, point.y), { tile, building: hall })
  }
})

test('the moving door and all nine floor tiles are selectable from every orientation', () => {
  for (let facing = 0; facing < 4; facing++) {
    const house = { x: 9, z: 9, kind: 'cabin', facing }
    const map = { terrain: Array(19).fill('g'.repeat(19)), objects: [house] }
    const view = new Projection(map)
    const town = rooms(map)
    town.add(house)
    view.follow(house, 0.1, 390, 844)
    town.sync([], house, () => {})
    town.update(0, house)
    const hit = (x, y, z) => {
      const p = view.project(x, y, z)
      return view.hit(p.x, p.y, town.current)
    }
    const expected = { tile: doorway(house), building: house }
    const step = threshold(house)
    for (const dt of [0, 0.125, 0.125]) {
      if (dt) town.sync([house], house, () => {})
      town.update(dt, house)
      town.group.updateMatrixWorld()
      const handle = town.current.panels[0].localToWorld(new Vector3(0.86, 1.35, 0.07))
      assert.deepEqual(hit(handle.x, handle.y, handle.z), expected)
      assert.deepEqual(hit(step.x, town.height(step.x, step.z), step.z), expected)
      for (let z = 8; z <= 10; z++)
        for (let x = 8; x <= 10; x++) assert.deepEqual(hit(x, 0.4, z), { tile: { x, z } })
    }
  }
})

test('the open doorway reveals only its room and closing from inside keeps it visible', () => {
  const house = { kind: 'store', x: 6, z: 6 }
  const other = { kind: 'bank', x: 16, z: 16 }
  const town = rooms({ terrain: Array(30).fill('g'.repeat(30)), objects: [house, other] })
  town.add(house)
  town.add(other)
  const step = threshold(house)
  const outside = doorway(house)
  const sounds = []
  const sync = doors => town.sync(doors, outside, opening => sounds.push(opening))
  sync([house, other])
  town.update(0, outside)
  assert.deepEqual(sounds, [])
  assert.equal(town.occupied, undefined)
  assert.equal(town.current.building, house)
  assert.ok(town.visible(step.x, step.z))
  assert.ok(town.visible(6, 6))
  town.update(0, step)
  assert.equal(town.occupied, town.current)
  assert.equal(town.current.building, house)
  assert.ok(town.visible(6, 6))
  assert.ok(!town.visible(16, 16))
  assert.equal(town.height(6, 6), 0.4)
  const panel = town.current.panels[0]
  assert.equal(panel.rotation.y, -Math.PI / 2)
  sync([])
  town.update(0.125, house)
  assert.equal(panel.rotation.y, -Math.PI / 4)
  assert.equal(town.current.building, house)
  sync([house])
  town.update(0.125, house)
  assert.equal(panel.rotation.y, -Math.PI / 2)
  assert.deepEqual(sounds, [false, true])
  town.update(0, outside)
  assert.equal(town.current.building, house)
  sync([])
  town.update(0, outside)
  assert.equal(town.current, undefined)
  assert.ok(!town.visible(6, 6))
  assert.equal(town.height(outside.x, outside.z), 0)
})

test('every open doorway exposes the clickable floor until you step aside or back', () => {
  for (const kind of Object.keys(houses)) {
    for (let facing = 0; facing < 4; facing++) {
      const house = { x: 12, z: 12, kind, facing }
      const map = { terrain: Array(25).fill('g'.repeat(25)), objects: [house] }
      const town = rooms(map)
      const view = new Projection(map)
      town.add(house)
      const outside = doorway(house)
      view.follow(outside, 0.1, 1024, 640)
      town.update(0, outside)
      assert.equal(town.current, undefined)
      town.sync([house], outside)
      town.update(0.25, outside)
      town.group.updateMatrixWorld()
      assert.equal(town.current.building, house)
      const tile = localTile(house, 1, 0)
      const p = view.project(tile.x, ground, tile.z)
      assert.deepEqual(view.hit(p.x, p.y, town.current), { tile }, kind + ' facing ' + facing)
      const radius = (footprint(kind) - 1) / 2
      const step = threshold(house)
      const door = view.project(step.x, ground, step.z)
      assert.deepEqual(view.hit(door.x, door.y, town.current), {
        tile: localTile(house, 0, radius - 1), building: house,
      })
      for (const away of [localTile(house, 1, radius + 1), localTile(house, 0, radius + 2)]) {
        town.update(0, away)
        assert.equal(town.current, undefined)
        assert.ok(!town.visible(house.x, house.z))
        town.update(0, outside)
        assert.equal(town.current.building, house)
      }
    }
  }
})

test('both Great Hall handles remain selectable through the full swing of the gates', () => {
  for (let facing = 0; facing < 4; facing++) {
    const hall = { x: 12, z: 12, kind: 'greathall', facing }
    const map = { terrain: Array(25).fill('g'.repeat(25)), objects: [hall] }
    const town = rooms(map)
    const view = new Projection(map)
    town.add(hall)
    const player = localTile(hall, 0, 6)
    view.follow(player, 0.1, 1024, 640)
    town.sync([], player, () => {})
    for (const dt of [0, 0.125, 0.125]) {
      if (dt) town.sync([hall], player, () => {})
      town.update(dt, player)
      town.group.updateMatrixWorld()
      const [left, right] = town.current.panels
      assert.ok(left.rotation.y === -right.rotation.y)
      for (const panel of [left, right]) {
        const handle = panel.localToWorld(new Vector3(panel === left ? 1.087 : -1.087, 1.754, 0.162))
        const point = view.project(handle.x, handle.y, handle.z)
        assert.deepEqual(view.hit(point.x, point.y, town.current), { tile: doorway(hall), building: hall })
      }
    }
    assert.equal(town.current.panels[1].rotation.y, Math.PI / 2)
  }
})
