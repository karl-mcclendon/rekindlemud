import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyFrame } from '../web/protocol.ts'

const me = {
  id: 'p1', x: 10, z: 12, dx: 0, dz: 1, step_ms: 0, running: false,
  name: 'Ada', skin: 1, style: 2, cloak: 3,
}
const deer = { ...me, id: 'a1', name: 'Deer', kind: 'deer', x: 6 }
const initial = {
  type: 'state', tick: 10, me: me.id, actors: [me, deer], area: 'Vale',
  stats: { str: 10, dex: 10, int: 10 }, skills: {}, goal: null, next_step: null,
  axes: [], stumps: [], depleted: [], drops: [], campfires: [],
}

test('movement replaces only named actors, retaining appearance and absolute floor changes', () => {
  const { state } = applyFrame(undefined, initial)
  const up = applyFrame(state, {
    type: 'delta', base: 10, tick: 17, moves: [['p1', 9, 12, 1, -1, 0, 200, true]],
  })
  const moving = { ...me, x: 9, floor: 1, dx: -1, dz: 0, step_ms: 200, running: true }
  assert.deepEqual(up.changed, [moving])
  assert.deepEqual(state.actors.get('p1'), moving)
  assert.equal(state.actors.get('a1'), deer)
  const bear = { ...deer, id: 'a2', kind: 'bear', name: 'Bear' }
  const before = state.actors.get('p1')
  const nearby = applyFrame(state, { type: 'delta', base: 17, tick: 18, added: [bear], removed: ['a1'] })
  assert.deepEqual(nearby.changed, [bear])
  assert.deepEqual(nearby.removed, ['a1'])
  assert.equal(state.actors.get('p1'), before)
  assert.equal(state.actors.has('a1'), false)
  assert.equal(state.actors.get('a2'), bear)
  applyFrame(state, { type: 'delta', base: 18, tick: 25, moves: [['p1', 10, 12, 0, 1, 0, 400, false]] })
  assert.deepEqual(state.actors.get('p1'), { ...me, floor: 0, dx: 1, dz: 0, step_ms: 400 })
})

test('private step updates leave the confirmed actor and goal intact', () => {
  const { state } = applyFrame(undefined, initial)
  const next = { x: 11, z: 12, running: true, step_ms: 200 }
  const plan = applyFrame(state, { type: 'delta', base: 10, tick: 11, next_step: next })
  assert.deepEqual(plan.changed, [])
  assert.equal(state.actors.get(me.id), me)
  assert.equal(state.goal, null)
  applyFrame(state, { type: 'delta', base: 11, tick: 12, coins: 1 })
  assert.equal(state.next_step, next)
  applyFrame(state, { type: 'delta', base: 12, tick: 13, next_step: null })
  assert.equal(state.next_step, null)
  assert.equal(state.actors.get(me.id), me)
})

test('omitted goals and doors persist until explicit clears', () => {
  const { state } = applyFrame(undefined, initial)
  const goal = { x: 15, z: 18, floor: 1 }
  const doors = [{ x: 7, z: 4 }]
  applyFrame(state, { type: 'delta', base: 10, tick: 11, goal, doors: { put: doors } })
  applyFrame(state, { type: 'delta', base: 11, tick: 12, moves: [['a1', 6, 13, 0, 0, 1, 400, false]] })
  assert.equal(state.goal, goal)
  assert.deepEqual(state.doors, doors)
  const cleared = applyFrame(state, { type: 'delta', base: 12, tick: 13, goal: null, doors: { remove: doors } })
  assert.equal(state.goal, null)
  assert.deepEqual(state.doors, [])
  assert.deepEqual(cleared.changed, [])
})

