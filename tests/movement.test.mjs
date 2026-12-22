import assert from 'node:assert/strict'
import { test } from 'node:test'
import { movement } from '../web/movement.ts'

const start = { x: 0, z: 0, dx: 1, dz: 0, step_ms: 0, running: false }
const walk = { ...start, x: 1, step_ms: 400 }
const run = { ...walk, step_ms: 200, running: true }

test('continuous steps keep their pace across frames and uneven delivery', () => {
  for (const step of [walk, run]) {
    for (const fps of [30, 60, 120]) {
      const travel = movement(start)
      const duration = step.step_ms / 1000
      const arrivals = [0, .026, -.008, .014, -.018, .003, .021].map((delay, i) => i * duration + delay)
      let index = 0, last = 0
      for (let frame = 0; frame / fps < arrivals.length * duration; frame++) {
        const time = frame / fps
        if (index < arrivals.length && time >= arrivals[index]) {
          travel.arrive({ ...step, x: index + 1 }, arrivals[index])
          index++
        }
        const pose = travel.sample(time)
        assert.ok(pose.moving)
        assert.equal(pose.running, step.running)
        if (time > .12) assert.ok(Math.abs((pose.x - last) * fps * duration - 1) < 1e-9)
        last = pose.x
      }
      const end = travel.sample(arrivals.length * duration + .06)
      assert.equal(end.moving, false)
      assert.equal(end.x, arrivals.length)
      assert.equal(end.z, 0)
    }
  }
})

test('a turn finishes the first tile before changing direction and gait', () => {
  const travel = movement(start)
  travel.arrive(walk, 1)
  assert.ok(travel.sample(1.02).x > 0)
  travel.arrive({ ...run, z: 1, dx: 0, dz: 1 }, 1.39)
  const before = travel.sample(1.41)
  assert.equal(before.z, 0)
  assert.ok(before.x > .9 && before.x < 1)
  assert.equal(before.angle, Math.PI / 2)
  assert.equal(before.running, false)
  const after = travel.sample(1.47)
  assert.equal(after.x, 1)
  assert.ok(after.z > 0 && after.z < .25)
  assert.equal(after.angle, 0)
  assert.equal(after.running, true)
})

test('facing updates keep the current step and stops never extrapolate', () => {
  const travel = movement(start)
  travel.arrive(walk, 0)
  assert.equal(travel.arrive({ ...walk, dx: 0, dz: 1, step_ms: 100 }, .3), false)
  const turning = travel.sample(.35)
  assert.equal(turning.angle, 0)
  assert.ok(turning.x > .7 && turning.x < .8)
  const stopped = travel.sample(4)
  assert.equal(stopped.moving, false)
  assert.equal(stopped.x, 1)
  travel.arrive({ ...walk, x: 2 }, 4)
  const resumed = travel.sample(4.1)
  assert.ok(resumed.moving && resumed.x > 1 && resumed.x < 1.25)
})

test('a burst of steps catches up from the current position without a jump or growing delay', () => {
  const travel = movement(start)
  travel.arrive(walk, 1)
  const x = travel.sample(1.3).x
  travel.arrive({ ...walk, x: 2 }, 1.3)
  assert.equal(travel.sample(1.3).x, x)
  assert.ok(travel.sample(1.31).x > x)
  travel.arrive({ ...walk, x: 3 }, 1.7)
  const current = travel.sample(1.71).x
  travel.arrive({ ...walk, x: 4 }, 1.71)
  assert.equal(travel.sample(1.71).x, current)
  assert.equal(travel.sample(2.16).x, 4)
})

test('recall and distant corrections interrupt queued steps immediately', () => {
  for (const next of [start, { ...walk, x: 19, z: 7, floor: 1 }]) {
    const travel = movement(start)
    travel.arrive(walk, 1)
    travel.arrive({ ...walk, x: 2 }, 1.4)
    travel.arrive(next, 1.41)
    const pose = travel.sample(1.41)
    assert.equal(pose.moving, false)
    assert.equal(pose.floor, next.floor ?? 0)
    assert.equal(pose.x, next.x)
    assert.equal(pose.z, next.z)
  }
})
