import { byId } from './dom'
import { direction, keyDirection } from './directions'
import { hasDoor, names } from './world'
import { interactions } from './interaction'
import type { Point, Town, cast } from './actors'
import type { Action } from './protocol'
import type { wardrobe } from './wardrobe'

export function controls(
  canvas: HTMLCanvasElement,
  town: Town,
  actors: ReturnType<typeof cast>,
  send: (action: Action) => void,
  pack: ReturnType<typeof wardrobe>,
  compose: (slash: boolean) => void,
  escape: () => void,
  signal: AbortSignal
) {
  const actions = interactions(town, actors, pack, send, signal)
  const keys = new Set<string>()
  const command = byId<HTMLInputElement>('command')
  const halt = byId('halt')
  const bank = byId<HTMLDialogElement>('bank')
  const travel = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'])
  const pointers = new Set<number>()
  let pointer: Point | null = null
  type Selection = ReturnType<typeof inspect>
  type Press = Selection & { time: number; repeated: boolean }
  let down: Press | null = null
  let right = false
  let lock = false
  let shift = false
  let navigating = false
  let nextStep = 0
  let wakeUntil = 0
  let pending: { selection: Selection; perform: (run: boolean) => void; timer?: number; until?: number } | undefined

  const point = (e: MouseEvent) => ({ x: e.clientX, y: e.clientY })
  const wake = () => {
    wakeUntil = performance.now() + 850
  }
  const following = () => right || lock
  const modal = () => document.querySelector('dialog[open], #game[inert]') !== null
  function cancelClick() {
    clearTimeout(pending?.timer)
    pending = undefined
  }
  signal.addEventListener('abort', cancelClick, { once: true })
  function stop(force = false) {
    cancelClick()
    actions.cancel()
    if (following()) pointer = null
    if (force || keys.size || following()) send({ type: 'stop' })
    keys.clear()
    right = lock = false
    halt.hidden = true
    down = null
    nextStep = 0
  }
  function step(time: number) {
    if (time < nextStep) return
    if (keys.size) {
      const { dx, dz } = keyDirection(keys)
      send(dx || dz ? { type: 'step', dx, dz, run: shift } : { type: 'stop' })
    } else if (following() && pointer) {
      const center = actors.center()
      const x = pointer.x - center.x
      const y = pointer.y - center.y
      const range = Math.hypot(x, y) / town.zoom
      send(range > 18 ? { type: 'step', ...direction(x, y), run: range > 105 } : { type: 'stop' })
    } else return
    nextStep = time + 92
  }
  function talk(id: string) {
    send({ type: 'command', text: 'talk ' + id })
  }
  function inspect(p: Point) {
    const resident = actors.residentAt(p)
    const villager = resident?.kind === 'villager' ? resident : undefined
    const hit = villager ? null : town.hit(p.x, p.y)
    const target = villager || hit?.stairs ? undefined : actions.target(p, hit, resident)
    return { point: p, villager, hit, target }
  }
  function matches(first: Selection, second: Selection) {
    const a = first.target
    const b = second.target
    if (second.villager || second.hit?.stairs) return false
    if (!b) {
      if (second.hit?.building) return !a && first.hit?.building === second.hit.building
      return Math.hypot(second.point.x - first.point.x, second.point.y - first.point.y) <= 16
    }
    if (!a) return false
    if (a.kind === 'self' || b.kind === 'self') return a.kind === b.kind
    if (a.kind === 'hunt' || a.kind === 'skin') return 'id' in b.tile && a.tile.id === b.tile.id && a.kind === b.kind
    return a.kind === b.kind && a.tile.x === b.tile.x && a.tile.z === b.tile.z
  }
  function click(selection: Press, run: boolean, released: number) {
    const first = pending
    cancelClick()
    if (first && (first.until === undefined || selection.repeated || selection.time <= first.until) &&
        matches(first.selection, selection)) {
      pointer = null
      return first.perform(run)
    }
    const { villager, hit, target } = selection
    if (actions.swinging && (target?.kind === 'tree' || target?.kind === 'mountain')) return
    if (villager) return talk(villager.id)
    if (target && (target.kind === 'shear' || target.kind === 'site' || target.kind === 'take' || target.kind === 'recover'))
      return actions.activate(target, run)
    if (hit?.stairs) return send({ type: 'stairs', run })
    const building = hit?.building
    let perform: (run: boolean) => void
    if (target) perform = run => actions.activate(target, run)
    else if (building && hasDoor(building.kind)) {
      const { x, z } = building
      perform = run => send({ type: 'door', x, z, open: !town.isOpen(building), run })
    } else {
      if (hit) send({ type: 'move', ...hit.tile, run })
      return
    }
    if (target?.kind === 'hunt' || target?.kind === 'skin') {
      pending = { selection, perform, until: released + 500 }
      return
    }
    const timer = window.setTimeout(() => {
      pending = undefined
      if (modal() || target?.kind === 'self' || target?.kind === 'mountain') return
      if (target?.kind === 'axe') return send({ type: 'find', ...target.tile, run })
      if (!hit) return
      if (!building) return send({ type: 'move', ...hit.tile, run })
      const open = town.isOpen(building)
      if (building === town.room && !open)
        return send({ type: 'door', x: building.x, z: building.z, open: true, run })
      const { x, z } = open && building !== town.room ? building : hit.tile
      send({ type: 'move', x, z, run })
    }, 400)
    pending = { selection, perform, timer }
  }
  function update(time: number) {
    if (modal()) {
      if (bank.open && keys.size) step(time)
      else stop()
      actors.hoverVillager()
      actions.hover(null)
      return null
    }
    step(time)
    const over = pointer && !following() && !down && !keys.size ? pointer : null
    if (actions.placing) {
      actors.hoverVillager()
      canvas.style.cursor = 'crosshair'
      return actions.preview(over)
    }
    const { villager, hit, target } = over ? inspect(over) : { villager: null, hit: null, target: undefined }
    actors.hoverVillager(villager?.id)
    const building = hit?.building
    const title = target || villager ? '' : building ? names[building.kind] : hit?.stairs ?? ''
    actions.hover(over, target, title)
    const style = following() ? 'move' : actions.dragging ? 'grabbing' : target?.kind === 'axe' ? 'grab'
      : target || villager || title ? 'pointer' : ''
    if (canvas.style.cursor !== style) canvas.style.cursor = style
    if (actions.swinging) return null
    if (target) return target.kind === 'self' ? null : target.tile
    return hit?.tile ?? null
  }

  window.addEventListener(
    'keydown',
    (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
      const key = event.key.toLowerCase()
      if (key === 'tab') {
        navigating = true
        pointer = null
      }
      if (key === 'escape') navigating = false
      if (modal() && !(bank.open && /^[wasd]$/.test(key))) return
      if (event.target === command || (key !== 'escape' && (event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement))) return
      if (pack.craftKey(event)) return event.preventDefault()
      if (key === 'enter' && event.target instanceof HTMLButtonElement &&
          (navigating || event.target.closest('#wardrobe, #show-map, .villager'))) return
      shift = event.shiftKey
      if (actions.placing && (travel.has(key) || ['escape', 'i', 'k', 'c', 'm', '/', 'enter'].includes(key))) {
        actions.cancel()
        if (key === 'escape') return event.preventDefault()
      }
      if (travel.has(key)) {
        cancelClick()
        event.preventDefault()
        if (event.repeat) return
        navigating = false
        if (following()) stop()
        pointer = null
        keys.add(key)
        nextStep = 0
        step(performance.now())
        wake()
      } else if (!event.repeat) {
        if (key === 'escape') {
          event.preventDefault()
          cancelClick()
          down = null
          if (actions.dragging) return actions.cancel()
          if (pack.escape()) return
          if (event.target instanceof HTMLElement) event.target.blur()
          if (keys.size || following()) return stop(true)
          return escape()
        }
        if (key === 'enter' || key === '/') {
          event.preventDefault()
          compose(key === '/')
        } else if (key === 'c') pack.toggle()
        else if (key === 'i') pack.inventoryKey()
        else if (key === 'k') pack.craft()
        else if (key === 'm') byId('show-map').click()
      }
    },
    { signal }
  )
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target !== canvas) {
        cancelClick()
        if (actions.placing) actions.cancel()
      }
      navigating = false
    },
    { signal }
  )
  window.addEventListener(
    'keyup',
    (event) => {
      shift = event.shiftKey
      if (keys.delete(event.key.toLowerCase()) && !keys.size) stop(true)
    },
    { signal }
  )
  window.addEventListener(
    'blur',
    () => {
      pointer = null
      pointers.clear()
      stop()
    },
    { signal }
  )
  window.addEventListener('resize', wake, { signal })
  command.addEventListener('focus', () => stop(), { signal })
  byId('labels').addEventListener(
    'click',
    (event) => {
      const button = event.target instanceof Element && event.target.closest<HTMLButtonElement>('button.villager')
      if (button && button.dataset.actor) talk(button.dataset.actor)
    },
    { signal }
  )
  canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal })
  canvas.addEventListener(
    'mousedown',
    (event) => {
      if (event.button === 2) {
        event.preventDefault()
        if (actions.placing) return actions.cancel()
        if (lock) {
          stop()
          return
        }
        stop()
        command.blur()
        pointer = point(event)
        right = true
        step(performance.now())
      } else if (event.button === 0 && right) {
        lock = true
        halt.hidden = false
        down = null
      } else if (event.button === 0 && down) {
        down.repeated = event.detail >= 2
      }
    },
    { signal }
  )
  window.addEventListener(
    'mouseup',
    (event) => {
      if (event.button !== 2 || !right) return
      if (lock) right = false
      else stop()
    },
    { signal }
  )
  window.addEventListener(
    'mousemove',
    (event) => {
      if (following()) pointer = point(event)
    },
    { signal }
  )
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      wake()
      canvas.setPointerCapture(event.pointerId)
      pointers.add(event.pointerId)
      if (pointers.size > 1) {
        down = null
        cancelClick()
        return actions.cancel()
      }
      down = event.button === 0 && !following()
        ? { ...inspect(point(event)), time: event.timeStamp, repeated: false } : null
      if (down) {
        clearTimeout(pending?.timer)
        if (!actions.placing) actions.press(down.target)
      }
    },
    { signal }
  )
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType !== 'touch' && !keys.size) pointer = point(event)
      if (down && pointers.has(event.pointerId)) {
        actions.drag(down.point, point(event))
        if (actions.dragging) cancelClick()
      }
      wake()
    },
    { signal }
  )
  canvas.addEventListener(
    'pointerleave',
    () => {
      if (!following()) pointer = null
    },
    { signal }
  )
  canvas.addEventListener(
    'pointerup',
    (event) => {
      const start = down
      down = null
      pointers.delete(event.pointerId)
      if (!start) return
      const end = point(event)
      if (actions.release(end, event.shiftKey)) return
      if (event.button !== 0 || following() || Math.hypot(end.x - start.point.x, end.y - start.point.y) >= 12)
        return cancelClick()
      if (actions.placing) return actions.placeAt(end)
      click(start, event.shiftKey, event.timeStamp)
    },
    { signal }
  )
  function cancelPointer(event: PointerEvent) {
    if (pointers.delete(event.pointerId)) stop()
  }
  canvas.addEventListener('pointercancel', cancelPointer, { signal })
  canvas.addEventListener('lostpointercapture', cancelPointer, { signal })
  halt.onclick = () => stop()
  return {
    place(p?: Point) {
      stop(true)
      actions.place(p)
      wake()
    },
    update,
    updateState: actions.updateState,
    wake,
    stop,
    active: (time: number) => !!keys.size || following() || time < wakeUntil,
  }
}
