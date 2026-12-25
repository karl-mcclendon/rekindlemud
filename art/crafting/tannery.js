import { craftsmanship, grade, protection } from '../../web/quality.js'

const el = id => document.getElementById(id)
const station = el('station')
const rows = el('rows')
const tasks = el('tasks')
const goods = '../../web/public/goods.svg'
const recipes = [
  { name: 'Leather', doing: 'Tanning', input: 'hide', output: 'leather' },
  { name: 'Hardened Leather', doing: 'Hardening', input: 'hide', output: 'leather', hard: true, extra: 'bark', cost: 1 },
  { name: 'Leather Straps', doing: 'Cutting', input: 'leather', output: 'straps', yield: 2 },
  { name: 'Leather Vest', doing: 'Sewing', input: 'leather', output: 'armor', extra: 'thread', cost: 2 },
]
let bag, skill, extra, current, stacks, selected, job, frame

function icon(item, hard = false, species = '') {
  const picture = id => '<img alt="" src="' + goods + '#' + id + '">'
  return '<span class="icon ' + species + (hard ? ' hard' : '') + '">' + picture(item) + (hard ? picture('bark') : '') + '</span>'
}

function name(stack) {
  if (stack.item === 'straps') return 'Leather straps'
  if (!stack.species) return stack.item === 'bark' ? 'Bark' : 'Thread'
  return stack.grade + ' ' + stack.species + ' ' + (stack.item === 'armor' ? 'vest' : stack.item)
}

function label(stack) {
  const detail = stack.item === 'armor'
    ? protection({ hardened: stack.hard, quality_thirds: stack.q ?? stack.units[0] }) + ' armor'
    : stack.hard ? 'Hardened' : ''
  return name(stack) + (detail ? '<small>' + detail + '</small>' : '')
}

function add(item, species, q, hard = false) {
  const tier = item === 'straps' ? undefined : grade({ quality_thirds: q })
  let stack = item !== 'armor' && bag.find(s => s.item === item && s.species === species && s.grade === tier && s.hard === hard)
  if (!stack) {
    stack = { item, species, hard, grade:tier, units:[] }
    bag.push(stack)
  }
  stack.units.push(q)
}

function result(s) {
  const q = s.units[0]
  if (current.output === 'straps') return { item: 'straps', q:3 }
  const hard = current.hard || s.hard
  const value = craftsmanship(q, current.input === 'hide' ? 'Tanning' : 'Leatherworking', skill[current.input] / 10)
  return { item:current.output, species:s.species, hard, grade:grade({ quality_thirds: value }), q:value }
}

function limit(s) {
  const left = s.units.length
  return current.extra ? Math.min(left, Math.floor(extra[current.extra] / current.cost)) : left
}

function message(text) {
  const line = document.createElement('p')
  line.textContent = text
  const log = el('log')
  log.prepend(line)
  if (log.children.length > 4) log.lastChild.remove()
}

function fitJournal() {
  const top = station.hidden ? 0 : station.getBoundingClientRect().bottom
  const bottom = el('chat').getBoundingClientRect().top || innerHeight - 45
  el('journal').style.setProperty('--journal-height',Math.max(0,bottom - top - 18) + 'px')
}

function reset() {
  cancelAnimationFrame(frame)
  job = undefined
  skill = { hide:200, leather:100 }
  bag = []
  extra = { bark:5, thread:6 }
  for (const [species, values] of [
    ['deer',[23,24,23,22,25,24,23,24,16,18,17,35,36]],
    ['bear',[46,48]],
  ]) for (const q of values) add('hide',species,q * 3)
  for (const q of [23,24,25]) add('leather','deer',q * 3)
  for (const q of [35,36]) add('leather','deer',q * 3,true)
  add('leather','bear',132)
  el('log').replaceChildren()
  message('You open the door.')
  station.removeAttribute('style')
  openRecipe(recipes[0])
}

function openRecipe(recipe) {
  if (job) return
  station.hidden = el('bench').hidden = false
  el('inventory').hidden = el('reopen').hidden = true
  el('pack').setAttribute('aria-label','Open backpack')
  el('pack').lastElementChild.textContent = 'Backpack'
  el('title').textContent = 'Tannery'
  const same = current === recipe
  current = recipe
  stacks = bag.filter(s => s.item === current.input && s.units.length)
  selected = same && stacks.includes(selected) ? selected : stacks[0]
  rows.scrollTop = 0
  draw()
}

