import { contains, footprint, inBounds, isSite, maxSize, minSize, objectAt, species, spawnPositions, validateMap, type Ground, type MapObject, type Rect, type Species, type WorldMap } from '../web/world'
import { cornerHeight, heightConstraints, maxHeight, minHeight, normalizeHeights } from '../web/elevation'
import type { Tile } from '../web/protocol'
import { gpuMessage, gpuRequirement } from '../web/gpu'
import { art, labels } from './art'
import { access, thin, wilderness } from './access'
import { board } from './board'
import { heightStroke, inCorners, type HeightEdit, type HeightTool } from './height'
import { heightReadout, type HeightView } from './relief'
import { arrival, blank, cornerMode, isBuilding, rectangle, resize, setJoin, stroke, type Brush, type CornerTool, type Shape } from './paint'
import type { preview } from './preview'

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const button = (id: string) => get<HTMLButtonElement>(id)
const input = (id: string) => get<HTMLInputElement>(id)
const canvas = get<HTMLCanvasElement>('board')
const scene = get<HTMLCanvasElement>('scene')
const main = document.querySelector('main')!
const dialog = document.querySelector('dialog')!
const view = board(canvas)
const undo: string[] = []
const redo: string[] = []
let map: WorldMap
let saved: string
let latest: string
let revision: string
let saving = false
type Tool = Brush | Species | 'height'
let tool: Tool = 'd'
let selected = -1
let field: 'area' | 'range' | undefined
let zones = false
let survey: ReturnType<typeof access> | undefined
let residents: Tile[] = []
let shape: Shape = 'brush'
const facing = get<HTMLSelectElement>('facing')
function actor(tool: Tool): tool is Species {
  return species.includes(tool as Species)
}
function zone(tool: Tool) {
  return actor(tool) || tool === 'spawn'
}
function brushSize(brush: Tool) {
  if (brush === 'height') return heightSize
  return isBuilding(brush) ? footprint(brush) : zone(brush) || brush === 'axe' || shape === 'rect' || shape === 'ellipse' ? 1 : size
}
let terrain: Ground = 'd'
let mode: 'auto' | 'path' | 'corners' = 'auto'
let action: CornerTool['action'] = 'join'
let size = 1
let heightSize = 9
let space = false
let heightTool: HeightTool = 'raise'
let sampling = false
let reverse = false
let settled = false
let previewSpot: Tile | undefined
let constraints: ReturnType<typeof heightConstraints> | undefined
type Drag = {
  id: number
  start: Tile
  previous: Tile
  brush?: Tool
  path: boolean
  before: string
  buildings: MapObject[]
  sculpt?: ReturnType<typeof heightStroke>
  edit?: HeightEdit
}
let drag: Drag | undefined
let model: Awaited<ReturnType<typeof preview>> | undefined
let session: { frame: HTMLIFrameElement; center: Tile; start?: Tile; timeout: number; ready: boolean } | undefined
let opening = false
let timer = 0

function notify(message: string) {
  get('notice').textContent = message
  get('notice').hidden = false
  clearTimeout(timer)
  timer = window.setTimeout(() => (get('notice').hidden = true), 3800)
}

function operation() {
  if (reverse && heightTool === 'raise') return 'lower'
  if (reverse && heightTool === 'lower') return 'raise'
  return heightTool
}

function sculpt(point: Tile) {
  return heightStroke(map, point, {
    tool: operation(), size: heightSize, shape,
    step: Math.max(0.05, Math.min(2, input('height-step').valueAsNumber || 0.25)),
    strength: parseInt(get<HTMLSelectElement>('height-strength').value) / 100,
    target: Math.max(minHeight, Math.min(maxHeight, input('height-target').valueAsNumber || 0)),
  }, constraints ??= heightConstraints(map))
}

function heightView(): HeightView {
  const point = drag?.sculpt ? drag.previous : !drag && !space && view.hover && inCorners(map, view.hover) ? view.hover : undefined
  const edit = drag?.edit ?? (point && !sampling && !settled ? sculpt(point)(point) : undefined)
  get('location').textContent = point ? heightReadout(map, point, edit) : ''
  hint(edit)
  return {
    point, edit, start: drag?.start, shape, sampling, contours: input('contours').checked,
    profile: get<HTMLCanvasElement>('profile'), row: get('profile-row'),
  }
}

