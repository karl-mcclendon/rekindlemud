import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Bot, options, TimedOut } from '../tools/qa/bot.ts'
import { Session } from '../tools/qa/session.ts'

test('QA defaults to normal progression and rejects invalid gains before login', async () => {
  assert.equal(options([]).gains, 1)
  assert.equal(options(['--gains', '10', '--json']).gains, 10)
  for (const value of ['0', '1.5', '11', 'x']) {
    await assert.rejects(Bot.connect(false, undefined, options(['--gains', value]).gains), /integer from 1 to 10/)
  }
})

function player() {
  const sent = []
  const socket = { send: data => sent.push(JSON.parse(data)), close() {} }
  const bot = new Bot(socket, () => {})
  const receive = data => socket.onmessage({ data: JSON.stringify(data) })
  const line = (text, kind = 'system') => receive({ type: 'line', kind, text })
  let tick = 1
  const update = delta => receive({ type: 'delta', base: tick, tick: ++tick, ...delta })
  receive({ type: 'world', world: { objects: [], terrain: ['.'], spawn: { x: 2, z: 3 } } })
  receive({
    type: 'state', tick, me: 'p1', activity: null, inventory: { logs: 1 }, corpses: [],
    vitals: { hp: 100, max_hp: 100 }, stamina: 100, max_stamina: 100, stats: { str: 10, dex: 10 },
    skills: { Melee: 0, Tactics: 0, Leatherworking: 0 }, lots: {}, worn: { armor: {} }, campfires: [],
    actors: [
      { id: 'p1', x: 167, z: 244 },
      { id: 'far', kind: 'deer', x: 176, z: 253 },
      { id: 'near', kind: 'deer', x: 169, z: 247 },
    ],
  })
  return { bot, line, update, sent, receive }
}

test('QA targets follow the camera as the player moves through the subscribed area', () => {
  const { bot, update } = player()
  assert.deepEqual(bot.actors('deer').map(a => a.id), ['near'])
  update({ moves: [['p1', 175, 252, 0, 0, 1, 100, true]] })
  assert.deepEqual(bot.actors('deer').map(a => a.id), ['far', 'near'])
})

test('QA counts craft outputs from completed activity and inventory regardless of journal order', async () => {
  const { bot, update, line } = player()
  const failed = bot.craft('spear')
  update({ activity: { label: 'Wooden spear', end: bot.state.tick + 2 } })
  update({ activity: null, inventory: { logs: 0 } })
  line('Wooden spear × 0. 1 failed. Materials consumed.')
  assert.equal(await failed, 0)
  update({ inventory: { logs: 1 } })
  const made = bot.craft('spear')
  update({ activity: { label: 'Wooden spear', end: bot.state.tick + 2 } })
  line('Wooden spear × 1 added to your backpack.')
  update({ activity: null, inventory: { logs: 0, spear: 1 } })
  assert.equal(await made, 1)
})

test('QA surfaces rejected actions and broken delta sequences immediately', async () => {
  const { bot, line, update } = player()
  const rejected = bot.craft('leather_gorget')
  line('Unknown action.', 'error')
  await assert.rejects(rejected, /Unknown action/)
  const pending = bot.wait(() => false)
  update({ base: 999 })
  await assert.rejects(pending, /Out of sync/)
})

test('QA responds to bear warnings only when enabled and only from the game', () => {
  const { bot, line, sent, update } = player()
  const warning = 'A bear growls and turns toward you.'
  line(warning, 'say')
  assert.equal(sent.length, 0)
  line(warning)
  assert.deepEqual(sent, [{ type: 'attack', id: 'bear' }])
  bot.defend = false
  line(warning)
  bot.defend = true
  update({ grave: { x: 203, z: 313 } })
  line(warning)
  assert.equal(sent.length, 1)
})

test('QA uses the bank revision returned by the teller and surfaces rejected transfers', async () => {
  const { bot, receive, sent } = player()
  const opening = bot.station({ x: 181, z: 151 })
  const box = { revision: 4, slots: [], coins: 0 }
  receive({ type: 'bank', box })
  await opening
  const action = { op: 'deposit', item: 'hide#deer', count: 2 }
  const transfer = bot.transfer(action)
  assert.deepEqual(sent.at(-1), { type: 'bank', action, revision: 4 })
  receive({ type: 'bank', box, error: 'Not enough hides.' })
  await assert.rejects(transfer, /Not enough hides/)
  receive({ type: 'bank', box: null })
  await assert.rejects(bot.transfer(action), /Open the bank/)
})

test('QA stop cancels a route before its first move and while underway', async () => {
  const { bot, sent } = player()
  const session = new Session(bot)
  const route = session.run('travel spawn')
  await session.run('stop')
  assert.equal((await route).status, 'interrupted')
  assert.deepEqual(sent, [{ type: 'stop' }])
  const moving = session.run('travel spawn')
  await Promise.resolve()
  assert.equal(sent.at(-1).type, 'move')
  assert.equal((await session.run('travel spawn')).status, 'failure')
  assert.equal((await session.run('inspect travel')).status, 'success')
  await session.run('stop')
  assert.equal((await moving).status, 'interrupted')
})