function item(s, count) {
  return '<div class="item">' + icon(s.item,s.hard,s.species) + '<span>' + label(s) + '</span><span class="qty">×' + count + '</span></div>'
}

function inventory() {
  if (job) return
  if (!station.hidden && !el('inventory').hidden) return openRecipe(current)
  station.hidden = el('inventory').hidden = false
  el('bench').hidden = el('reopen').hidden = true
  el('title').textContent = 'Backpack'
  el('pack').lastElementChild.textContent = 'Tannery'
  el('pack').setAttribute('aria-label','Return to tannery')
  el('inventory').innerHTML = bag.filter(s => s.units.length).map(s => item(s,s.units.length)).join('') +
    Object.entries(extra).filter(([,n]) => n).map(([id,n]) => item({item:id},n)).join('')
  fitJournal()
}

function draw() {
  for (const [i,button] of [...tasks.children].entries()) {
    button.setAttribute('aria-pressed',String(current === recipes[i]))
    button.disabled = !!job
  }
  el('pack').disabled = !!job
  const supply = el('supply')
  el('source').textContent = current.input === 'hide' ? 'Hides in pack' : 'Leather in pack'
  supply.hidden = !current.extra
  if (current.extra) {
    const count = extra[current.extra]
    const cost = current.hard ? '1 bark per hide · +10 durability' : '2 thread per vest'
    supply.innerHTML = icon(current.extra) + cost + '<span class="stock' + (count < current.cost ? ' short' : '') + '">' +
      count + ' ' + current.extra + ' in backpack</span>'
  }
  el('work').hidden = !job
  const scroll = rows.scrollTop
  rows.innerHTML = stacks.map((s,i) => {
    const n = s.units.length
    const max = limit(s)
    const to = result(s)
    const next = icon(to.item,to.hard,to.species) + '<span>' +
      (to.item === 'straps' ? '2 leather straps' : current.hard ? name(to) : label(to)) + '</span>'
    const action = (times, text, cls) => '<button data-n="' + times + '" class="' + cls + '" aria-label="' + text +
      ' · ' + name(s) + (s.hard ? ' · Hardened' : '') + '"' + (job ? ' disabled' : '') + '>' + text + '</button>'
    const actions = !max ? ''
      : job?.stack === s ? '<span class="status">' + current.doing + '…</span>'
      : action(1,'One','single') + (max > 1 ? action(max,'All','batch') : '')
    return '<div class="grid stack' + (s === selected ? ' current' : '') + '" data-row="' + i + '">' +
      item(s,n) + '<svg class="arrow" viewBox="0 0 20 12" aria-hidden="true"><path d="M1 6h17m-5-5 5 5-5 5"/></svg>' +
      '<div class="item result">' + next + '</div><div class="actions">' + actions + '</div></div>'
  }).join('') || '<p class="notice">' + (current.input === 'hide' ? 'No hides in your backpack.' : 'No leather in your backpack.') + '</p>'
  rows.scrollTop = scroll
  fitJournal()
}

function choose(stack) {
  if (job || !stack) return
  selected = stack
  for (const [i,row] of [...rows.children].entries()) row.classList.toggle('current',stacks[i] === selected)
}

function begin(s, count) {
  if (job || !s || !count || count > limit(s)) return
  choose(s)
  job = { stack:s, count, done:0, start:performance.now(), outputs:new Map() }
  draw()
  step(job.start)
}

