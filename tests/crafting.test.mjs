import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { items, recipes } = JSON.parse(readFileSync(new URL('../data/crafting.json', import.meta.url)))
const sources = ['logs', 'bark', 'ore', 'wool', 'wheat', 'hide', 'meat']
const outputs = new Map(recipes.map(recipe => [recipe.output, recipe]))

test('each craft starts at zero and has a continuous training path', () => {
  for (const skill of new Set(recipes.map(r => r.skill))) {
    const path = recipes.filter(r => r.skill === skill).sort((a, b) => a.minimum - b.minimum)
    let trained = 0
    for (const { output, minimum, ceiling } of path) {
      assert.ok(Number.isInteger(minimum) && minimum >= 0 && minimum <= trained, output)
      assert.ok(Number.isInteger(ceiling) && minimum < ceiling && ceiling <= 100, output)
      trained = Math.max(trained, ceiling)
    }
  }
})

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

test('tanning makes distinct leathers and only ordinary leather yields straps', () => {
  assert.deepEqual(recipes.filter(r => r.station === 'tannery').map(r => r.output).sort(), ['hardened_leather', 'leather'])
  assert.deepEqual(outputs.get('leather').inputs, { hide: 1 })
  assert.deepEqual(outputs.get('hardened_leather').inputs, { hide: 1, bark: 1 })
  assert.deepEqual(outputs.get('straps').inputs, { leather: 1 })
  assert.equal(outputs.get('straps').count, 2)
  assert.equal(outputs.get('straps').station, 'leatherbench')
  assert.ok(outputs.get('thread').inputs.yarn && outputs.get('yarn').inputs.wool)
})

test('both sets cover nine armor slots with the correct requirements and recipe costs', () => {
  const pieces = [
    ['helm', 'head', 2, 3, 1, 2, 0], ['gorget', 'neck', 1, 2, 1, 1, 0],
    ['spaulders', 'shoulders', 2, 3, 2, 1, 2], ['cuirass', 'torso', 6, 8, 3, 2, 0],
    ['bracers', 'forearms', 1, 2, 1, 1, 0], ['gloves', 'hands', 1, 2, 1, 2, 0],
    ['cuisses', 'thighs', 3, 4, 2, 2, 2], ['greaves', 'shins', 2, 3, 2, 1, 2],
    ['boots', 'feet', 2, 3, 2, 2, 0],
  ]
  assert.equal(recipes.filter(r => r.station === 'leatherbench').length, 19)
  for (const hardened of [false, true]) {
    const material = hardened ? 'hardened_leather' : 'leather'
    for (const [name, slot, plainCost, hardCost, leather, thread, straps] of pieces) {
      const id = (hardened ? 'hardened_' : 'leather_') + name
      const recipe = outputs.get(id)
      assert.deepEqual(items[id].armor, { slot, strength: hardened ? hardCost : plainCost, hardened }, id)
      assert.equal(recipe.station, 'leatherbench', id)
      assert.equal(recipe.skill, 'Leatherworking', id)
      assert.equal(recipe.count, 1, id)
      assert.deepEqual(recipe.inputs, { [material]: leather, thread, ...(straps ? { straps } : {}) }, id)
    }
  }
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

test('every whole quality score matches the game design and uses inclusive thresholds', async () => {
  const { grade } = await import('../web/quality.js')
  const design = readFileSync(new URL('../docs/craftsmanship.md', import.meta.url), 'utf8')
  const rows = [...design.matchAll(/^\| (\d+)(?:–(\d+))?% \| (\w+) \|$/gm)]
  assert.equal(rows.length, 20)
  let next = 1
  for (const [, min, max = min, label] of rows) {
    assert.equal(Number(min), next)
    for (; next <= Number(max); next++) {
      for (let remainder = 0; remainder < 3 && 3 * next + remainder <= 600; remainder++) {
        assert.equal(grade({ quality_thirds: 3 * next + remainder }), label)
      }
    }
  }
  assert.equal(next, 201)
})

test('craftsmanship is independent of species, durability, bark and condition', async () => {
  const { craftsmanship, protection } = await import('../web/quality.js')
  const { details, materialLabel, materialName, tan, packed } = await import('../web/items.ts')
  const hide = { key: 'hide#deer', count: 2, material: { species: 'deer', original: 35, units: 28 * 6250000, quality_thirds: 240, hardened: false } }
  const bear = { key: 'hide#bear', count: 1, material: { ...hide.material, units: 40 * 6250000, species: 'bear' } }
  assert.deepEqual(packed({ inventory: { hide: 3 }, lots: { hide: [hide, bear] } }, ['hide']), [hide, bear])
  assert.equal(materialLabel(hide), 'Superior deer hide × 2')
  assert.equal(materialLabel(bear), 'Superior bear hide')
  assert.equal(details(hide), '')
  assert.equal(materialName('leather', tan(hide.material, 100, false)), 'Peerless deer leather')
  const hardened = tan(hide.material, 100, true)
  assert.equal(materialName('hardened_leather', hardened), 'Peerless deer hardened leather')
  assert.equal(protection(hardened), 14)
  assert.equal(details({ material: hardened, key: 'hardened_cuirass#1', condition: { current: 0, max: 1 } }), 'Durability 0/1 · 14 armor · 8 STR')
  for (const [skill, score] of [[0, 24], [50, 60], [90, 100], [100, 200]]) {
    const skin = craftsmanship(300, 'Skinning', skill)
    const leather = craftsmanship(skin, 'Tanning', skill)
    assert.equal(craftsmanship(leather, 'Leatherworking', skill), 3 * score)
  }
})

test('mixing requires compatible grades and enough leather for one piece', async () => {
  const { canMixGrades } = await import('../web/items.ts')
  const stack = (species, units, count, hardened = false) => ({ count, material: { species, units: units * 6250000, hardened } })
  const common = stack('deer', 25, 1)
  const fine = stack('deer', 32, 2)
  assert.equal(canMixGrades([stack('deer', 18, 6)], 3), false)
  assert.equal(canMixGrades([common, fine], 1), false)
  assert.equal(canMixGrades([common, fine], 3), true)
  assert.equal(canMixGrades([common, stack('deer', 32, 1)], 3), false)
  assert.equal(canMixGrades([common, stack('bear', 32, 2), stack('deer', 39, 2, true)], 3), false)
})

test('mixed leather preview averages the actual selected quantities before rounding', async () => {
  const { averageLeather, durability, materialName } = await import('../web/items.ts')
  const stack = (key, species, hardened, values) => {
    const preview = values.map((v, i) => [v * 6250000, key === 'common' ? 120 + i * 3 : 195])
    return { key, count: values.length, preview, material: { species, hardened, original: 35, units: preview[0][0], quality_thirds: preview[0][1] } }
  }
  const lots = [
    stack('common', 'deer', false, [25.5, 29.5, 21]),
    stack('fine', 'deer', false, [35, 33]),
    stack('bear', 'bear', false, [30]),
    stack('hard', 'deer', true, [38]),
  ]
  const piece = averageLeather(lots, { common: 2, fine: 1 }, 90)
  assert.equal(durability(piece), 30)
  assert.equal(piece.quality_thirds, 146)
  assert.equal(materialName('leather_cuirass', piece), 'Good deer leather cuirass')
  for (const mix of [{}, { common: 1, bear: 1 }, { fine: 1, hard: 1 }, { fine: 3 }, { fine: 0.5 }]) {
    assert.equal(averageLeather(lots, mix, 90), undefined)
  }
})