test('QA records gains on the active action and leaves concurrent observations unchanged', async () => {
  const { bot, update } = player()
  const session = new Session(bot)
  update({ inventory: { bandage: 1 } })
  const action = session.run('use bandage')
  const read = session.run('inspect skills')
  update({ skills: { ...bot.state.skills, Healing: .1 }, inventory: {} })
  assert.deepEqual((await read).changes, {})
  assert.deepEqual((await action).changes, { skills: { Healing: .1 }, inventory: { bandage: -1 } })
})

test('QA interrupts incomplete batches and isolates timeouts from other waits', async () => {
  const { bot, update } = player()
  const action = bot.craft('spear', undefined, undefined, true)
  update({ activity: { label: 'Spear', end: 3, batch: [1, 2] } })
  await assert.rejects(bot.wait(() => false, 10), TimedOut)
  update({ activity: null })
  await assert.rejects(action, /stopped early/)
})

test('QA refuses a lethal bear fight and ambiguous hides before spending anything', async () => {
  const { bot, sent } = player()
  bot.state.worn.weapon = { key: 'knife#1', grade: 'Standard', condition: { current: 20 } }
  bot.state.lots.hide = ['wolf', 'deer'].map(species => ({ key: 'hide#' + species, count: 1, material: { species } }))
  const session = new Session(bot)
  const result = await session.run('hunt bear')
  assert.equal(result.status, 'interrupted')
  assert.match(result.detail.reason, /Unsafe hunt/)
  const craft = await session.run('craft leather all')
  assert.equal(craft.status, 'failure')
  assert.match(craft.detail.reason, /wolf, deer/)
  assert.deepEqual(sent, [])
})

test('QA interrupts for unexpected bears, heals once and retreats without attacking', async () => {
  const { bot, sent, line, update } = player()
  const session = new Session(bot, () => {})
  const route = session.run('travel spawn')
  update({ vitals: { hp: 45, max_hp: 100 }, inventory: { bandage: 2 } })
  line('A bear growls and turns toward you.')
  line('A bear growls and turns toward you.')
  assert.equal((await route).status, 'interrupted')
  assert.deepEqual(sent, [{ type: 'use', item: 'bandage' }, { type: 'move', x: 2, z: 3, run: true }])
  update({ goal: null, moves: [['p1', 2, 3, 0, 0, 1, 100, true]] })
  await session.retreat
})

test('QA reports attempted crafts separately from output counts and failed rolls', async () => {
  const { bot, update } = player()
  const session = new Session(bot)
  update({ inventory: { logs: 2 }, campfires: { put: [{ x: 167, z: 245 }] } })
  const batch = session.run('craft charcoal all')
  update({ activity: { label: 'Charcoal', end: 4, batch: [2, 2] } })
  update({ inventory: { charcoal: 2 }, activity: null })
  const partial = await batch
  assert.equal(partial.status, 'success')
  assert.equal(partial.detail.attempts, 2)
  assert.equal(partial.detail.made, 2)
  assert.equal(partial.detail.failed, 1)
  update({ inventory: { logs: 1, charcoal: 2 } })
  const single = session.run('craft campfire')
  update({ activity: { label: 'Campfire', end: 7 } })
  update({ inventory: { charcoal: 2 }, activity: null })
  const failed = await single
  assert.equal(failed.status, 'failure')
  assert.equal(failed.detail.failed, 1)
  assert.equal(failed.detail.made, 0)
})

test('QA counts damage independently of health regenerated on a route', async () => {
  const { bot, update } = player()
  const session = new Session(bot)
  const route = session.run('travel spawn')
  await Promise.resolve()
  update({ vitals: { hp: 91, max_hp: 100 }, goal: { x: 2, z: 3 } })
  update({ vitals: { hp: 93, max_hp: 100 }, goal: null, moves: [['p1', 2, 3, 0, 0, 1, 100, true]] })
  const result = await route
  assert.equal(result.changes.damageTaken, 9)
  assert.deepEqual(result.changes.hp, [100, 93])
})

test('QA retreats on low stamina and respects disabled safety', async () => {
  const { bot, update, sent } = player()
  const session = new Session(bot, () => {})
  await session.run('safety off')
  update({ hunting: true, stamina: 7 })
  assert.deepEqual(sent, [])
  await session.run('safety on')
  update({ stamina: 6 })
  assert.deepEqual(sent, [{ type: 'move', x: 2, z: 3, run: true }])
  update({ hunting: false, goal: null, moves: [['p1', 2, 3, 0, 0, 1, 100, true]] })
  await session.retreat
})