function draw() {
  if (session) return
  if (model) return model.draw()
  const height = tool === 'height' ? heightView() : undefined
  const painted = height?.edit ? { ...map, heights: height.edit.heights } : map
  view.draw(painted, drag?.brush === 'erase' && tool !== 'erase' ? 1 : brushSize(drag?.brush ?? tool), {
    height,
    corner: mode === 'corners' ? { action, ground: terrain } : undefined,
    zones, selected, range: field === 'range', survey, residents,
    area: drag?.brush && zone(drag.brush) ? rectangle(drag.start, drag.previous) : undefined,
    building: isBuilding(tool) && drag?.brush !== 'erase' ? tool : undefined,
    erase: (drag?.brush ?? tool) === 'erase',
    removed: drag?.brush === 'erase'
      ? drag.buildings.filter(o => !objectAt(map, o.x, o.z)) : [],
    facing: Number(facing.value),
  })
}

function sync() {
  get('name').textContent = map.name
  get('dimensions').textContent = map.terrain[0].length + ' × ' + map.terrain.length + ' tiles'
  get('spawn').textContent = map.spawn.x + ', ' + map.spawn.z
  survey = get('access').getAttribute('aria-pressed') === 'true' ? access(map, input('clearance').checked) : undefined
  residents = survey?.residents ?? spawnPositions(map)
  get('report').hidden = !survey
  get('summary').textContent = survey?.report ?? ''
  button('thin').disabled = !survey?.isolated
  updateGroups()
  button('undo').disabled = !undo.length || !!model || !!session
  button('redo').disabled = !redo.length || !!model || !!session
  draw()
}

function record(before: string) {
  constraints = undefined
  try {
    validateMap(map)
  } catch (error) {
    map = JSON.parse(before)
    notify(error instanceof Error ? error.message : String(error))
  }
  const after = JSON.stringify(map)
  if (after !== before) {
    undo.push(before)
    if (undo.length > 64) undo.shift()
    redo.length = 0
    latest = after
    void flush()
  }
  sync()
}

function restore(from: string[], to: string[]) {
  if (drag || model || session || !from.length) return
  closePreview()
  view.leave()
  const old = map
  to.push(JSON.stringify(old))
  selected = -1
  field = 'area'
  latest = from.pop()!
  map = JSON.parse(latest)
  constraints = undefined
  void flush()
  if (map.terrain.length !== old.terrain.length || map.terrain[0].length !== old.terrain[0].length) {
    previewSpot = undefined
    view.fit(map)
  }
  sync()
}

async function flush() {
  if (saving) return
  saving = true
  const retry = button('retry')
  retry.disabled = true
  let conflict = false
  try {
    while (latest !== saved) {
      const body = latest
      const response = await fetch('/world', {
        method: 'PUT',
        body,
        headers: { 'Content-Type': 'application/json', 'If-Match': revision },
        signal: AbortSignal.timeout(10000),
      })
      if (!response.ok) {
        conflict = response.status === 409
        throw new Error(await response.text())
      }
      revision = response.headers.get('ETag')!
      saved = body
    }
    get('save-error').hidden = true
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    get('failure').textContent = 'Autosave failed. ' + reason
    retry.hidden = conflict
    get('save-error').hidden = false
  } finally {
    saving = false
    retry.disabled = false
  }
}

function setZones(show: boolean) {
  zones = show
  get('zones').setAttribute('aria-pressed', String(zones))
}

const groupName = input('spawn-name')
const count = input('spawn-count')

function updateFields() {
  const group = map.spawns?.[selected]
  button('range').disabled = !group
  button('delete-spawn').disabled = !group
  for (const part of ['area', 'range'] as const) {
    const rect = group?.[part]
    get(part).textContent = (part === 'area' ? 'Area' : 'Range') + (rect ? ' ' + rect.w + '×' + rect.h : '')
    get(part).setAttribute('aria-pressed', String(field === part))
  }
  get('spawn-help').textContent = tool === 'spawn'
    ? 'Click for one start tile or drag an arrival area. The star marks the first open tile nearest the center.'
    : !actor(tool) ? 'Choose a spawn and click or drag on the map. Select a group below to edit it.'
    : !group ? 'Click or drag a starting area. Then select Range to allow movement beyond it.'
    : field === 'range' ? 'Drag a range around the entire spawn area.'
    : field === 'area' ? 'Redraw the spawn area. Moving outside the range resets it to match.'
    : 'Select Area or Range to redraw it. Choose a species above to add another group.'
}

