import { byId, element } from './dom'
import { chime } from './audio'
import { atlas } from './map'
import { market } from './market'
import type { Actor, Action, Line, State, Stats } from './protocol'
import { inside, type WorldMap } from './world'
import { hasStairs } from './stairs'

function stats(values: Stats) {
  const names = { str: 'Strength', int: 'Intelligence', dex: 'Dexterity' }
  const result = document.createDocumentFragment()
  for (const key of ['str', 'int', 'dex'] as const) {
    const row = element('span', names[key])
    row.append(element('b', String(values[key])))
    result.append(row)
  }
  return result
}

export function hud(send: (action: Action) => void, signal: AbortSignal, world: WorldMap) {
  const input = byId<HTMLInputElement>('command')
  const composer = byId<HTMLFormElement>('composer')
  const log = byId('log')
  const journal = byId('journal')
  const visibility = byId('toggle-journal')
  const expand = byId('expand-log')
  const halls = world.objects.filter(hasStairs)
  const floor = byId('hall-floor')
  const stairs = byId('stairs')
  const stairLabel = stairs.querySelector('span')!
  const recovery = byId('return-grave')
  const work = byId('work-progress')
  const profile = byId('profile')
  let activity: State['activity'] = null
  work.hidden = true
  recovery.addEventListener('click', () => send({ type: 'recover' }), { signal })
  function gauge(id: string, amount: number, max: number) {
    const node = byId(id)
    node.ariaValueNow = String(amount)
    node.ariaValueMax = String(max)
    node.style.setProperty('--fill', String(amount / max))
  }
  stairs.addEventListener('click', event => send({ type: 'stairs', run: event.shiftKey }), { signal })
  const { locate, follow } = atlas(world, send)
  const shop = market(send, signal)
  const history: string[] = []
  let draft = ''
  let hideOnCancel = false
  let index = 0
  let signature = ''
  let alertTimer = 0
  let scrollFrame = 0
  log.replaceChildren()
  input.value = ''
  byId('alerts').replaceChildren()
  byId('world').ariaLabel = world.name
  byId('player-name').textContent = 'Entering…'

  function alert(text: string, warning = false) {
    const box = byId('alerts')
    box.textContent = text
    box.classList.toggle('warning', warning)
    window.clearTimeout(alertTimer)
    alertTimer = window.setTimeout(() => box.replaceChildren(), 3300)
  }

  function update(state: State, me: Actor) {
    locate(me)
    const { vitals } = state
    gauge('health', vitals.hp, vitals.max_hp)
    gauge('stamina', state.stamina, state.max_stamina)
    profile.title = `Character (C) · Inventory (I) · Health ${vitals.hp}/${vitals.max_hp} · Stamina ${state.stamina}/${state.max_stamina}`
    profile.classList.toggle('wounded', vitals.hp <= vitals.max_hp * 0.3)
    recovery.hidden = !state.grave
    if (state.grave) recovery.title = `Return to your cairn at ${state.grave.x}, ${state.grave.z}`
    if (state.activity !== activity) {
      activity = state.activity
      work.hidden = !activity
      if (activity) {
        work.querySelector('span')!.textContent = activity.label
        work.querySelector('i')!.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
          duration: Math.max(1, (activity.end - state.tick) * 50), fill: 'forwards',
        })
      }
    }
    const inHall = halls.find(hall => inside(hall, me))
    const upper = me.floor === 1
    const title = !inHall ? ''
      : inHall.kind === 'lodge' ? upper ? 'Guest rooms' : 'Common room'
      : inHall.kind === 'store' ? upper ? 'Stockroom' : 'General store'
      : upper ? 'Council chamber' : 'Assembly hall'
    if (floor.textContent !== title) {
      floor.textContent = title
      stairs.hidden = floor.hidden = !inHall
      stairs.classList.toggle('descending', upper)
      stairLabel.textContent = upper ? 'Downstairs' : 'Upstairs'
    }
    const next = JSON.stringify([state.stats, state.skills])
    if (signature === next) return
    signature = next
    byId('player-name').textContent = me.name
    byId('stats').replaceChildren(stats(state.stats))
    const rows = Object.entries(state.skills).map(([name, value]) => {
      const row = element('div')
      const bar = element('progress')
      bar.max = 100
      bar.value = value
      bar.ariaLabel = name
      row.append(element('span', name), bar, element('b', value.toFixed(1)))
      return row
    })
    byId('skills').replaceChildren(...rows)
  }

  function latest() {
    cancelAnimationFrame(scrollFrame)
    if (log.hidden) return
    scrollFrame = requestAnimationFrame(() => {
      log.scrollTop = log.scrollHeight
      log.classList.toggle('overflow', log.scrollTop > 0)
    })
  }
  const resize = new ResizeObserver(() => {
    if (!journal.classList.contains('expanded')) latest()
  })
  resize.observe(log)
  window.addEventListener('resize', latest, { signal })
  function toggleLog(expanded: boolean) {
    journal.classList.toggle('expanded', expanded)
    expand.ariaExpanded = String(expanded)
    expand.ariaLabel = expand.title = expanded ? 'Collapse log' : 'Expand log'
    latest()
  }

  function showJournal(visible: boolean) {
    composer.hidden = log.hidden = !visible
    visibility.ariaExpanded = String(visible)
    visibility.ariaLabel = visibility.title = visible ? 'Hide journal' : 'Show journal'
    toggleLog(false)
  }

  function compose(slash: boolean) {
    hideOnCancel = composer.hidden
    if (composer.hidden) showJournal(true)
    input.focus()
    if (slash) input.value = '/'
  }

  function write(line: Line, speaker?: Actor) {
    shop.receipt(line)
    const scroll =
      !journal.classList.contains('expanded') || log.scrollTop + log.clientHeight >= log.scrollHeight - 15
    const entry = element('p')
    entry.className = line.kind
    if (speaker?.kind === 'villager') entry.classList.add('resident')
    const name = speaker?.name ?? line.speakerName
    if (line.kind === 'global') entry.append('[Global] ')
    if (name) entry.append(element('strong', name), line.kind === 'emote' ? ' ' : ' says, ')
    entry.append(line.kind === 'say' || line.kind === 'global' ? '“' + line.text + '”' : line.text)
    if (speaker?.kind === 'villager' && /\b(trader|merchant)$/i.test(speaker.name)) {
      const trade = element('button', 'Trade')
      trade.onclick = () => shop.open(speaker)
      entry.append(trade)
      if (composer.hidden) showJournal(true)
    }
    if (line.destination) {
      const { label, x, z } = line.destination
      const visit = element('button', 'Walk to ' + label)
      visit.title = label + ' · ' + x + ', ' + z
      visit.onclick = (event) => {
        if (journal.classList.contains('expanded')) toggleLog(false)
        visit.blur()
        send({ type: 'move', x, z, run: event.shiftKey })
      }
      entry.append(visit)
    }
    log.append(entry)
    while (log.childElementCount > 150) log.firstElementChild!.remove()
    if (scroll) latest()
    if (line.kind === 'gain') {
      alert(line.text)
      chime()
    }
    if (line.kind === 'error') alert(line.text, true)
  }

  composer.onsubmit = (event) => {
    event.preventDefault()
    const text = input.value.trim()
    if (text) {
      if (history.at(-1) !== text) history.push(text)
      if (history.length > 50) history.shift()
      index = history.length
      send({ type: 'command', text })
    }
    input.value = draft = ''
    input.blur()
  }
  input.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') {
        if (hideOnCancel) showJournal(false)
        input.blur()
        input.value = draft = ''
        index = history.length
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault()
        if (index === history.length) draft = input.value
        index = Math.max(0, Math.min(history.length, index + (event.key === 'ArrowUp' ? -1 : 1)))
        input.value = history[index] ?? draft
        input.setSelectionRange(input.value.length, input.value.length)
      }
    },
    { signal }
  )

  input.addEventListener('blur', () => { hideOnCancel = false }, { signal })
  showJournal(true)
  visibility.onclick = () => showJournal(composer.hidden)
  expand.onclick = () => toggleLog(!journal.classList.contains('expanded'))

  function escape() {
    if (!journal.classList.contains('expanded')) return false
    toggleLog(false)
    return true
  }
  function recall() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    byId('recall-light').animate(
      [
        { opacity: 0.8, transform: 'scale(0.8)' },
        { opacity: 0, transform: 'scale(1.35)' },
      ],
      { duration: 750, easing: 'ease-out' }
    )
  }
  function dispose() {
    stairs.hidden = floor.hidden = true
    floor.textContent = ''
    window.clearTimeout(alertTimer)
    resize.disconnect()
    cancelAnimationFrame(scrollFrame)
  }

  return { update, shop: shop.update, write, compose, escape, recall, follow, dispose }
}
