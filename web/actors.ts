import { byId, element } from './dom'
import { impact, pickstrike, woodstrike } from './audio'
import { actorFigure } from './figures/actor'
import { wildlife } from './figures/wildlife'
import { movement } from './movement'
import type { Actor, Corpse, Goal, NextStep, Tile } from './protocol'
import type { buildTown } from './town'
import type { ActorChanges } from './visibility'

export type Town = ReturnType<typeof buildTown>
export type Point = { x: number; y: number }

function spawn(actor: Actor, self: boolean, town: Town, returning: boolean) {
  let floor = actor.floor ?? 0
  const figure = actorFigure(actor, self, town.graded ? (x, z) => town.height(x, z, floor) : undefined)
  const root = figure.root
  let appear = returning ? figure.appear : undefined
  const arrived = appear ? performance.now() * 0.001 : 0
  const label = element('div')
  const text = element('span')
  const name = element(actor.kind === 'villager' ? 'button' : 'span')
  if (name instanceof HTMLButtonElement) {
    name.type = 'button'
    name.className = 'nametag villager'
    name.dataset.actor = actor.id
    name.setAttribute('aria-label', 'Talk to ' + actor.name)
    name.append(element('span', actor.name))
  } else {
    name.className = 'nametag traveler'
    name.append(actor.name)
    name.hidden = self || !!actor.kind
  }
  text.className = 'speech'
  text.hidden = true
  label.className = 'label'
  label.append(text, name)
  label.hidden = true
  let inView = false
  root.position.set(actor.x, town.height(actor.x, actor.z, floor), actor.z)
  root.rotation.y = Math.atan2(actor.dx, actor.dz)
  town.scene.add(root)
  let expires = 0
  const travel = movement(actor)
  let target = actor
  let position = { x: 0, y: 0 }
  let exposed = false
  let distance = Infinity
  let strikeAt = -1
  let sounded = true
  const wildlife = actor.kind === 'deer' || actor.kind === 'bear' || actor.kind === 'sheep'
  function health(next: Actor) {
    if (!wildlife || !next.vitals) return
    figure.setShorn?.(!!next.vitals.shorn)
    const { hp, max_hp } = next.vitals
    name.hidden = hp >= max_hp
    name.className = 'nametag quarry'
    name.textContent = next.name + ' · ' + hp + '/' + max_hp
    name.style.setProperty('--hp', (100 * hp / max_hp) + '%')
  }
  health(actor)
  let swing: { tile: NonNullable<Actor['swing']>; start: number; struck: boolean } | undefined
  function equip(next: Actor) {
    if (!actor.kind) figure.setEquipment(!!next.axe, next.gear)
    const { swing: tile } = next
    const now = performance.now() * 0.001
    const armed = tile?.skinning || next.axe || next.gear.weapon === 'pickaxe' || next.gear.weapon === 'shears'
    if (!tile || !armed) {
      if (!armed || swing?.tile.skinning || target.gear.weapon === 'shears' || (swing && now - swing.start < 0.45)) swing = undefined
      return
    }
    if (tile.hit !== swing?.tile.hit || tile.x !== swing.tile.x || tile.z !== swing.tile.z) {
      swing = { tile, start: now, struck: false }
    }
  }
  equip(actor)

  function setInView(visible: boolean) {
    if (inView === visible) return
    inView = visible
    if (visible) byId('labels').append(label)
    else {
      exposed = false
      label.hidden = text.hidden = true
      label.remove()
    }
  }

  function arrive(next: Actor) {
    if (travel.arrive(next, performance.now() * 0.001)) swing = undefined
    if (next.axe !== target.axe || next.gear !== target.gear || next.swing !== target.swing) equip(next)
    if (next.vitals !== target.vitals) health(next)
    if (next.strike && next.strike !== target.strike) {
      strikeAt = performance.now() * 0.001
      sounded = false
    }
    target = next
  }

  function move(dt: number, time: number, reduced: boolean, fall = 0) {
    if (appear && !appear(reduced ? Infinity : time - arrived)) appear = undefined
    const pose = travel.sample(time)
    const { x, z, moving, running } = pose
    const angle = pose.angle - root.rotation.y
    root.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * Math.min(1, dt * 19)
    floor = pose.floor
    root.position.set(x, town.height(x, z, floor), z)
    const elapsed = time - (swing?.start ?? 0)
    const shearing = target.gear.weapon === 'shears'
    if (swing && !shearing && !swing.tile.skinning && elapsed >= 0.55 && !swing.struck) {
      swing.struck = true
      if (inView && elapsed < 0.9) {
        if (target.gear.weapon === 'pickaxe') pickstrike(distance)
        else {
          town.strike(swing.tile, target, time)
          woodstrike(swing.tile.hit, distance)
        }
      }
    }
    if (!shearing && elapsed >= (swing?.tile.skinning ? 2 : 0.9)) swing = undefined
    const attack = Math.max(0, time - strikeAt) / 0.38
    if (!sounded && (reduced || attack >= 0.45)) {
      sounded = true
      if (inView && attack < 1) impact(distance, actor.kind === 'bear')
    }
    const striking = !reduced && attack < 1
    figure.update(dt, time, moving, running, swing && {
      elapsed, skinning: swing.tile.skinning, diagonal: swing.tile.x !== target.x && swing.tile.z !== target.z,
    }, striking ? attack : undefined, fall)
    return moving || !!appear || !!swing || striking || Math.abs(Math.sin(angle / 2)) > 0.005
  }

  function project(time: number, center: Tile) {
    if (!inView) return
    const { x, y, z } = root.position
    position = town.project(x, y + 2.15, z)
    exposed = root.visible && (self || !town.occluded(x, y + 1, z))
    distance = Math.hypot(x - center.x, z - center.z)
    if (!text.hidden && time > expires) text.hidden = true
    label.hidden =
      !exposed ||
      (!!town.room && actor.kind === 'villager') ||
      (actor.kind !== 'villager' && name.hidden && text.hidden) ||
      position.x < 0 ||
      position.x > innerWidth ||
      position.y < 0 ||
      position.y + 26 * town.zoom > innerHeight
  }

  function speak(line: string) {
    text.textContent = line.length > 100 ? line.slice(0, 99) + '…' : line
    text.hidden = false
    expires = performance.now() * 0.001 + Math.max(4, Math.min(line.length / 12, 12))
  }

  function dispose() {
    label.remove()
    figure.dispose()
  }

  return {
    root,
    setInView,
    arrive,
    travel,
    move,
    project,
    speak,
    dispose,
    label,
    text,
    name,
    get floor() { return floor },
    get exposed() { return exposed },
    get actor() {
      return target
    },
    get position() {
      return position
    },
  }
}