function updateGroups() {
  const groups = map.spawns ?? []
  if (!groups[selected]) selected = -1
  if (actor(tool) && groups[selected]) {
    groupName.value = groups[selected].name
    count.valueAsNumber = groups[selected].count
  }
  const population = groups.reduce((n, s) => n + s.count, 0)
  get('population').textContent = population + ' / 120 residents & animals'
  get('groups').replaceChildren(...groups.map((group, index) => {
    const item = document.createElement('button')
    const detail = document.createElement('small')
    detail.textContent = group.area.x + ', ' + group.area.z
    item.append(group.name + (group.count > 1 ? ' ×' + group.count : ''), detail)
    item.title = group.kind + ' · ' + group.area.w + ' × ' + group.area.h + ' tiles'
    item.setAttribute('aria-pressed', String(index === selected))
    item.onclick = () => {
      closePreview()
      view.focus(group.area, group.range)
      select(group.kind, index)
    }
    return item
  }))
  updateFields()
}

function editGroup(kind: Species, rect: Rect) {
  const current = map.spawns?.[selected]
  if (!current) {
    const groups = map.spawns ??= []
    selected = groups.length
    groups.push({ kind, name: groupName.value.trim(), count: count.valueAsNumber, area: rect, range: rect })
  } else if (field === 'range') {
    current.range = rect
  } else if (field === 'area') {
    current.area = rect
    if (!contains(current.range, rect.x, rect.z) || !contains(current.range, rect.x + rect.w - 1, rect.z + rect.h - 1))
      current.range = rect
  } else {
    const hit = map.spawns?.findIndex(s => contains(s.area, rect.x, rect.z)) ?? -1
    if (hit !== -1) select(map.spawns![hit].kind, hit)
    else notify('Select Area or Range to redraw it. Choose a species to add a new group.')
  }
}

function groupControls() {
  input('clearance').onchange = sync
  button('access').onclick = () => {
    get('access').setAttribute('aria-pressed', String(!survey))
    sync()
  }
  button('thin').onclick = () => {
    if (!survey || drag || model) return
    const before = JSON.stringify(map)
    const removed = thin(map)
    record(before)
    notify(removed ? 'Removed ' + removed + ' wilderness object' + (removed === 1 ? '' : 's') + '.' :
      'No connection possible through wilderness objects alone.')
  }
  button('zones').onclick = () => {
    setZones(!zones)
    draw()
  }
  for (const part of ['area', 'range'] as const)
    button(part).onclick = () => {
      closePreview()
      setZones(true)
      field = part
      updateFields()
      draw()
    }
  groupName.onchange = count.onchange = () => {
    const group = map.spawns?.[selected]
    if (!group) return
    closePreview()
    const before = JSON.stringify(map)
    group.name = groupName.value.trim()
    group.count = count.valueAsNumber
    record(before)
  }
  button('delete-spawn').onclick = () => {
    if (!map.spawns?.[selected]) return
    closePreview()
    const before = JSON.stringify(map)
    map.spawns.splice(selected, 1)
    if (!map.spawns.length) delete map.spawns
    select(tool)
    record(before)
  }
}

function heightHint(edit?: HeightEdit) {
  if (space || drag && !drag.brush) return 'Drag to pan · Scroll to zoom'
  if (sampling) return 'Click a corner to sample · Esc cancels'
  if (edit?.held.size) return edit.heights === map.heights
    ? 'No change · Shorelines and bridges are locked'
    : 'Land only · Shorelines and bridges stay at 0'
  if (edit?.leveled.size) return 'Level the entire foundation and entrance together'
  if (edit?.foundations.size) return 'Protected foundation · Use Level on the building'
  if (drag) return 'Release to apply · Esc cancels'
  if (heightTool === 'level') return 'Click a building to level its foundation · Alt-click samples'
  if (heightTool === 'smooth') return 'Drag to soften slopes · Alt-click samples'
  return 'Drag to ' + operation() + ' · Shift reverses · Alt-click samples'
}

