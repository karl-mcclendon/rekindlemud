import './game.css'
import { gmPalette } from './gm'
import './map.css'
import './settings.css'
import { byId, settings } from './dom'
import { controls } from './input'
import { animationClock } from './frame-time'
import { frameProfile } from './frame-profile'
import { onAvatar } from './interaction'
import { banking } from './bank'
import { wardrobe } from './wardrobe'
import { buildTown } from './town'
import { createRenderer, disposeRenderer } from './gpu'
import { cast } from './actors'
import type { WebGPURenderer } from 'three/webgpu'
import { hud } from './hud'
import { chime, latch } from './audio'
import { applyFrame, type Actor, type Delta, type State, type Action, type Message } from './protocol'
import { cameraBounds, visibleActors, type ActorChanges } from './visibility'
import type { WorldMap } from './world'

const actorFields = new Set(['type', 'tick', 'base', 'added', 'removed', 'slain', 'moves', 'hands', 'effects', 'next_step'])

async function readMap(hash: string, pending: AbortSignal) {
  try {
    const signal = AbortSignal.any([pending, AbortSignal.timeout(10000)])
    for (const cache of ['force-cache', 'reload'] as const) {
      const response = await fetch('/api/maps/' + hash, { cache, signal })
      if (!response.ok) return
      const raw = await response.arrayBuffer()
      const digest = await crypto.subtle.digest('SHA-256', raw)
      const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
      if (actual !== hash) continue
      const frame: Message = JSON.parse(new TextDecoder().decode(raw))
      if (frame.type === 'world' && 'world' in frame) return { world: frame.world, hash }
    }
  } catch {
    return
  }
}