type Bounds = { left: number; right: number; top: number; bottom: number }

function overlapsPanel(overlays: Bounds[], { left, right, top, bottom }: Bounds) {
  return overlays.some(rect => left < rect.right && right > rect.left && bottom > rect.top && top < rect.bottom)
}

function arrange(figures: Iterable<ReturnType<typeof spawn>>, hero: Point, zoom: number, overlays: Bounds[], hovered?: string) {
  const body = ({ x, y }: Point): Bounds => ({
    left: x - 12 * zoom,
    right: x + 12 * zoom,
    top: y + 1,
    bottom: y + 66 * zoom,
  })
  const placed = [body(hero)]
  const visible = [...figures].filter((figure) => !figure.label.hidden)
  const villagers = visible.filter((figure) => figure.actor.kind === 'villager')
  const active = villagers.find(({ actor }) => actor.id === hovered)
    ?? villagers.find(({ name }) => name.matches(':focus-visible'))
    ?? villagers.find(({ name }) => name.matches(':hover'))
  for (const { position, name } of villagers) {
    name.classList.toggle('revealed', name === active?.name)
    placed.push(body(position))
  }
  placed.sort((a, b) => b.bottom - a.bottom)
  visible.sort((a, b) => a.position.y - b.position.y)
  function place(node: HTMLElement, x: number, bottom: number, reserve = true) {
    const w = node.offsetWidth
    const h = node.offsetHeight
    const anchor = x - w / 2
    const left = Math.max(5, Math.min(innerWidth - w - 5, Math.round(anchor)))
    const right = left + w
    for (const rect of placed) {
      if (
        left < rect.right + 4 &&
        right + 4 > rect.left &&
        bottom > rect.top - 4 &&
        bottom - h < rect.bottom + 4
      ) {
        bottom = rect.top - 5
      }
    }
    const top = bottom - h
    node.style.transform = 'translate(' + left + 'px,' + top + 'px)'
    const obscured = top < 0 || overlapsPanel(overlays, { left, right, top, bottom })
    node.style.visibility = obscured ? 'hidden' : 'visible'
    if (obscured || !reserve) return
    placed.push({ left, right, top, bottom })
    placed.sort((a, b) => b.bottom - a.bottom)
  }
  for (const { name, position, actor } of visible) {
    if (!name.hidden) place(name, position.x, Math.round(position.y) - 4, actor.kind !== 'villager' || name === active?.name)
  }
  for (const { text, position } of visible) {
    if (!text.hidden) place(text, position.x, Math.round(position.y) - 4)
  }
}