function hint(edit?: HeightEdit) {
  get('hint').textContent = model
    ? 'Drag to pan · Scroll to zoom · Esc returns to Paint'
    : tool === 'height' ? heightHint(edit)
    : zone(tool) ? 'Click or drag an area · Space + drag to pan'
    : tool === 'erase' ? 'Red outlines mark whole buildings · Esc cancels a stroke'
    : tool === 'axe' ? 'Click open ground to place an axe · Right-click to erase'
    : isBuilding(tool) ? 'Click to place · R to rotate · Right-click to erase'
    : mode === 'corners'
      ? 'Hover to preview · Click to apply · Right-click to reset'
      : mode === 'path'
        ? 'Drag to connect a path · Space + drag to pan'
        : 'Drag to paint · Space + drag to pan · Scroll to zoom'
}

function showHeightTool() {
  const op = operation()
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-height]'))
    item.setAttribute('aria-pressed', String(item.dataset.height === op))
  input('height-step').parentElement!.hidden = op !== 'raise' && op !== 'lower'
  input('height-target').parentElement!.hidden = op !== 'level'
  get('height-strength').parentElement!.hidden = op !== 'smooth'
  button('height-sample').hidden = op !== 'level'
  button('height-sample').setAttribute('aria-pressed', String(sampling))
  get('current').textContent = sampling ? 'Sample' : op[0].toUpperCase() + op.slice(1)
}

function select(brush: Tool, group = -1) {
  closePreview()
  view.leave()
  get('location').textContent = ''
  settled = sampling = reverse = false
  tool = brush
  selected = group
  field = selected < 0 ? 'area' : undefined
  if (zone(tool)) setZones(true)
  if (actor(tool)) {
    count.disabled = tool === 'villager'
    count.valueAsNumber = 1
    groupName.value = { villager: 'Villager', sheep: 'Sheep', deer: 'Deer', wolf: 'Wolf', boar: 'Boar', bear: 'Bear' }[tool]
  }
  updateGroups()
  if (tool.length === 1) terrain = tool as Ground
  else mode = 'auto'
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-tool]'))
    item.setAttribute('aria-pressed', String(item.dataset.tool === tool))
  const fixed = zone(tool) || mode === 'corners' || isBuilding(tool) || tool === 'axe'
  const sculpting = tool === 'height'
  main.classList.toggle('sculpting', sculpting)
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-layer]'))
    item.setAttribute('aria-pressed', String(item.dataset.layer === (sculpting ? 'height' : 'surface')))
  get('surface-tools').hidden = sculpting
  get('height-tools').hidden = !sculpting
  get('direction').hidden = sculpting
  document.querySelector<HTMLButtonElement>('[data-tool=erase]')!.hidden = sculpting
  if (tool === 'height') showHeightTool()
  else get('current').textContent = actor(tool) ? tool[0].toUpperCase() + tool.slice(1) : tool === 'spawn' ? 'Player start' : tool === 'erase' ? 'Erase' : labels[tool]
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-shape]')) {
    item.disabled = fixed
    item.setAttribute('aria-pressed', String(item.dataset.shape === shape))
  }
  for (const item of document.querySelectorAll<HTMLButtonElement>('#sizes button')) {
    item.disabled = fixed || shape === 'rect' || shape === 'ellipse'
    item.setAttribute('aria-pressed', String(Number(item.textContent) === (sculpting ? heightSize : size)))
  }
  facing.disabled = sculpting || tool.length === 1 || zone(tool) || tool === 'erase' || tool === 'axe'
  get('spawn-options').hidden = !actor(tool)
  if (zone(tool)) get('actors').scrollIntoView({ block: 'start' })
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-mode]'))
    item.setAttribute('aria-pressed', String(item.dataset.mode === mode && tool === terrain))
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-corner]')) {
    item.setAttribute('aria-pressed', String(item.dataset.corner === action))
    if (item.dataset.corner === 'join') item.textContent = 'Join ' + labels[terrain].toLowerCase()
  }
  get('corner-tools').hidden = mode !== 'corners'
  get('corner-help').textContent = {
    join: terrain === 'w'
      ? 'Click a dot to extend water. Select the bordering land to trim a point of water.'
      : 'Choose a terrain, then click a dot to join it across that corner.',
    square: 'Click a dot to keep all four tile corners square.',
    reset: 'Click a gold marker to restore the automatic connection.',
  }[action]
  hint()
  draw()
}

