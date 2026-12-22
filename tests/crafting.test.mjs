import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { items, recipes } = JSON.parse(readFileSync(new URL('../data/crafting.json', import.meta.url)))
const sources = ['logs', 'bark', 'ore', 'wool', 'wheat', 'hide', 'meat']
const outputs = new Map(recipes.map(recipe => [recipe.output, recipe]))

test('all backpack items have an illustration', () => {
  const sheet = readFileSync(new URL('../web/public/goods.svg', import.meta.url), 'utf8')
  for (const item of Object.keys(items)) {
    if (item === 'axes' || item === 'logs') {
      const asset = item === 'axes' ? 'wood-axe' : 'logs'
      assert.ok(readFileSync(new URL(`../web/public/${asset}.svg`, import.meta.url)).length > 0)
    } else assert.ok(sheet.includes(`id="${item}"`), item)
  }
})

test('every item has one source and can be made from gathered materials', () => {
  assert.equal(outputs.size, recipes.length)
  assert.deepEqual([...sources, ...outputs.keys()].sort(), Object.keys(items).sort())
  const available = new Set(sources)
  for (const { output, inputs, count } of recipes) {
    assert.ok(Number.isSafeInteger(count) && count > 0, output)
    assert.ok(Object.keys(inputs).length, output)
    for (const n of Object.values(inputs)) assert.ok(Number.isSafeInteger(n) && n > 0, output)
  }
  let size
  do {
    size = available.size
    for (const { output, inputs } of recipes) {
      if (Object.keys(inputs).every(id => available.has(id))) available.add(output)
    }
  } while (size !== available.size)
  assert.deepEqual(available, new Set(Object.keys(items)))
})

test('one tree and one deer supply a spear, a hot meal and a strapped shield', () => {
  const pack = { logs: 3, bark: 1, hide: 1, meat: 2 }
  assert.ok(recipes.every(r => !('campfire' in r.inputs)))
  assert.deepEqual(outputs.get('cooked').inputs, { meat: 2 })
  assert.deepEqual(outputs.get('cooked').sources, ['campfire', 'hearth', 'oven', 'fireplace'])
  for (const id of ['spear', 'campfire', 'cooked', 'leather', 'straps', 'boards', 'shield']) {
    if (id === 'cooked') {
      assert.equal(pack.campfire, 1)
      delete pack.campfire
    }
    const { inputs, count } = outputs.get(id)
    for (const [input, needed] of Object.entries(inputs)) {
      assert.ok(pack[input] >= needed, `Not enough ${input} for ${id}`)
      pack[input] -= needed
    }
    pack[id] = count
  }
  assert.equal(pack.shield, 1)
  assert.equal(pack.spear, 1)
  assert.equal(pack.cooked, 2)
})

test('leather armor requires tanned hide and spun thread', () => {
  assert.equal(outputs.get('leather').station, 'tannery')
  assert.deepEqual(outputs.get('leather').inputs, { hide: 1, bark: 1 })
  assert.deepEqual(outputs.get('armor').inputs, { leather: 1, thread: 2 })
  assert.ok(outputs.get('thread').inputs.yarn && outputs.get('yarn').inputs.wool)
})

test('a trader pays more for each sellable batch than its ingredients', () => {
  const prices = JSON.parse(readFileSync(new URL('../data/market.json', import.meta.url)))
  for (const { output, inputs, count } of recipes) {
    const proceeds = prices[output].sell
    if (proceeds === undefined) continue
    const materials = Object.entries(inputs).reduce((sum, [id, n]) => sum + prices[id].sell * n, 0)
    assert.ok(proceeds * count > materials, output)
  }
})
