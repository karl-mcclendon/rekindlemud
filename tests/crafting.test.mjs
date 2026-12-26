import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { items, recipes } = JSON.parse(readFileSync(new URL('../data/crafting.json', import.meta.url)))
const sources = ['logs', 'bark', 'ore', 'wool', 'wheat', 'hide', 'meat']
const outputs = new Map(recipes.map(recipe => [recipe.output, recipe]))

test('every recipe trains a listed skill and related crafts share a profession', () => {
  const groups = JSON.parse(readFileSync(new URL('../data/skills.json', import.meta.url)))
  const skills = Object.values(groups).flatMap(group => Object.keys(group))
  assert.equal(skills.length, 24)
  assert.equal(new Set(skills).size, skills.length)
  for (const { skill, output } of recipes) assert.ok(skills.includes(skill), output)
  for (const [skill, products] of Object.entries({
    Blacksmithing: ['ingot', 'sword'],
    Cooking: ['flour', 'bread', 'cooked'],
    Leatherworking: ['leather', 'hardened_leather', 'straps', 'hardened_helm'],
    Tailoring: ['yarn', 'thread', 'cloth'],
  })) {
    for (const product of products) assert.equal(outputs.get(product).skill, skill)
  }
})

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

test('finished gear shows actual stats and wear, while materials show only species and treatment', async () => {
  const { details, materialName, stats } = await import('../web/items.ts')
  const deer = { species: 'deer', hardened: true }
  assert.equal(materialName('hardened_leather', deer), 'deer hardened leather')
  assert.equal(details({ key: 'hide#bear', count: 3, material: { species: 'bear', hardened: false } }), '')
  const grades = ['Shoddy', 'Poor', 'Standard', 'Exceptional', 'Masterwork']
  for (const [item, expected] of Object.entries({
    sword: [11, 14, 18, 20, 22], shield: [4, 6, 7, 8, 8],
    leather_helm: [5, 6, 8, 9, 10], hardened_helm: [8, 10, 13, 14, 16],
  })) {
    assert.deepEqual(grades.map(grade => parseInt(stats(item, grade))), expected)
  }
  const helmet = { key: 'hardened_helm#id', count: 1, material: deer, grade: 'Exceptional', condition: { current: 2, max: 44 } }
  assert.equal(details(helmet), 'Exceptional · 14 armor · ' + items.hardened_helm.armor.strength + ' STR · Durability 2/44')
  assert.equal(stats('straps', 'Standard'), '')
})