function palette() {
  for (const id of Object.keys(labels) as (keyof typeof labels)[]) {
    const item = document.createElement('button')
    item.append(art(id)[0], labels[id])
    item.dataset.tool = id
    const terrain = id.length === 1
    const n = isBuilding(id) ? footprint(id) : 1
    item.title = labels[id] + (n > 1 ? ' · ' + n + ' × ' + n : '') + (id === 'axe' ? ' · Pick up in game' : !terrain || 'wm'.includes(id) ? ' · Blocks movement' : '')
    if (id === 'oldcrossing') item.title += ' · Place on a bank facing open water'
    const palette = terrain ? 'terrain' : wilderness.includes(id) || id === 'stonehead' ? 'objects'
      : n > 1 ? 'buildings' : isSite(id) || id === 'corn' ? 'sites' : 'details'
    get(palette).append(item)
  }
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-tool]'))
    item.onclick = () => {
      action = 'join'
      select(item.dataset.tool as Tool)
    }
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-layer]'))
    item.onclick = () => select(item.dataset.layer === 'height' ? 'height' : terrain)
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-height]'))
    item.onclick = () => {
      heightTool = item.dataset.height as HeightTool
      select('height')
    }
  input('height-target').min = String(minHeight)
  input('height-target').max = String(maxHeight)
  for (const field of [input('height-step'), input('height-target')])
    field.onchange = () => {
      const value = Number.isFinite(field.valueAsNumber) ? field.valueAsNumber : Number(field.defaultValue)
      field.value = Math.min(Number(field.max), Math.max(Number(field.min), value)).toFixed(2)
      draw()
    }
  input('contours').onchange = draw
  button('height-sample').onclick = () => {
    closePreview()
    sampling = !sampling
    showHeightTool()
    draw()
  }
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-mode]'))
    item.onclick = () => {
      mode = item.dataset.mode as typeof mode
      action = 'join'
      select(terrain)
    }
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-corner]'))
    item.onclick = () => {
      action = item.dataset.corner as CornerTool['action']
      select(terrain)
    }
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-go]'))
    item.onclick = () => {
      if (tool === 'height' && item.dataset.go !== 'ground-tools') select(terrain)
      get(item.dataset.go!).scrollIntoView({ block: 'start' })
    }
  for (const item of document.querySelectorAll<HTMLButtonElement>('[data-shape]'))
    item.onclick = () => {
      shape = item.dataset.shape as Shape
      select(tool)
    }
  const sizes = document.querySelectorAll<HTMLButtonElement>('#sizes button')
  for (const item of sizes)
    item.onclick = () => {
      if (tool === 'height') heightSize = Number(item.textContent)
      else size = Number(item.textContent)
      for (const option of sizes) option.setAttribute('aria-pressed', String(option === item))
      draw()
    }
}

function showMode() {
  const enabled = !!model
  main.classList.toggle('playing', !!session)
  get('notice').hidden = true
  scene.hidden = !enabled
  canvas.hidden = enabled
  main.classList.toggle('previewing', enabled)
  get('grid').hidden = enabled
  get('paint').setAttribute('aria-pressed', String(!enabled && !session))
  get('preview').setAttribute('aria-pressed', String(enabled))
  get('game').setAttribute('aria-pressed', String(!!session))
  get('location').textContent = ''
  hint()
  get('fit').title = enabled ? 'Center on spawn' : 'Fit map'
  get('fit').ariaLabel = get('fit').title
  sync()
}

function stopGame(error?: string) {
  if (!session) return
  clearTimeout(session.timeout)
  session.frame.remove()
  session = undefined
  showMode()
  button('game').focus()
  if (error) notify(error)
}

function startGame() {
  if (drag) return
  const issue = gpuRequirement()
  if (issue) return notify(issue)
  const center = session?.center ?? model?.center() ?? view.center(map, false)
  closePreview()
  if (session) {
    clearTimeout(session.timeout)
    session.frame.remove()
  }
  const frame = document.createElement('iframe')
  frame.id = 'playtest'
  frame.ariaLabel = 'Game'
  frame.src = '/play.html'
  const start = get<HTMLSelectElement>('play-from').value === 'view' ? center : undefined
  const timeout = window.setTimeout(() => stopGame('Game did not start. Check the editor server.'), 30000)
  session = { frame, center, start, timeout, ready: false }
  showMode()
  clearTimeout(timer)
  get('notice').textContent = 'Starting game…'
  get('notice').hidden = false
  get('viewport').append(frame)
}

