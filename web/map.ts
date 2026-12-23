import { draw } from './chart'
import { minimap } from './minimap'
import { byId, element, icon, toggle } from './dom'
import { doorway, hasFront, huntingGrounds, inBounds, isSite, names, objectCells, open, type Kind, type WorldMap } from './world'
import { indoorStations } from './stations'
import type { Action, Tile } from './protocol'

type Place = Tile & { kind: Kind | 'deer' | 'bear' | 'sheep'; label: string; goal: Tile }

function townView(places: Tile[], width: number, height: number) {
  if (!places.length) return { scale: 1, left: 0, top: 0 }
  const x = places.map((p) => p.x + 0.5)
  const z = places.map((p) => p.z + 0.5)
  const span = (axis: number[]) => Math.max(...axis) - Math.min(...axis) + 16
  const scale = Math.min(width / span(x), height / span(z), 4)
  const offset = (axis: number[], size: number) => {
    const center = (Math.max(...axis) + Math.min(...axis)) / 2
    return Math.max(0, Math.min(scale - 1, center * scale / size - 0.5))
  }
  return { scale, left: offset(x, width), top: offset(z, height) }
}

export function atlas(world: WorldMap, send: (action: Action) => void, isGM: boolean) {
  const map = byId<HTMLDialogElement>('atlas')
  const chart = byId<HTMLCanvasElement>('chart')
  const frame = byId('map-frame')
  const view = byId('map-view')
  const zoom = byId('map-zoom')
  const teleport = byId('teleport')
  const here = byId('map-here')
  const player = byId('map-player')
  const cairn = byId('map-grave')
  const cursor = byId('map-cursor')
  const hint = byId('map-hint')
  const pins = byId('map-pins')
  const destinations = byId('destinations')
  const width = world.terrain[0].length
  const height = world.terrain.length
  const occupied = objectCells(world)
  const clearTile = ({ x, z }: Tile) => open(world, x, z, occupied)
  const layers = new Map<string, Place[]>()
  function include(layer: string, place: Place) {
    if (!layers.has(layer)) layers.set(layer, [])
    layers.get(layer)!.push(place)
  }
  for (const obj of world.objects) {
    const { x, z, kind } = obj
    if (hasFront(kind) && kind !== 'cabin') {
      const goal = doorway(obj)
      if (!clearTile(goal)) continue
      include('Landmarks', { x, z, kind, label: names[kind], goal })
      const seen = new Set<Kind>()
      for (const site of indoorStations(obj)) {
        if (seen.has(site.kind)) continue
        seen.add(site.kind)
        include('Workshops', { x: site.x, z: site.z, kind: site.kind, label: names[site.kind], goal })
      }
    } else if (isSite(kind)) {
      const goal = [{x,z:z+1},{x:x+1,z},{x:x-1,z},{x,z:z-1}].find(clearTile)
      const resources = kind === 'wheat'
      if (goal) include(resources ? 'Resources' : 'Workshops', {x,z,kind,label:names[kind],goal})
    }
  }
  for (const kind of ['sheep', 'deer', 'bear'] as const) {
    const label = kind === 'sheep' ? 'Sheep' : kind === 'deer' ? 'Deer herd' : 'Bear territory'
    for (const goal of huntingGrounds(world, kind)) include('Resources', { ...goal, kind, label, goal })
  }
  const town = townView([...(layers.get('Landmarks') ?? []), ...(layers.get('Workshops') ?? [])], width, height)
  const markers: Place[] = []
  const listed = new Map<Place['kind'], HTMLElement[]>()
  const coordinates = new Map<Place['kind'], HTMLElement>()
  let places: Place[] = []
  let active: HTMLElement[] | undefined
  let current = world.spawn
  let grave: Tile | null | undefined
  let target = current
  let focused = false
  let teleporting = false

  function travelLabel() {
    return teleporting ? 'Teleport to ' : 'Walk to '
  }

  function setTeleport(value: boolean) {
    teleporting = value
    teleport.ariaPressed = String(value)
    for (const [kind, [, button]] of listed) {
      button.ariaLabel = travelLabel() + nearest(kind).label
    }
    reset()
  }

  function place(marker: HTMLElement, { x, z }: Tile) {
    marker.style.left = ((x + 0.5) * 100) / width + '%'
    marker.style.top = ((z + 0.5) * 100) / height + '%'
  }

  function point(event: MouseEvent) {
    const bounds = chart.getBoundingClientRect()
    const x = event.clientX - bounds.left
    const y = event.clientY - bounds.top
    if (layer.value !== 'Landmarks') {
      let closest: Place | undefined
      let distance = Math.min(11, 3 * bounds.width / width)
      for (const site of markers) {
        const dx = x - (site.x + 0.5) * bounds.width / width
        const dy = y - (site.z + 0.5) * bounds.height / height
        const d = Math.max(Math.abs(dx), Math.abs(dy))
        if (d < distance) {
          distance = d
          closest = site
        }
      }
      if (closest) return closest
    }
    return {
      x: Math.floor(x * width / bounds.width),
      z: Math.floor(y * height / bounds.height),
    }
  }

  function select(kind?: Place['kind']) {
    const next = kind && listed.get(kind)
    if (next === active) return
    active?.forEach((node) => node.classList.remove('active'))
    active = next
    active?.forEach((node) => node.classList.add('active'))
  }

  function nearest(kind: Place['kind']) {
    const distance = (tile: Tile) => Math.max(Math.abs(tile.x - current.x), Math.abs(tile.z - current.z))
    return places.filter((p) => p.kind === kind).reduce((a, b) =>
      distance(a.goal) <= distance(b.goal) ? a : b
    )
  }

  function updateCoordinates() {
    for (const [kind, label] of coordinates) {
      const { x, z } = nearest(kind).goal
      label.textContent = x + ', ' + z
    }
  }

  function highlight(tile: Tile) {
    if (!inBounds(world, tile.x, tile.z)) return
    target = tile
    const obj = occupied.get(tile.z * width + tile.x)
    const building = obj && hasFront(obj.kind) ? obj : null
    const site = places.find(p => p.x === tile.x && p.z === tile.z)
    const { x, z } = site ? site.goal : building ? doorway(building) : tile
    const clear = clearTile({ x, z })
    place(cursor, clear ? { x, z } : tile)
    cursor.hidden = false
    cursor.classList.toggle('blocked', !clear)
    chart.style.cursor = clear ? building || site ? 'pointer' : 'crosshair' : 'not-allowed'
    const label = site ? site.label + ' · ' : building ? names[building.kind] + ' · ' : ''
    hint.textContent = label + (clear ? travelLabel() : 'Blocked at ') + x + ', ' + z
    select(site?.kind ?? building?.kind)
    return clear ? { x, z } : undefined
  }

  function travel(tile: Tile, run: boolean) {
    const goal = highlight(tile)
    if (!goal) return
    map.close()
    send(teleporting ? { type: 'teleport', ...goal } : { type: 'move', ...goal, run })
  }

  function reset() {
    cursor.hidden = true
    select()
    hint.textContent = teleporting ? 'Select a destination to teleport.' : grave ? cairn.title : ''
  }

  function focusTown(value: boolean) {
    focused = value
    zoom.textContent = value ? 'World view' : 'Town view'
    frame.classList.toggle('focused', value)
    view.style.width = (value ? town.scale * 100 : 100) + '%'
    view.style.left = (value ? -town.left * 100 : 0) + '%'
    view.style.top = (value ? -town.top * 100 : 0) + '%'
    reset()
  }

  function pinPlace(obj: Place) {
    const { kind } = obj
    if (layer.value === 'Resources' && markers.some(other => other.kind === kind &&
      Math.max(Math.abs(other.x - obj.x), Math.abs(other.z - obj.z)) < 7)) return
    markers.push(obj)
    const pin = element('i')
    pin.dataset.site = kind
    const symbol = kind === 'joinery' ? 'sawbench' : kind === 'weavery' ? 'loom' : kind === 'tanyard' ? 'tannery' : kind
    pin.append(icon('pin-' + symbol))
    place(pin, obj)
    pins.append(pin)
    const existing = listed.get(kind)
    if (existing) {
      existing.push(pin)
      return
    }
    const button = element('button')
    const location = element('small')
    coordinates.set(kind, location)
    button.append(icon('pin-' + symbol), obj.label, location)
    button.ariaLabel = travelLabel() + obj.label
    listed.set(kind, [pin, button])
    button.onpointerenter = button.onfocus = () => highlight(nearest(kind))
    button.onpointerleave = button.onblur = reset
    button.onclick = (event) => travel(nearest(kind), event.shiftKey)
    destinations.append(button)
  }

  const layer = byId<HTMLSelectElement>('map-layer')
  layer.replaceChildren(...['Landmarks', 'Workshops', 'Resources'].filter(key => layers.has(key)).map(key => new Option(key, key)))
  function changeLayer() {
    reset()
    if (layer.value === 'Resources') focusTown(false)
    if (!grave && layer.value === 'Workshops' && town.scale >= 1.3) focusTown(true)
    pins.replaceChildren()
    markers.length = 0
    destinations.replaceChildren()
    coordinates.clear()
    listed.clear()
    places = layers.get(layer.value) ?? []
    places.sort((a, b) => a.label.localeCompare(b.label)).forEach(pinPlace)
    updateCoordinates()
  }
  layer.hidden = layers.size < 2
  const directoryTitle = byId('directory-title')
  directoryTitle.hidden = !layer.hidden
  directoryTitle.textContent = layer.value || 'Landmarks'
  layer.onchange = changeLayer
  changeLayer()

  byId('directory').hidden = !listed.size
  map.classList.toggle('village', !!listed.size)
  frame.classList.toggle('large', Math.max(width, height) >= 64)
  zoom.hidden = !listed.size || town.scale < 1.3
  zoom.onclick = () => focusTown(!focused)
  byId('map-title').textContent = world.name
  frame.style.setProperty('--ratio', String(width / height))
  frame.style.setProperty('--tile', 100 / width + 'cqw')
  frame.style.setProperty('--column', 100 / width + '%')
  frame.style.setProperty('--row', 100 / height + '%')
  place(byId('map-start'), world.spawn)
  draw(chart, world)
  const { follow, markGrave } = minimap(chart, world, () => {
    setTeleport(false)
    focusTown(!grave && layer.value === 'Workshops' && town.scale >= 1.3)
    updateCoordinates()
    toggle(map)
  })
  cairn.onpointerenter = cairn.onfocus = () => {
    reset()
    hint.textContent = cairn.title
  }
  cairn.onpointerleave = cairn.onblur = reset
  cairn.onclick = () => {
    map.close()
    send({ type: 'recover' })
  }
  teleport.hidden = !isGM
  teleport.onclick = () => {
    setTeleport(!teleporting)
    chart.focus({ preventScroll: true })
  }
  byId('recall').onclick = () => {
    map.close()
    send({ type: 'command', text: 'recall' })
  }
  chart.onpointermove = chart.onpointerdown = (event) => highlight(point(event))
  chart.onpointerleave = reset
  chart.onclick = (event) => travel(target, event.shiftKey)
  chart.onkeydown = (event) => {
    const { x, z } = cursor.hidden ? current : target
    if (event.key === 'ArrowUp') highlight({ x, z: z - 1 })
    else if (event.key === 'ArrowDown') highlight({ x, z: z + 1 })
    else if (event.key === 'ArrowLeft') highlight({ x: x - 1, z })
    else if (event.key === 'ArrowRight') highlight({ x: x + 1, z })
    else if (event.key === 'Enter' || event.key === ' ') travel({ x, z }, event.shiftKey)
    else return
    event.preventDefault()
  }
  function locate(tile: Tile, location: Tile | null) {
    current = tile
    if (grave !== location) {
      grave = location
      markGrave(grave)
      cairn.hidden = !grave
      if (grave) {
        cairn.style.setProperty('--x', String(grave.x + 0.5))
        cairn.style.setProperty('--z', String(grave.z + 0.5))
        cairn.classList.toggle('below', grave.z < height * .15)
        cairn.title = `Your cairn · Recover at ${grave.x}, ${grave.z}`
        if (focused) focusTown(false)
      }
      reset()
    }
    if (map.open) updateCoordinates()
    place(player, tile)
    here.textContent = 'You · ' + tile.x + ', ' + tile.z
  }
  return { locate, follow }
}
