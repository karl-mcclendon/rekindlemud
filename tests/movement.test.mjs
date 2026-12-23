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
      const arrivals = [0, .06, .005, .072, .02, 0, -.052, .004, .074, 0].map((delay, i) => i * duration + delay)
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
        if (time - 1 / fps >= .16) assert.ok(Math.abs((pose.x - last) * fps * duration - 1) < 1e-9)
        last = pose.x
      }
      const end = travel.sample(arrivals.length * duration + .081)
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
  const before = travel.sample(1.47)
  assert.equal(before.z, 0)
  assert.ok(before.x > .9 && before.x < 1)
  assert.equal(before.angle, Math.PI / 2)
  assert.equal(before.running, false)
  const after = travel.sample(1.49)
  assert.equal(after.x, 1)
  assert.ok(after.z > 0 && after.z < .25)
  assert.equal(after.angle, 0)
  assert.equal(after.running, true)
})

test('facing updates keep the current step and stops never extrapolate', () => {
  const travel = movement(start)
  travel.arrive(walk, 0)
  assert.equal(travel.arrive({ ...walk, dx: 0, dz: 1, step_ms: 100 }, .3), false)
  const turning = travel.sample(.39)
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
  assert.equal(travel.sample(2.2).x, 4)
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

test('the next tile carries a walk or run through late confirmations without replaying it', () => {
  for (const step of [walk, run]) {
    const duration = step.step_ms / 1000
    for (const fps of [30, 60, 120]) {
      const travel = movement(start)
      travel.arrive(step, 0)
      const delays = [.12, .18, .005, .075, .18]
      let index = 0
      travel.plan({ ...step, x: 2 }, .1)
      for (let frame = 0; frame / fps < 6 * duration; frame++) {
        const now = frame / fps
        const arrival = (index + 1) * duration + delays[index]
        if (now >= arrival) {
          travel.arrive({ ...step, x: index + 2 }, arrival)
          index++
          travel.plan(index < delays.length ? { ...step, x: index + 2 } : null, arrival)
        }
        const pose = travel.sample(now)
        assert.ok(pose.moving)
        if (now >= .16) assert.ok(Math.abs(pose.x - (now - .08) / duration) < 1e-9)
      }
      assert.equal(travel.sample(6 * duration + .081).moving, false)
      assert.equal(travel.sample(9).x, 6)
    }
  }
})

test('a held run can receive its preview separately, up to the current tile boundary', () => {
  const travel = movement(start)
  travel.arrive(run, 0)
  travel.plan({ ...run, x: 2 }, .28)
  assert.ok(travel.sample(.29).x > 1)
  travel.arrive({ ...run, x: 2 }, .31)
  travel.plan(null, .31)
  assert.ok(Math.abs(travel.sample(.38).x - 1.5) < 1e-9)
})

test('a late cancellation only reverses the elapsed portion beyond the movement buffer', () => {
  for (const step of [walk, run]) {
    const duration = step.step_ms / 1000
    for (const buffer of [0, .04, .08]) {
      const travel = movement(start, buffer)
      travel.arrive(step, 0)
      travel.plan({ ...step, x: 2 }, .1)
      const now = duration + .12
      travel.plan(null, now)
      assert.ok(Math.abs(travel.sample(now).x - 1 - (.12 - buffer) / duration) < 1e-9)
      assert.equal(travel.sample(now + .13).x, 1)
    }
  }
})

test('a preview stops at one tile during an outage and a late confirmation never replays it', () => {
  const travel = movement(start)
  travel.arrive(walk, 0)
  travel.plan({ ...walk, x: 2 }, 0)
  assert.equal(travel.sample(.95).x, 2)
  assert.equal(travel.sample(.95).moving, false)
  travel.arrive({ ...walk, x: 2 }, 1)
  travel.plan({ ...walk, x: 3 }, 1)
  assert.equal(travel.sample(1).x, 2)
  assert.equal(travel.sample(1.2).x, 2.5)
  assert.equal(travel.sample(5).x, 3)
})

test('a release before the boundary discards the pending step and finishes the confirmed one', () => {
  for (const cancel of [travel => travel.stop(.3), travel => travel.plan(null, .3)]) {
    const travel = movement(start)
    travel.arrive(walk, 0)
    travel.plan({ ...walk, x: 2 }, .1)
    cancel(travel)
    assert.ok(travel.sample(.4).moving)
    assert.equal(travel.sample(.6).x, 1)
    assert.equal(travel.sample(.6).moving, false)
  }
})

test('a rejected step returns smoothly, including when the server chooses a different direction', () => {
  for (const turn of [false, true]) {
    const travel = movement(start)
    travel.arrive(walk, 0)
    travel.plan({ ...walk, x: 2 }, 0)
    const x = travel.sample(.58).x
    assert.ok(x > 1.2)
    if (turn) travel.arrive({ ...walk, dx: 0, dz: 1, z: 1 }, .58)
    travel.plan(null, .58)
    assert.equal(travel.sample(.58).x, x)
    const midway = travel.sample(.64).x
    assert.ok(midway > 1 && midway < x)
    assert.equal(travel.sample(.64).z, 0)
    assert.equal(travel.sample(.71).x, 1)
    assert.equal(travel.sample(2).z, Number(turn))
  }
})

test('an updated turn and gait preserve the preview position until a reset', () => {
  const travel = movement(start)
  travel.arrive(walk, 0)
  travel.plan({ ...walk, x: 2 }, 0)
  travel.plan({ ...run, z: 1 }, .2)
  assert.equal(travel.sample(.47).z, 0)
  const pose = { ...travel.sample(.55) }
  assert.equal(pose.x, 1)
  assert.equal(pose.angle, 0)
  assert.ok(pose.running && pose.z > .3)
  travel.plan({ ...walk, z: 1 }, .55)
  assert.ok(Math.abs(travel.sample(.55).z - pose.z) < 1e-9)
  assert.equal(travel.sample(.55).running, false)
  travel.reset(start)
  assert.equal(travel.sample(.56).x, 0)
  assert.equal(travel.sample(5).z, 0)
})