function closePreview() {
  if (!opening && !model) return
  opening = false
  const previous = model
  model = undefined
  previous?.dispose()
  showMode()
}

async function openPreview() {
  const control = button('preview')
  if (model || drag || control.disabled) return
  const issue = gpuRequirement()
  if (issue) return notify(issue)
  stopGame()
  opening = true
  control.disabled = true
  clearTimeout(timer)
  get('notice').textContent = 'Opening 3D preview…'
  get('notice').hidden = false
  try {
    const { preview } = await import('./preview')
    if (!opening) return
    const target = map.spawns?.[selected]?.area
    const start = target ? { x: target.x + Math.floor(target.w / 2), z: target.z + Math.floor(target.h / 2) }
      : tool === 'height' && previewSpot ? previewSpot : view.center(map)
    const next = await preview(scene, structuredClone(map), start)
    if (!opening) return next.dispose()
    model = next
    showMode()
  } catch (error) {
    if (!opening) return
    closePreview()
    console.error('3D preview failed', error)
    notify(gpuMessage(error, '3D preview failed to load. Check that the editor server is running.'))
  } finally {
    opening = false
    control.disabled = false
  }
}

function zoom(factor: number, x?: number, y?: number) {
  if (model) model.zoom(factor)
  else {
    previewSpot = undefined
    view.zoom(factor, x, y)
    draw()
  }
}

function point(event: PointerEvent) {
  const previous = view.hover
  const tile = view.point(event.offsetX, event.offsetY, mode === 'corners' || tool === 'height')
  if (tool === 'height') {
    if (previous?.x !== tile.x || previous.z !== tile.z) settled = false
    if (!drag && reverse !== event.shiftKey) {
      reverse = event.shiftKey
      showHeightTool()
    }
    return tile
  }
  const inside = inBounds(map, tile.x, tile.z)
  const extent = inside && drag?.brush && (zone(drag.brush) || shape !== 'brush') ? rectangle(drag.start, tile) : undefined
  const area = extent ? '  ·  ' + extent.w + ' × ' + extent.h : ''
  const obj = inside && !drag ? objectAt(map, tile.x, tile.z) : undefined
  const axe = map.axes?.some(a => a.x === tile.x && a.z === tile.z)
  const label = obj ? ' · ' + labels[obj.kind] : axe ? ' · Axe' : ''
  get('location').textContent = inside ? 'X ' + tile.x + '   Z ' + tile.z + area + label : ''
  return tile
}

function brushAt(tile: Tile) {
  if (!drag?.brush) return
  const { start, previous, brush, before } = drag
  const edge = drag.sculpt ? 0 : 1
  tile = {
    x: Math.max(0, Math.min(tile.x, map.terrain[0].length - edge)),
    z: Math.max(0, Math.min(tile.z, map.terrain.length - edge)),
  }
  drag.previous = tile
  if (drag.sculpt) drag.edit = drag.sculpt(tile)
  if (drag.sculpt || zone(brush)) {
    draw()
    return
  }
  const freehand = shape === 'brush' && !isBuilding(brush) && brush !== 'axe'
  if (!freehand) map = JSON.parse(before)
  const scatter = wilderness.includes(brush)
  const warning = stroke(map, freehand ? previous : start, tile, brush as Brush, brush === 'erase' && tool !== 'erase' ? 1 : size, drag.path, {
    shape,
    facing: Number(facing.value),
    density: scatter ? Math.min(100, Math.max(1, input('density').valueAsNumber || 100)) : 100,
    seed: input('seed').valueAsNumber || 0,
  })
  if (warning) notify(warning)
  draw()
}

function editCorner(tile: Tile, reset: boolean) {
  const selected = reset ? 'reset' : action
  const shape = cornerMode(map.terrain, tile, { action: selected, ground: terrain })
  view.leave()
  if (!shape) {
    if (selected !== 'reset') notify('Choose a marked intersection between diagonal tiles.')
    draw()
    return
  }
  const before = JSON.stringify(map)
  setJoin(map, tile, shape)
  record(before)
}

