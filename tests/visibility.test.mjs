import assert from 'node:assert/strict'
import { test } from 'node:test'
import { heightAt } from '../web/elevation.ts'
import { applyFrame } from '../web/protocol.ts'
import { Projection } from '../web/town/projection.ts'
import { TILE } from '../web/town/world.ts'
import { cameraBounds, visibleActors } from '../web/visibility.ts'

test('visibility matches the rendered camera with one projected tile on all edges', () => {
  const map = {
    objects: [],
    terrain: Array(80).fill('g'.repeat(80)),
    heights: Array.from({ length: 81 }, (_, z) =>
      Array.from({ length: 81 }, (_, x) => Math.max(0, x - 42) * .1 - Math.max(0, 38 - z) * .05)),
  }
  const from = { x: 40, z: 40 }
  for (const [width, height, density] of [
    [390, 844, 3], [1024, 640, 2], [1440, 900, 1], [1920, 1080, 2],
    [3440, 1440, 1], [3840, 2160, 1], [5120, 1440, 1], [7680, 4320, 1],
  ]) {
    const view = new Projection(map)
    view.follow(from, 0, width, height, width * density, height * density)
    const inView = cameraBounds(map, from, width, height)
    const pad = TILE * view.camera.zoom
    for (let z = 0; z < 80; z++) {
      for (let x = 0; x < 80; x++) {
        const point = view.project(x, heightAt(map, x, z) + 1, z)
        const inside = point.x >= -pad && point.x <= width + pad && point.y >= -pad && point.y <= height + pad
        assert.equal(inView({ x, z }), inside, `${width}×${height} at ${x},${z}`)
      }
    }
  }
})

test('resizing during movement caps both axes on the first frame and preserves ground picking', () => {
  const map = { objects: [], terrain: Array(80).fill('g'.repeat(80)) }
  const view = new Projection(map)
  const from = { x: 40, z: 40 }
  view.follow({ x: 39, z: 40 }, 0, 1920, 1080)
  const diagonal = view.defaultGroundDiagonal
  for (const [width, height, zoom] of [
    [1024, 640, 640 / 562], [1440, 900, 900 / 562], [7680, 4320, 6.48],
    [1920, 1080, 1.62], [2560, 1440, 2.16], [3840, 2160, 3.24],
    [3440, 1440, 2.9025], [5120, 1440, 4.32], [390, 844, 1.266],
  ]) {
    view.follow(from, 1 / 60, width, height)
    assert.ok(Math.abs(view.camera.zoom - zoom) < 1e-9)
    assert.ok(view.center.x < from.x)
    const point = view.project(from.x, 0, from.z)
    assert.deepEqual(view.hit(point.x, point.y)?.tile, from)
    if (width / height === 16 / 9) {
      assert.ok(Math.abs(view.defaultGroundDiagonal - diagonal) < 1e-9)
      const inView = cameraBounds(map, from, width, height)
      for (const [dx, dz, visible] of [[14, -14, true], [15, -15, false], [8, 8, true], [9, 9, false]]) {
        assert.equal(inView({ x: from.x + dx, z: from.z + dz }), visible)
      }
    }
  }
})

test('only editor preview can zoom out past the gameplay limit', () => {
  const map = { objects: [], terrain: Array(80).fill('g'.repeat(80)) }
  const from = { x: 40, z: 40 }
  for (const mode of ['game', 'preview']) {
    const view = new Projection(map, mode)
    view.follow(from, 0, 3840, 2160)
    assert.equal(view.camera.zoom, mode === 'game' ? 3.24 : 1.62)
    view.zoomBy(.75)
    view.follow(from, 0, 3840, 2160)
    assert.equal(view.camera.zoom, mode === 'game' ? 3.24 : 1.62 * .75)
  }
})

test('walking, resizing and streamed moves reuse the subscription without targeting hidden actors', () => {
  const me = { id: 'p', x: 50, z: 50 }
  const deer = { id: 'd', x: 62, z: 38 }
  const visible = new Map()
  const { state } = applyFrame(undefined, { type: 'state', tick: 1, me: me.id, actors: [me, deer] })
  function refresh(width, height, delta) {
    const inView = cameraBounds({}, state.actors.get(me.id), width, height)
    return visibleActors(visible, state.actors, inView, delta)
  }
  assert.deepEqual(refresh(1440, 900), { changed: [me], removed: [] })
  assert.deepEqual(refresh(3840, 2160), { changed: [deer], removed: [] })
  assert.deepEqual(refresh(1440, 900), { changed: [], removed: ['d'] })
  assert.equal(state.actors.get('d'), deer)
  const move = (id, x, z) => applyFrame(state, {
    type: 'delta', tick: state.tick + 1, base: state.tick,
    moves: [[id, x, z, 0, 1, -1, 200, true]],
  })
  move('p', 51, 49)
  assert.deepEqual(refresh(1440, 900).changed.map(a => a.id), ['p', 'd'])
  assert.deepEqual(refresh(1440, 900, move('d', 63, 37)), { changed: [], removed: ['d'] })
  assert.deepEqual(refresh(1440, 900, move('d', 64, 36)), { changed: [], removed: [] })
  assert.equal(state.actors.get('d').x, 64)
  assert.equal(refresh(1440, 900, move('d', 62, 38)).changed[0].x, 62)
  const leave = applyFrame(state, { type: 'delta', base: state.tick, tick: state.tick + 1, removed: ['d'] })
  assert.deepEqual(refresh(1440, 900, leave), { changed: [], removed: ['d'] })
  assert.deepEqual(refresh(3840, 2160), { changed: [], removed: [] })
})

test('one step changes targeting without dropping a model whose shadow reaches the camera', () => {
  const me = { x: 20, z: 20 }
  const closer = { x: 21, z: 19 }
  const actor = { id: 'npc', x: 32, z: 8 }
  const distant = { id: 'other', x: 40, z: 0 }
  const subscribed = new Map([[actor.id, actor], [distant.id, distant]])
  for (const [width, height] of [[1440, 900], [1024, 640]]) {
    const models = new Map()
    const targets = new Map()
    for (const from of [me, closer, me]) {
      const inScene = cameraBounds({}, from, width, height, 'render')
      const inView = cameraBounds({}, from, width, height)
      const changes = visibleActors(models, subscribed, inScene)
      visibleActors(targets, models, inView)
      assert.deepEqual(changes.removed, [])
      assert.deepEqual([...models.values()], [actor])
      assert.equal(targets.has(actor.id), from === closer)
    }
  }
})
