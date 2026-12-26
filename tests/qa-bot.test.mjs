import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Bot } from '../tools/qa/bot.ts'

function player() {
  const sent = []
  const socket = { send: data => sent.push(JSON.parse(data)), close() {} }
  const bot = new Bot(socket, () => {})
  const receive = data => socket.onmessage({ data: JSON.stringify(data) })
  const line = (text, kind = 'system') => receive({ type: 'line', kind, text })
  let tick = 1
  const update = delta => receive({ type: 'delta', base: tick, tick: ++tick, ...delta })
  receive({ type: 'world', world: { objects: [] } })
  receive({
    type: 'state', tick, me: 'p1', activity: null, inventory: { logs: 1 }, corpses: [],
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

test('QA waits for both the craft receipt and the inventory update in either order', async () => {
  const { bot, update, line } = player()
  const failed = bot.craft('spear')
  update({ activity: { label: 'Wooden spear' } })
  update({ activity: null, inventory: { logs: 0 } })
  line('Wooden spear × 0. 1 failed. Materials consumed.')
  assert.equal(await failed, 0)
  update({ inventory: { logs: 1 } })
  const made = bot.craft('spear')
  update({ activity: { label: 'Wooden spear' } })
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