export function cast(town: Town, follow: (position: Tile, angle: number, defaultGroundDiagonal: number) => void) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const figures = new Map<string, ReturnType<typeof spawn>>()
  const bodies = new Map<number, { body: Corpse; figure: ReturnType<typeof wildlife>; start?: number }>()
  const panels = [
    ...document.querySelectorAll<HTMLElement>('#journal, #alerts, #profile, #hall-floor, #show-map, #actions, #wardrobe, #work-progress'),
  ]
  let player: ReturnType<typeof spawn> | undefined
  let hovered: string | undefined
  let obstacles: Bounds[] = []

  function syncBodies(corpses: Corpse[], slain?: string[]) {
    const nearby = new Set(corpses.map(c => c.id))
    for (const [id, { figure }] of bodies) {
      if (nearby.has(id)) continue
      figure.dispose()
      bodies.delete(id)
    }
    for (const body of corpses) {
      if (bodies.has(body.id)) continue
      const { x, z, kind, animal } = body
      const figure = wildlife(kind, Number(animal.slice(1)), town.graded ? (x, z) => town.height(x, z, 0) : undefined)
      figure.setShorn(!!body.shorn)
      figure.root.position.set(x, town.height(x, z, 0), z)
      figure.root.rotation.y = Math.atan2(body.dx, body.dz)
      town.scene.add(figure.root)
      const start = !reduced.matches && slain?.includes(animal) ? performance.now() * 0.001 : undefined
      figure.update(0, 0, false, undefined, start === undefined ? 1 : 0)
      bodies.set(body.id, { body, figure, start })
    }
  }

  function corpseAt(point: Point) {
    if (town.room) return
    let nearest: Corpse | undefined
    let best = 1
    for (const { body, figure } of bodies.values()) {
      if (!figure.root.visible) continue
      const { x, y, z } = figure.root.position
      const bear = body.kind === 'bear'
      const center = town.project(x, y + (bear ? 0.52 : 0.32), z)
      const angle = figure.root.rotation.y
      const tip = town.project(x + Math.sin(angle), y + (bear ? 0.52 : 0.32), z + Math.cos(angle))
      const ax = (tip.x - center.x) / town.zoom
      const ay = (tip.y - center.y) / town.zoom
      const dx = (point.x - center.x) / town.zoom
      const dy = (point.y - center.y) / town.zoom
      const along = Math.max(bear ? -0.66 : -0.5, Math.min(1.1, (dx * ax + dy * ay) / (ax * ax + ay * ay)))
      const score = ((dx - along * ax) ** 2 + (dy - along * ay) ** 2) / (bear ? 23 : 17) ** 2
      if (score < best) {
        best = score
        nearest = body
      }
    }
    return nearest
  }

  function sync(me: string, { changed, removed }: ActorChanges, targets: ActorChanges, added?: Actor[]) {
    for (const id of removed) {
      figures.get(id)?.dispose()
      figures.delete(id)
    }
    for (const actor of changed) {
      const figure = figures.get(actor.id)
      if (figure) figure.arrive(actor)
      else {
        figures.set(actor.id, spawn(actor, actor.id === me, town, !!added?.includes(actor)))
      }
    }
    for (const id of targets.removed) figures.get(id)?.setInView(false)
    for (const { id } of targets.changed) figures.get(id)!.setInView(true)
    player = figures.get(me)
  }

  const marker = byId('action-marker')
  const progress = byId('work-progress')
  const game = byId('game')
  function markAction(goal: Goal | null, feet?: Point) {
    if (!goal || !('target' in goal)) {
      marker.hidden = true
      return
    }
    let point: Point | undefined
    let animalGround: number | undefined
    if (typeof goal.target === 'string') {
      const figure = figures.get(goal.target)
      if (figure?.exposed) {
        const { x, y, z } = figure.root.position
        point = town.project(x, y, z)
        animalGround = point.y
      }
    } else {
      point = town.actionPoint(goal.target)
      const { x, z } = goal.target
      if (point) {
        for (const { body } of bodies.values()) {
          if (body.x === x && body.z === z) {
            animalGround = point.y
            point = town.project(x, town.height(x, z, 0) + (body.kind === 'bear' ? 0.62 : 0.39), z)
            break
          }
        }
      }
    }
    marker.hidden = !point
    if (!point) return
    marker.classList.toggle('working', goal.working)
    let y = point.y + 9 * town.zoom
    const inFront = feet && Math.abs(point.x - feet.x) < 12 * town.zoom + 10
    const clearance = animalGround ?? (inFront ? point.y : undefined)
    const baseline = feet && Math.max(feet.y, clearance ?? feet.y)
    if (baseline !== undefined) {
      y = Math.min(y, baseline + 8)
    }
    marker.style.transform = 'translate(' + Math.round(point.x) + 'px,' + Math.round(y) + 'px)'
    return baseline
  }

  function draw(dt: number, time: number, hover: Tile | null, goal: Goal | null) {
    if (!player) return false
    let moving = false
    for (const figure of figures.values()) {
      if (figure.move(dt, time, reduced.matches)) moving = true
    }
    const pos = player.root.position
    town.enter(dt, pos, player.floor)
    for (const { root, actor, floor } of figures.values()) {
      root.visible = town.visible(root.position.x, root.position.z)
      if (root.visible && floor === 0 && !town.room) town.pressGrass(root.position, actor.kind, time)
    }
    for (const entry of bodies.values()) {
      const { body, figure, start } = entry
      figure.root.visible = town.visible(body.x, body.z)
      if (start === undefined) continue
      const fall = Math.min(1, Math.max(0, (time - start - 0.17) / 0.24))
      figure.update(dt, time, false, undefined, fall)
      if (fall === 1) entry.start = undefined
      moving = true
    }
    const acting = goal && 'target' in goal
    const animating = town.render(dt, time, pos, acting ? null : hover, acting ? null : goal, player.actor)
    follow(pos, player.root.rotation.y, town.defaultGroundDiagonal)
    for (const figure of figures.values()) figure.project(time, pos)
    const feet = !progress.hidden && progress.parentElement === game ? town.project(pos.x, pos.y, pos.z) : undefined
    const baseline = markAction(goal, feet)
    if (feet) {
      progress.style.left = Math.round(feet.x) + 'px'
      progress.style.top = Math.round(baseline ?? feet.y) + 'px'
    }
    obstacles = panels
      .filter((node) => node.offsetHeight > 0)
      .map((node) => node.getBoundingClientRect())
    arrange(figures.values(), player.position, town.zoom, obstacles, hovered)
    return moving || animating
  }

  function residentAt(point: Point) {
    if (town.room) return
    let nearest: Actor | undefined
    let best = 1
    for (const { actor, exposed, position } of figures.values()) {
      if (!actor.kind || !exposed) continue
      const dx = (point.x - position.x) / town.zoom
      const dy = (point.y - position.y) / town.zoom
      const score = actor.kind === 'villager'
        ? (dx / 14) ** 2 + ((dy - 36) / 34) ** 2
        : actor.kind === 'sheep' ? (dx / 23) ** 2 + ((dy - 47) / 18) ** 2
        : (dx / (actor.kind === 'bear' ? 30 : 24)) ** 2 + ((dy - 42) / 24) ** 2
      if (score < best) {
        best = score
        nearest = actor
      }
    }
    return nearest
  }

  function center() {
    if (!player) return { x: innerWidth / 2, y: innerHeight / 2 }
    const { x, y, z } = player.root.position
    return town.project(x, y + 1, z)
  }

  return {
    sync,
    plan: (next: NextStep | null) => player?.travel.plan(next, performance.now() * 0.001),
    stop: () => player?.travel.stop(performance.now() * 0.001),
    reset: () => player?.travel.reset(player.actor),
    draw,
    residentAt,
    corpseAt,
    syncBodies,
    obscured: (rect: Bounds) => overlapsPanel(obstacles, rect),
    hoverVillager(id?: string) { hovered = id },
    center,
    speak: (id: string, line: string) => figures.get(id)?.speak(line),
    dispose() {
      marker.hidden = true
      for (const { figure } of bodies.values()) figure.dispose()
      bodies.clear()
      for (const figure of figures.values()) figure.dispose()
      figures.clear()
    },
  }
}
