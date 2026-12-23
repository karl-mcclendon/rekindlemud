import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector2 } from 'three/webgpu'
import { animationClock } from '../web/frame-time.ts'
import { Projection } from '../web/town/projection.ts'

test('sloped walks keep a steady screen velocity while the scene moves by whole render pixels', () => {
  const map = {
    terrain: Array(40).fill('g'.repeat(40)), objects: [],
    heights: Array.from({ length: 41 }, (_, z) => Array(41).fill(z * 0.12)),
  }
  for (const [width, height, w, h] of [[1024, 587, 1024, 587], [1728, 1064, 2207, 1359]]) {
    const view = new Projection(map)
    const offset = new Vector2()
    const wall = () => view.project(19, 3.5, 17)
    let first, previous
    for (let i = 0; i < 240; i++) {
      view.follow({ x: 20, z: 12 + 2.5 * i / 60 }, 1 / 60, width, height)
      const point = wall()
      view.alignToBuffer(w, h, offset)
      const scene = wall()
      first ??= scene
      for (const [axis, scale, pixels] of [['x', width, w], ['y', height, h]]) {
        const travel = (scene[axis] - first[axis]) * pixels / scale
        assert.ok(Math.abs(travel - Math.round(travel)) < 1e-7)
        assert.ok(Math.abs(scene[axis] - offset[axis] * scale - point[axis]) < 1e-7)
        if (i > 90) {
          const speed = axis === 'x' ? 0.5 : -0.5 + 0.12 / Math.SQRT2
          const expected = speed * 44 * view.camera.zoom * 2.5 / 60
          assert.ok(Math.abs(point[axis] - previous[axis] - expected) < 0.001)
        }
      }
      view.camera.clearViewOffset()
      assert.deepEqual(wall(), point)
      previous = point
    }
  }
})

test('uneven frame timestamps keep a steady walk within one pixel of the expected travel per frame', () => {
  const view = new Projection({ terrain: Array(80).fill('g'.repeat(80)), objects: [] })
  const tick = animationClock()
  const gaps = [17, 17, 16, 17, 18, 15, 18, 16, 16, 17, 17, 16]
  let now = 1000
  let previous
  for (let frame = 0; frame < 240; frame++) {
    now += gaps[frame % gaps.length]
    const { time, dt } = tick(now, true)
    view.follow({ x: 20 + 2.5 * time, z: 48 - 2.5 * time }, dt, 1800, 1017, 3600, 2034)
    const x = view.project(22, 1, 45).x * 2
    if (frame >= 60) {
      const pixels = Math.round(previous - x)
      assert.ok(pixels === 5 || pixels === 6, `travelled ${pixels} pixels`)
    }
    previous = x
  }
})

test('steady refresh rates keep their original timestamps and active frame limit', () => {
  for (const hz of [30, 60, 120]) {
    const tick = animationClock()
    for (let i = 0; i < hz * 5; i++) {
      const now = 1000 + i * 1000 / hz
      const sample = tick(now, true)
      if (hz === 120 && i % 2) assert.equal(sample, undefined)
      else assert.ok(Math.abs(sample.time * 1000 - now) < 1e-8)
    }
  }
})

test('dropped frames, idle throttling and tab resumes resync to real time', () => {
  const tick = animationClock()
  for (const now of [1000, 1017, 1033, 1050]) tick(now, true)
  assert.equal(tick(1083, true).time, 1.083)
  assert.equal(tick(1100, false), undefined)
  assert.equal(tick(1150, false).time, 1.15)
  assert.equal(tick(1167, true).time, 1.167)
  assert.deepEqual(tick(9000, true), { time: 9, dt: .1 })
})
