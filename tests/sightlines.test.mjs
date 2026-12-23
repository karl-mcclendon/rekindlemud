import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Vector3 } from 'three/webgpu'
import { landscape } from '../web/town/land.ts'
import { rooms } from '../web/town/rooms.ts'
import { Projection } from '../web/town/projection.ts'
import { doorway } from '../web/world.ts'

test('adjoining roofs select the nearest wing and clear the occupied hall on both floors', () => {
  const hall = { kind: 'greathall', x: 14, z: 18, facing: 1 }
  const foreground = { kind: 'hall', x: 16, z: 31, facing: 1 }
  const background = { kind: 'hall', x: 16, z: 5, facing: 1 }
  const terrain = Array(38).fill('g'.repeat(32))
  for (const objects of [[hall, foreground, background], [foreground, background, hall]]) {
    const map = { terrain, objects }
    const town = rooms(map)
    for (const obj of objects) town.add(obj)
    const view = new Projection(map)
    const porch = doorway(hall)
    view.follow(porch, 0, 1440, 900)
    const pixel = view.project(foreground.x, 6.5, foreground.z)
    assert.deepEqual(view.hit(pixel.x, pixel.y), { tile: doorway(foreground), building: foreground })
    const height = (obj) => {
      const bounds = new Box3()
      const group = town.group.children[objects.indexOf(obj)]
      group.updateMatrixWorld()
      group.traverseVisible(mesh => {
        if (mesh.isMesh) bounds.expandByObject(mesh)
      })
      return bounds.max.y
    }
    const full = height(foreground)
    assert.ok(full > 7)
    for (const floor of [0, 1]) {
      town.update(0, hall, floor)
      assert.ok(height(foreground) < 1)
      assert.ok(height(background) > 7)
    }
    town.update(0, porch)
    assert.equal(height(foreground), full)
  }
})

test('interiors hide only overlapping foreground trees and restore them on exit', () => {
  const cabin = { kind: 'cabin', x: 5, z: 5, facing: 2 }
  const lodge = { kind: 'lodge', x: 16, z: 5 }
  const map = {
    terrain: Array(16).fill('g'.repeat(24)),
    objects: [
      { kind: 'aspen', x: 8, z: 8 },
      { kind: 'fir', x: 22, z: 11 },
      { kind: 'tree', x: 2, z: 2 },
      { kind: 'spruce', x: 13, z: 13 },
      { kind: 'aspen', x: 9, z: 3 },
      { kind: 'bush', x: 8, z: 7 },
      cabin, lodge,
    ],
  }
  const houses = rooms(map)
  const trees = new Map()
  const world = landscape(map, houses.add, (building, tree) => {
    houses.registerObstruction(building, tree)
    trees.set(building, tree)
  })
  assert.equal(world.children.filter(child => child.isGroup).length, 2)
  for (const building of [cabin, lodge]) {
    const tree = trees.get(building)
    assert.ok(tree.visible)
    const center = new Box3().setFromObject(tree).getCenter(new Vector3())
    assert.equal(Math.round(center.x), building.x + (building === lodge ? 6 : 3))
    assert.equal(Math.round(center.z), building.z + (building === lodge ? 6 : 3))
  }
  houses.update(0, { x: 6, z: 6 })
  assert.equal(trees.get(cabin).visible, false)
  assert.equal(trees.get(lodge).visible, true)
  houses.update(0, lodge)
  assert.equal(trees.get(cabin).visible, true)
  assert.equal(trees.get(lodge).visible, false)
  houses.update(0, { x: 16, z: 11 })
  assert.equal(trees.get(lodge).visible, true)
})