function finish() {
  if (!drag) return
  const { before, brush, start, previous } = drag
  if (drag.edit) {
    settled = drag.edit.heights !== map.heights
    if (settled) {
      map.heights = drag.edit.heights
      normalizeHeights(map)
      previewSpot = {
        x: Math.max(0, Math.min(map.terrain[0].length - 1, previous.x - 0.5)),
        z: Math.max(0, Math.min(map.terrain.length - 1, previous.z - 0.5)),
      }
    }
  }
  if (brush && actor(brush)) editGroup(brush, rectangle(start, previous))
  if (brush === 'spawn') {
    const warning = arrival(map, rectangle(start, previous))
    if (warning) notify(warning)
  }
  drag = undefined
  canvas.style.cursor = space ? 'grab' : 'crosshair'
  scene.style.cursor = 'grab'
  record(before)
  if (brush && actor(brush) && map.spawns?.[selected] && latest !== before) {
    field = undefined
    updateFields()
  }
}

function controls() {
  for (const surface of [canvas, scene]) {
    surface.oncontextmenu = (event) => event.preventDefault()
    surface.onwheel = (event) => {
      event.preventDefault()
      if (!drag)
        zoom(Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * 0.002), event.offsetX, event.offsetY)
    }
    surface.onpointerdown = (event) => {
      if (drag || !event.isPrimary) return
      if (opening) closePreview()
      get('notice').hidden = true
      const pan = !!model || space || event.button === 1
      const height = !pan && tool === 'height'
      if (height && event.button !== 0) return
      const previous = pan ? map.spawn : point(event)
      if (!pan && !(height ? inCorners(map, previous) : inBounds(map, previous.x, previous.z))) return
      if (height && (sampling || event.altKey)) {
        input('height-target').value = cornerHeight(map, previous.x, previous.z).toFixed(2)
        heightTool = 'level'
        sampling = false
        settled = true
        showHeightTool()
        draw()
        return
      }
      if (!pan && mode === 'corners') {
        editCorner(previous, event.button === 2)
        return
      }
      surface.setPointerCapture(event.pointerId)
      drag = {
        id: event.pointerId,
        previous,
        start: previous,
        path: mode === 'path',
        before: JSON.stringify(map),
        buildings: map.objects.filter(o => isBuilding(o.kind)),
        brush: pan ? undefined : event.button === 2 ? 'erase' : tool,
        sculpt: height ? sculpt(previous) : undefined,
      }
      if (pan) surface.style.cursor = 'grabbing'
      else brushAt(previous)
    }
    surface.onpointermove = (event) => {
      if (drag && drag.id !== event.pointerId) return
      if (drag && !drag.brush) {
        if (model) model.pan(event.movementX, event.movementY)
        else {
          previewSpot = undefined
          view.leave()
          view.pan(event.movementX, event.movementY)
          draw()
        }
      } else if (!model) {
        const previous = view.hover
        const inverted = reverse
        const tile = point(event)
        if (tool === 'height' && previous?.x === tile.x && previous.z === tile.z && inverted === reverse) return
        if (drag && (drag.previous.x !== tile.x || drag.previous.z !== tile.z)) brushAt(tile)
        else draw()
      }
    }
    surface.onlostpointercapture = finish
    surface.onpointerleave = () => {
      view.leave()
      get('location').textContent = ''
      draw()
    }
  }
  window.onblur = () => {
    space = false
    reverse = false
    if (tool === 'height') showHeightTool()
    finish()
    canvas.style.cursor = 'crosshair'
  }
  window.onkeydown = (event) => {
    if (dialog.open || event.altKey || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return
    const key = event.key.toLowerCase()
    if (session) {
      if (session.ready && key === 'escape' && !event.repeat) {
        event.preventDefault()
        session.frame.contentWindow?.focus()
        session.frame.contentWindow?.postMessage({ type: 'settings' }, location.origin)
      }
      return
    }
    if (event.metaKey || event.ctrlKey) {
      if (key === 'z') button(event.shiftKey ? 'redo' : 'undo').click()
      else if (key === 'y') button('redo').click()
      else if (key !== 's') return
    } else if (key === 'shift' && tool === 'height' && !model && !drag && !event.repeat) {
      reverse = true
      settled = false
      showHeightTool()
      draw()
    } else if (key === ' ') {
      space = true
      if (!drag) canvas.style.cursor = 'grab'
      if (tool === 'height' && !drag) draw()
    } else if (key === 'g' && !model) button('grid').click()
    else if (key === 'r' && !model && !facing.disabled) {
      facing.value = String((Number(facing.value) + 1) % 4)
      draw()
    } else if (key === 'escape' && drag) {
      map = JSON.parse(drag.before)
      drag = undefined
      view.leave()
      sync()
    } else if (key === 'escape' && (opening || model)) closePreview()
    else if (key === 'escape' && sampling) {
      sampling = false
      showHeightTool()
      draw()
    }
    else return
    event.preventDefault()
  }
  window.onkeyup = (event) => {
    if (event.key === 'Shift' && reverse) {
      reverse = false
      showHeightTool()
      draw()
    }
    if (event.key === ' ') {
      space = false
      if (!drag) canvas.style.cursor = 'crosshair'
      if (tool === 'height' && !drag) draw()
    }
  }
  window.onbeforeunload = (event) => {
    if (saving || JSON.stringify(map) !== saved) event.preventDefault()
  }
  button('undo').onclick = () => restore(undo, redo)
  button('redo').onclick = () => restore(redo, undo)
  button('retry').onclick = flush
  button('grid').onclick = () => {
    get('grid').setAttribute('aria-pressed', String(view.toggleGrid()))
    draw()
  }
  button('paint').onclick = () => {
    stopGame()
    closePreview()
  }
  button('preview').onclick = openPreview
  button('game').onclick = () => session ? session.frame.focus() : startGame()
  button('restart-game').onclick = startGame
  button('stop-game').onclick = () => stopGame()
  window.addEventListener('message', (event) => {
    if (!session || event.origin !== location.origin || event.source !== session.frame.contentWindow) return
    if (event.data?.type === 'request-map') {
      session.frame.contentWindow?.postMessage({ type: 'play', session: { world: map, start: session.start } }, location.origin)
    }
    if (event.data?.type === 'stop') stopGame(event.data.error)
    if (event.data?.type === 'ready') {
      clearTimeout(session.timeout)
      session.ready = true
      get('notice').hidden = true
      session.frame.contentWindow?.focus()
    }
  })
  scene.addEventListener('gpulost', () => {
    if (!opening && !model) return
    closePreview()
    notify('WebGPU device lost. Reopen 3D preview to try again.')
  })
  window.addEventListener('pagehide', closePreview)
  window.addEventListener('pagehide', () => stopGame())
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) model?.draw()
  })
  button('fit').onclick = () => {
    if (model) model.reset()
    else {
      previewSpot = undefined
      view.fit(map)
      draw()
    }
  }
  button('in').onclick = () => zoom(1.25)
  button('out').onclick = () => zoom(0.8)
  let lastWidth = canvas.clientWidth
  let lastHeight = canvas.clientHeight
  new ResizeObserver(() => {
    if (session) return
    if (!model && (canvas.clientWidth !== lastWidth || canvas.clientHeight !== lastHeight)) {
      lastWidth = canvas.clientWidth
      lastHeight = canvas.clientHeight
      view.fit(map)
    }
    draw()
  }).observe(get('viewport'))
}

