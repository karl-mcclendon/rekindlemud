import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three/webgpu'
import { frameProfile } from '../web/frame-profile.ts'

function setup(t) {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const position = new Vector3()
  const probes = []
  const render = { drawCalls: 40, triangles: 500 }
  const profile = frameProfile({
    info: { render, memory: { geometries: 27, textures: 8 } },
    domElement: { width: 1440, height: 900 },
    waitForGPU: () => new Promise(resolve => probes.push(resolve)),
  }, position)
  function frame(time, active = true, travel = 0.125) {
    now = time
    profile.callback(time, true)
    now += 3
    position.x += travel
    render.drawCalls += 5
    render.triangles += 120
    profile.record(active)
  }
  return { profile, probes, frame }
}

test('frame samples distinguish skipped callbacks, camera travel and game work', async t => {
  const { profile, probes, frame } = setup(t)
  frame(0)
  profile.callback(8, false)
  frame(17)
  probes[0]()
  await Promise.resolve()
  const [first, second] = profile.frames()
  assert.equal(first.queueMs, 17)
  assert.equal(first.frameMs, null)
  assert.deepEqual(second, {
    index: 1, atMs: 17, active: true, frameMs: 17, maxRafGapMs: 9, skipped: 1,
    cpuMs: 3, queueMs: null, cameraStep: 0.125, draws: 5, triangles: 120,
    geometries: 27, textures: 8, width: 1440, height: 900,
  })
  assert.match(profile.summary(), /59 fps · p95 17 ms/)
})

test('stationary frames do not dilute the last five seconds of camera motion', t => {
  const { profile, frame } = setup(t)
  for (let i = 0; i <= 300; i++) frame(i * 20)
  for (let i = 1; i <= 125; i++) frame(6000 + i * 40)
  for (let i = 1; i <= 300; i++) frame(11000 + i * 20, true, 0)
  assert.equal(profile.summary(), 'Last 5s · 50 fps · p95 20 ms · Moving camera · 25 fps · p95 40 ms')
})

test('hidden time is excluded and a delayed GPU response cannot contaminate resumed frames', async t => {
  const { profile, probes, frame } = setup(t)
  frame(0)
  frame(1100)
  assert.equal(probes.length, 1)
  profile.pause()
  frame(12000, false)
  probes[0]()
  await Promise.resolve()
  const frames = profile.frames()
  assert.equal(frames[0].queueMs, null)
  assert.equal(frames[2].frameMs, null)
  assert.equal(frames[2].maxRafGapMs, null)
  assert.equal(frames[2].cameraStep, 0)
  assert.equal(frames[2].active, false)
  assert.equal(profile.summary(), 'Waiting for frames.')
})

test('long sessions preserve the baseline and the latest frames in chronological order', t => {
  const { profile, frame } = setup(t)
  for (let i = 0; i < 16000; i++) frame(i * 20)
  const frames = profile.frames()
  assert.equal(frames.length, 7800)
  assert.equal(frames[0].index, 0)
  assert.equal(frames[599].index, 599)
  assert.equal(frames[600].index, 8800)
  assert.equal(frames.at(-1).index, 15999)
  assert.match(profile.summary(), /50 fps · p95 20 ms/)
})