test('tile patches preserve neighbors, replace changed piles and remove stale coordinates', () => {
  const old = { x: 9, z: 12, item: 'logs', count: 1 }
  const neighbor = { ...old, z: 13 }
  const gone = { ...old, x: 10 }
  const next = { ...old, item: 'bark', count: 3 }
  const fresh = { ...old, x: 11 }
  const fire = { x: 10, z: 12 }
  const { state } = applyFrame(undefined, { ...initial, drops: [old, neighbor, gone], campfires: [fire] })
  const frame = {
    type: 'delta', base: 10, tick: 12,
    drops: { put: [next, fresh], remove: [fire] },
    campfires: { remove: [fire] }, depleted: { put: [fire] },
  }
  assert.equal(applyFrame(state, { ...frame, base: 9 }), undefined)
  assert.deepEqual(state.drops, [old, neighbor, gone])
  applyFrame(state, frame)
  assert.deepEqual(state.drops.toSorted((a, b) => a.z - b.z || a.x - b.x), [next, fresh, neighbor])
  assert.deepEqual(state.campfires, [])
  assert.deepEqual(state.depleted, [fire])
  applyFrame(state, { type: 'delta', base: 12, tick: 13, campfires: { put: [fire] }, depleted: { remove: [fire] } })
  assert.deepEqual(state.campfires, [fire])
  assert.deepEqual(state.depleted, [])
})

test('a full frame replaces the baseline and retires omitted figures', () => {
  const { state } = applyFrame(undefined, { ...initial, doors: [{ x: 10, z: 14 }] })
  const next = applyFrame(state, { ...initial, tick: 1, actors: [me], area: 'Bay' })
  assert.deepEqual(next.removed, ['a1'])
  assert.deepEqual([...next.state.actors.values()], [me])
  assert.equal(next.state.area, 'Bay')
  assert.equal(next.state.doors, undefined)
  assert.equal(next.state.tick, 1)
})

test('invalid baselines and unknown moves signal a reconnect without changing state', () => {
  const { state } = applyFrame(undefined, initial)
  const frame = { type: 'delta', base: 10, tick: 15, removed: ['a1'] }
  assert.equal(applyFrame(undefined, frame), undefined)
  assert.equal(applyFrame(state, { ...frame, base: 11 }), undefined)
  assert.equal(applyFrame(state, { ...frame, tick: 10 }), undefined)
  assert.equal(applyFrame(state, { ...frame, moves: [['p2', 9, 9, 0, 0, 1, 0, false]] }), undefined)
  assert.equal(state.tick, 10)
  assert.equal(state.actors.get('a1'), deer)
})

test('equipment and movement in one tick update the same actor once, independently of the backpack', () => {
  const tree = { x: 11, z: 13 }
  const axe = { x: 10, z: 13 }
  const inventory = { axes: 1, logs: 0 }
  const { state } = applyFrame(undefined, { ...initial, inventory, axes: [axe], stumps: [] })
  const swing = { ...tree, hit: 1 }
  const changed = applyFrame(state, {
    type: 'delta', base: 10, tick: 11, hands: [[me.id, true, swing]],
    moves: [[me.id, 10, 12, 0, 1, 1, 0, false]], axes: { remove: [axe] },
  })
  assert.equal(changed.changed.length, 1)
  assert.equal(changed.changed[0], state.actors.get(me.id))
  assert.deepEqual(changed.changed[0], { ...me, dx: 1, floor: 0, axe: true, swing })
  assert.equal(state.inventory, inventory)
  assert.deepEqual(state.axes, [])
  assert.equal(applyFrame(state, {
    type: 'delta', base: 11, tick: 40, hands: [['unknown', true, null]], stumps: { put: [tree] },
  }), undefined)
  assert.deepEqual(state.stumps, [])
  applyFrame(state, {
    type: 'delta', base: 11, tick: 58, hands: [[me.id, true, null]],
    stumps: { put: [tree] }, inventory: { axes: 1, logs: 3 },
  })
  assert.equal(state.actors.get(me.id).swing, undefined)
  assert.equal(state.actors.get(me.id).axe, true)
  assert.deepEqual(state.stumps, [tree])
  assert.equal(state.inventory.logs, 3)
  applyFrame(state, { type: 'delta', base: 58, tick: 6200, axes: { put: [axe] }, stumps: { remove: [tree] } })
  assert.deepEqual(state.axes, [axe])
  assert.deepEqual(state.stumps, [])
  assert.equal(state.inventory.logs, 3)
})