function settings() {
  get('size-limits').textContent = minSize + '–' + maxSize
  for (const id of ['width', 'height']) {
    input(id).min = String(minSize)
    input(id).max = String(maxSize)
  }
  button('settings').onclick = () => {
    closePreview()
    input('blank').checked = false
    input('title').value = map.name
    input('width').valueAsNumber = map.terrain[0].length
    input('height').valueAsNumber = map.terrain.length
    get('error').textContent = ''
    dialog.showModal()
  }
  button('cancel').onclick = () => dialog.close()
  document.querySelector('form')!.onsubmit = (event) => {
    event.preventDefault()
    const width = input('width').valueAsNumber
    const height = input('height').valueAsNumber
    const next = input('blank').checked ? blank(map, width, height) : structuredClone(map)
    next.name = input('title').value.trim()
    try {
      resize(next, width, height)
      validateMap(next)
    } catch (error) {
      get('error').textContent = String(error)
      return
    }
    const before = JSON.stringify(map)
    map = next
    previewSpot = undefined
    dialog.close()
    view.fit(map)
    record(before)
  }
}

async function start() {
  const response = await fetch('/world')
  if (!response.ok) throw new Error(await response.text())
  revision = response.headers.get('ETag')!
  map = validateMap(await response.json())
  latest = saved = JSON.stringify(map)
  main.hidden = false
  palette()
  settings()
  groupControls()
  controls()
  view.fit(map)
  select(tool)
  sync()
}

start().catch((error) => {
  get('notice').textContent = 'Cannot load map. ' + String(error)
  get('notice').hidden = false
})