function connect(character: number, hash?: string) {
  const url = new URL('/ws', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('character', String(character))
  if (hash) url.searchParams.set('world', hash)
  return new WebSocket(url)
}

type Entry = {
  disconnected: (code: number) => void
  loading?: (name: string) => void
  ready: () => void
}

type Source = { gm: boolean } & ({ world: string | null; character: number } | { connect: () => WebSocket })

export async function start(source: Source, entry: Entry) {
  const screen = byId('game')
  screen.inert = true
  screen.hidden = false
  const canvas = byId<HTMLCanvasElement>('world')
  const pending = new AbortController()
  const lost = () => pending.abort()
  const map = 'world' in source && source.world ? readMap(source.world, pending.signal) : undefined
  const renderer = await createRenderer(canvas)
  canvas.addEventListener('gpulost', lost)
  const cached = await map
  canvas.removeEventListener('gpulost', lost)
  if (pending.signal.aborted) {
    disposeRenderer(renderer)
    return
  }
  const socket = 'connect' in source ? source.connect() : connect(source.character, cached?.hash)
  let game: ReturnType<typeof play> | undefined
  function ready() {
    screen.inert = false
    entry.ready()
  }
  function failed(error: unknown) {
    console.error(error)
    dispose()
    entry.disconnected(4000)
  }
  socket.onmessage = (event) => {
    try {
      const message: Message = JSON.parse(event.data)
      if (message.type !== 'world') return game?.receive(message)
      const world = 'world' in message ? message.world : cached?.world
      if (!world) throw new Error('Missing cached world')
      entry.loading?.(world.name)
      game = play(socket, renderer, world, ready, failed, source.gm)
    } catch (error) {
      failed(error)
    }
  }
  socket.onclose = (event) => {
    dispose()
    entry.disconnected(event.code)
  }
  function dispose() {
    if (!socket.onmessage) return
    socket.onmessage = socket.onclose = null
    socket.close()
    if (game) game.dispose()
    else disposeRenderer(renderer)
    game = undefined
  }
  return { dispose }
}

function play(
  socket: WebSocket, renderer: WebGPURenderer, world: WorldMap,
  ready: () => void, failed: (error: unknown) => void, isGM: boolean,
) {
  const canvas = renderer.domElement
  const town = buildTown(renderer, world)
  const events = new AbortController()
  const ui = hud(send, events.signal, world, isGM)
  const bank = banking(send, events.signal)
  const actors = cast(town, ui.follow)
  const pack = wardrobe(send, events.signal, point => onAvatar(actors, town, point), ui.escape, world,
    point => input.place(point))
  const input = controls(canvas, town, actors, send, pack, ui.compose, escape, events.signal)
  const rendered = new Map<string, Actor>()
  const visible = new Map<string, Actor>()
  let state: State | undefined
  const palette = isGM ? gmPalette(send, () => state, events.signal) : undefined
  let width = 0
  let height = 0
  let resizeTimer = 0
  let frame = 0
  const animationTime = animationClock()
  let moving = false
  let profile: ReturnType<typeof frameProfile> | undefined
  document.addEventListener('visibilitychange', () => profile?.pause(), { signal: events.signal })

  function performanceCommand(text: string) {
    switch (text.toLowerCase().replace(/\s+/g, ' ')) {
      case '/perf start':
        if (profile) return 'Already recording. Use /perf save or /perf stop.'
        profile = frameProfile(renderer, town.camera.position)
        return 'Recording frames locally. Use /perf for stats or /perf save to download.'
      case '/perf':
        return profile?.summary() ?? 'Use /perf start to record frames locally.'
      case '/perf save':
        if (!profile) return 'Use /perf start before saving.'
        profile.save()
        return 'Requested frame download. Recording continues.'
      case '/perf stop':
        profile = undefined
        return 'Recording stopped. Local samples cleared.'
      default:
        return 'Use /perf, /perf start, /perf save or /perf stop.'
    }
  }

  function send(action: Action) {
    if (action.type === 'command' && /^\/perf(?:\s|$)/i.test(action.text)) {
      ui.write({ type: 'line', kind: 'system', text: performanceCommand(action.text) })
      return
    }
    if (!state || socket.readyState !== WebSocket.OPEN) return
    if (resizeTimer) reportViewport()
    if (action.type === 'stop') actors.stop()
    if (action.type === 'move' || action.type === 'teleport' || action.type === 'door' || action.type === 'stairs' ||
        action.type === 'attack' || action.type === 'skin' || action.type === 'shear' || action.type === 'gather' ||
        action.type === 'craft' || action.type === 'station' ||
        action.type === 'recover' || action.type === 'take' || action.type === 'place' ||
        action.type === 'pickup' || action.type === 'chop' || action.type === 'find' ||
        (action.type === 'command' && /^\/?(recall|rec|talk|open|close|door|stairs|up|down|find axe|pickup|take|get|chop|hunt|attack|craft|place)\b/i.test(action.text)))
      input.stop()
    input.wake()
    socket.send(JSON.stringify(action))
  }

  function escape() {
    if (ui.escape()) return
    if (state?.goal || state?.activity || state?.hunting || state?.actors.get(state.me)?.swing) return input.stop(true)
    settings.showModal()
  }

  function reportViewport() {
    window.clearTimeout(resizeTimer)
    resizeTimer = 0
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ type: 'viewport', width, height } satisfies Action))
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h || (w === width && h === height)) return false
    const initial = !width
    width = w
    height = h
    if (initial) reportViewport()
    else resizeTimer ||= window.setTimeout(reportViewport, 50)
    return true
  }

  function sync(current: State, me: Actor, update?: ActorChanges, delta?: Delta) {
    const inScene = cameraBounds(world, me, width, height, 'render')
    const inView = cameraBounds(world, me, width, height)
    const models = visibleActors(rendered, current.actors, inScene, update)
    const targets = visibleActors(visible, rendered, inView, update ? models : undefined)
    const targetsChanged = targets.changed.length || targets.removed.length
    if (!update || delta?.corpses) {
      actors.syncBodies(current.corpses.filter(inScene), delta?.slain)
      input.wake()
    }
    if (models.changed.length || models.removed.length || targetsChanged) {
      actors.sync(current.me, models, targets, delta?.added)
      input.wake()
    }
    if (!targetsChanged && delta && Object.keys(delta).every(key => actorFields.has(key))) return
    const view = { ...current, actors: visible, campfires: current.campfires.filter(inView), corpses: current.corpses.filter(inView) }
    input.updateState(view, me, inView)
    pack.update(view, me)
    ui.shop(view, me)
  }

  const observer = new ResizeObserver(() => {
    if (state && resize()) sync(state, state.actors.get(state.me)!)
  })
  observer.observe(canvas)

  async function prepare(time: number) {
    if (document.hidden || !state || !canvas.clientWidth || !canvas.clientHeight) {
      frame = requestAnimationFrame(prepare)
      return
    }
    try {
      actors.draw(0, time * 0.001, null, state.goal)
      await town.warmup(events.signal)
      if (events.signal.aborted || socket.readyState !== WebSocket.OPEN) return
      frame = requestAnimationFrame(render)
      ready()
    } catch (error) {
      if (!events.signal.aborted) failed(error)
    }
  }

  function render(time: number) {
    frame = requestAnimationFrame(render)
    if (document.hidden || !state) return
    const active = moving || input.active(time)
    const sample = animationTime(time, active)
    profile?.callback(time, !!sample)
    if (!sample) return
    const cursor = input.update(time)
    moving = actors.draw(sample.dt, sample.time, cursor, state.goal)
    profile?.record(active)
  }

  function receive(message: Exclude<Message, { type: 'world' }>) {
    if (message.type === 'tellers') {
      town.tellers(message.visible)
      return input.wake()
    }
    if (message.type === 'bank') return bank.receive(message.box, message.error)
    if (message.type === 'targets') return palette?.targets(message.targets)
    if (message.type === 'station') return pack.craft(message.at)
    if (message.type !== 'line') {
      const previous = state?.actors.get(state.me)
      const cutters = state && message.type === 'delta' && message.stumps
        ? [...visible.values()].filter(actor => actor.swing?.hit === 3) : undefined
      const update = applyFrame(state, message)
      if (!update) return socket.close(4002, 'Invalid state baseline')
      state = update.state
      if (message.type === 'state' || message.inventory || message.lots || message.coins !== undefined) bank.update(state)
      const me = state.actors.get(state.me)
      if (!me) return socket.close(4002, 'Missing player')
      const continuous = previous && Math.abs(previous.x - me.x) <= 1 && Math.abs(previous.z - me.z) <= 1 &&
        (previous.floor ?? 0) === (me.floor ?? 0)
      if (message.type === 'state' || message.doors) town.doors(state.doors ?? [], me, continuous ? latch : undefined)
      if (message.type === 'state' || message.axes || message.stumps) {
        const animate = continuous ? cameraBounds(world, me, width, height, 'render') : undefined
        town.harvest(state.axes, state.stumps, animate, cutters)
      }
      if (message.type === 'state' || message.drops || message.grave !== undefined) town.loot(state.drops, state.grave)
      if (message.type === 'state' || message.campfires) town.campfires(state.campfires)
      if (message.type === 'state' || message.depleted) town.depletion(state.depleted)
      if (message.type === 'state') {
        resize()
        sync(state, me)
        actors.reset()
      } else {
        const moved = previous?.x !== me.x || previous.z !== me.z || previous.floor !== me.floor
        sync(state, me, moved ? undefined : update, message)
        if (moved && me.step_ms === 0) town.snapCamera()
      }
      if (message.next_step !== undefined) {
        actors.plan(message.next_step)
        input.wake()
      }
      if (me !== previous || message.type === 'state' || message.inventory || message.lots || message.worn || message.stats || message.skills || message.training ||
          message.vitals || message.stamina !== undefined || message.activity !== undefined || message.grave !== undefined || message.hunting !== undefined) {
        ui.update(state, me)
        input.wake()
      }
      return
    }
    const actor = message.speaker ? visible.get(message.speaker) : undefined
    ui.write(message, actor)
    if (actor && message.kind === 'say' && !message.offers) actors.speak(actor.id, message.text)
    if (message.sound === 'recall') {
      actors.reset()
      town.snapCamera()
      chime()
      ui.recall()
    }
  }

  frame = requestAnimationFrame(prepare)
  return {
    receive,
    dispose() {
      window.clearTimeout(resizeTimer)
      observer.disconnect()
      events.abort()
      cancelAnimationFrame(frame)
      ui.dispose()
      actors.dispose()
      town.dispose()
    },
  }
}
