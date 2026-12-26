import skillGroups from '../data/skills.json' with { type: 'json' }
import { byId, element } from './dom'
import { chime } from './audio'
import { atlas } from './map'
import { market } from './market'
import type { Actor, Action, Line, State, TrainingMode } from './protocol'
import { inside, type WorldMap } from './world'
import { hasStairs } from './stairs'

const statNames = { str: 'Strength', int: 'Intelligence', dex: 'Dexterity' }

export function hud(send: (action: Action) => void, signal: AbortSignal, world: WorldMap, isGM: boolean) {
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
  const work = byId('work-progress')
  const profile = byId('profile')
  let activity: State['activity'] = null
  work.hidden = true
  function gauge(id: string, amount: number, max: number) {
    const node = byId(id)
    node.ariaValueNow = String(amount)
    node.ariaValueMax = String(max)
    node.style.setProperty('--fill', String(amount / max))
  }
  stairs.addEventListener('click', event => send({ type: 'stairs', run: event.shiftKey }), { signal })
  const { locate, follow } = atlas(world, send, isGM)
  const shop = market(send, signal, world)
  const history: string[] = []
  let draft = ''
  let hideOnCancel = false
  let index = 0
  const controls = new Map<string, { value: HTMLElement; select: HTMLSelectElement; bar?: HTMLProgressElement }>()
  byId('stats').replaceChildren()
  const skills = byId('skills')
  skills.replaceChildren()

  function updateTraining(field: string, rank: number, mode: TrainingMode, attributes?: string[]) {
    let control = controls.get(field)
    if (!control) {
      const row = element(attributes ? 'div' : 'span', field)
      if (attributes) row.title = attributes[0] + ' 75% · ' + attributes[1] + ' 25%'
      const value = element('b')
      const select = element('select')
      select.ariaLabel = field + ' advancement'
      select.title = field + ' · Raise to train, Lock to keep, Lower to free points at the cap'
      for (const label of ['Raise', 'Lock', 'Lower']) select.add(new Option(label, label.toLowerCase()))
      select.onchange = () => send({ type: 'training', field, mode: select.value as TrainingMode })
      const bar = attributes ? element('progress') : undefined
      if (bar) {
        bar.max = 100
        bar.ariaLabel = field
        row.append(bar)
      }
      row.append(value, select)
      const parent = attributes ? skills : byId('stats')
      parent.append(row)
      control = { value, select, bar }
      controls.set(field, control)
    }
    const { value, select, bar } = control
    const text = attributes ? rank.toFixed(1) : String(rank)
    if (value.textContent !== text) value.textContent = text
    if (bar && (!bar.hasAttribute('value') || bar.value !== rank)) bar.value = rank
    if (select.value !== mode) select.value = mode
  }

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
    locate(me, state.grave)
    const { vitals } = state
    gauge('health', vitals.hp, vitals.max_hp)
    gauge('stamina', state.stamina, state.max_stamina)
    profile.title = `Character (C) · Inventory (I) · Health ${vitals.hp}/${vitals.max_hp} · Stamina ${state.stamina}/${state.max_stamina}`
    profile.classList.toggle('wounded', vitals.hp <= vitals.max_hp * 0.3)
    if (state.activity !== activity) {
      activity = state.activity
      work.hidden = !activity
      if (activity) {
        const [current, total] = activity.batch ?? [1, 1]
        work.querySelector('span')!.textContent = activity.label + (total > 1 ? ' ' + current + ' of ' + total : '')
        const fraction = (state.tick - activity.start) / (activity.end - activity.start)
        const start = (current - 1 + fraction) / total
        work.querySelector('i')!.animate([{ transform: 'scaleX(' + start + ')' }, { transform: 'scaleX(' + current / total + ')' }], {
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
    const next = JSON.stringify([state.stats, state.skills, state.training])
    if (signature === next) return
    signature = next
    byId('player-name').textContent = me.name
    for (const key of ['str', 'int', 'dex'] as const) {
      const field = statNames[key]
      updateTraining(field, state.stats[key], state.training[field] ?? 'raise')
    }
    let tenths = 0
    const initial = !skills.childElementCount
    for (const [group, members] of Object.entries(skillGroups)) {
      if (initial) skills.append(element('h4', group))
      for (const [field, attributes] of Object.entries(members)) {
        const rank = state.skills[field]
        updateTraining(field, rank, state.training[field] ?? 'raise', attributes)
        tenths += Math.round(rank * 10)
      }
    }
    const { str, int, dex } = state.stats
    byId('stat-total').textContent = (str + int + dex) + ' / 225'
    byId('skill-total').textContent = (tenths / 10).toFixed(1) + ' / ' + state.skill_cap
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
    if (speaker?.kind === 'villager' && line.offers) shop.open(speaker, line.offers)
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