function step(now) {
  const s = job.stack
  const duration = (24 - Math.floor(skill[current.input] / 100)) * 50
  const t = Math.min(1,(now - job.start) / duration)
  el('progress-label').textContent = current.doing + ' ' + (job.done + 1) + ' of ' + job.count
  el('progress').value = (job.done + t) / job.count
  if (t === 1) {
    const product = result(s)
    s.units.shift()
    if (!s.units.length) {
      stacks = stacks.filter(stack => stack !== s)
      selected = undefined
    }
    if (current.extra) extra[current.extra] -= current.cost
    const qty = current.yield || 1
    for (let i=0; i<qty; i++) add(product.item,product.species,product.q,product.hard)
    const key = name(product) + (product.hard && product.item === 'leather' ? ' (hardened)' : '')
    job.outputs.set(key, (job.outputs.get(key) || 0) + qty)
    const before = skill[current.input]
    skill[current.input] = Math.min(1000,before + 5 - Math.floor(before / 250))
    job.done++
    if (job.done === job.count || !limit(s)) return finish()
    job.start = now
    draw()
  }
  frame = requestAnimationFrame(step)
}

function finish(stopped = false) {
  if (!job) return
  cancelAnimationFrame(frame)
  const made = [...job.outputs].map(([name,n]) => name + ' × ' + n).join(', ')
  const note = stopped ? 'Stopped after ' + job.done + ' of ' + job.count + '. ' : ''
  message(note + (made ? made + ' added to your backpack.' : ''))
  job = undefined
  draw()
}

function closeStation() {
  finish(true)
  station.hidden = true
  el('reopen').hidden = false
  fitJournal()
}

recipes.forEach(recipe => {
  const button = document.createElement('button')
  button.innerHTML = icon(recipe.output,recipe.hard) + recipe.name
  button.onclick = () => {
    openRecipe(recipe)
    button.blur()
  }
  tasks.append(button)
})

rows.addEventListener('click',event => {
  const row = event.target.closest('[data-row]')
  if (!row) return
  const stack = stacks[Number(row.dataset.row)]
  const button = event.target.closest('button')
  if (button) begin(stack,Number(button.dataset.n))
  else choose(stack)
})
rows.addEventListener('focusin',event => choose(stacks[Number(event.target.closest('[data-row]')?.dataset.row)]))
el('pack').onclick = () => { inventory(); el('pack').blur() }
el('reset').onclick = () => { reset(); el('reset').blur() }
el('stop').onclick = () => finish(true)
el('close').onclick = el('world').onclick = closeStation
el('reopen').onclick = () => { openRecipe(current); el('reopen').blur() }
document.addEventListener('keydown',event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return
  const key = event.key.toLowerCase()
  if (event.repeat && !['arrowup','arrowdown'].includes(key)) return event.preventDefault()
  if (key === 'k') return station.hidden || !el('inventory').hidden ? openRecipe(current) : closeStation()
  if (key === 'i') return inventory()
  if (station.hidden) return
  if (key === 'escape') return job ? finish(true) : !el('inventory').hidden ? openRecipe(current) : closeStation()
  if (['w','a','s','d'].includes(key)) return closeStation()
  if (job || el('bench').hidden) return
  if (key === 'enter') {
    if (!event.shiftKey && event.target.matches('button:focus-visible')) return
    event.preventDefault()
    if (selected) begin(selected,event.shiftKey ? limit(selected) : 1)
  }
  if (key === 'arrowup' || key === 'arrowdown') {
    event.preventDefault()
    const list = stacks.filter(limit)
    if (!list.length) return
    const index = list.indexOf(selected)
    choose(list[index < 0 ? 0 : (index + (key === 'arrowup' ? -1 : 1) + list.length) % list.length])
    document.activeElement.blur()
    rows.querySelector('.current').scrollIntoView({block:'nearest'})
  }
})
const header = document.querySelector('header')
let drag
header.onpointerdown = e => {
  if (e.button || e.target.closest('button')) return
  header.setPointerCapture(e.pointerId)
  drag = { x:e.clientX - station.offsetLeft, y:e.clientY - station.offsetTop }
}
header.onpointermove = e => {
  if (!drag) return
  station.style.margin = '0'
  station.style.left = Math.max(0,Math.min(innerWidth - station.offsetWidth,e.clientX - drag.x)) + 'px'
  station.style.top = Math.max(0,Math.min(innerHeight - station.offsetHeight,e.clientY - drag.y)) + 'px'
  fitJournal()
}
header.onlostpointercapture = () => { drag = undefined }
window.addEventListener('resize', () => {
  station.removeAttribute('style')
  fitJournal()
})
new ResizeObserver(fitJournal).observe(station)
reset()
