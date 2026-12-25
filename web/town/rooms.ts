import * as T from 'three/webgpu'
import type { Tile } from '../protocol.ts'
import { footprint, threshold, type MapObject, type WorldMap } from '../world.ts'
import { heightAt } from '../elevation.ts'
import { ground, hallHeight, hasStairs } from '../stairs.ts'
import { resetSeed, Shapes } from './geometry.ts'
import { blocksInterior, type House } from './houses.ts'
import { interior } from './interiors.ts'
import { gate } from './great-hall.ts'
import { hallInterior, stairwell, trestle } from './hall-interior.ts'
import { doorHinge, doorLeaf, facade } from './village.ts'
import { clamp } from './world.ts'

function buildRoom(building: MapObject, elevation: number) {
  const { x, z, facing = 0 } = building
  const kind = building.kind as House
  const group = new T.Group()
  const outside = new T.Group()
  const levels: T.Group[] = []
  const panels: T.Group[] = []
  const obstructions: T.Group[] = []
  group.position.set(x, elevation, z)
  group.rotation.y = (facing * Math.PI) / 2
  group.add(outside)
  resetSeed(x, z, 713)
  const shell = new Shapes()
  const paint = facade(shell, kind)
  shell.finish(outside)
  const hinge = doorHinge(kind)
  for (const side of kind === 'greathall' ? [-1, 1] : [-1]) {
    const leaf = new Shapes()
    const panel = new T.Group()
    panel.position.set(-side * hinge.x, 0, hinge.z)
    if (kind === 'greathall') leaf.local(side * hinge.x, 0, -0.254, 0, () => gate(leaf, side))
    else doorLeaf(leaf, paint)
    leaf.finish(panel)
    panels.push(panel)
    group.add(panel)
  }

  let cut: T.Group | undefined
  function lower(blocking: boolean) {
    if (blocking && !cut) {
      const stone = new Shapes()
      const span = footprint(kind) - 0.35
      const edge = span / 2 - 0.11
      stone.block(0, 0.21, 0, span, 0.42, span, 0x464446)
      stone.box(0, 0.426, 0, span - 0.36, 0.03, span - 0.36, 0x171b21)
      for (let i = 0; i < 4; i++) {
        stone.local(0, 0, 0, (i * Math.PI) / 2, () => {
          stone.box(0, 0.49, edge, span, 0.14, 0.216, 0x413733)
          stone.block(edge, 0.47, edge, 0.34, 0.32, 0.34, 0x5d5854)
        })
      }
      cut = new T.Group()
      stone.finish(cut)
      group.add(cut)
    }
    if (cut) cut.visible = blocking
    outside.visible = !blocking
    for (const panel of panels) panel.visible = !blocking
  }

  let floor = -1
  function reveal(next: number) {
    if (floor >= 0) levels[floor].visible = false
    floor = next
    const show = floor >= 0
    if (show && !levels[floor]) {
      resetSeed(x, z, 811 + floor)
      const room = new Shapes()
      if (kind === 'greathall') hallInterior(room, facing, floor)
      else {
        if (hasStairs(building)) {
          const radius = (footprint(kind) - 1) / 2
          const far = facing === 1 || facing === 2 ? 1 : -1
          stairwell(room, (radius - 1) * far, floor === 1, radius + 0.14, hinge.z + 0.12)
        }
        interior(room, kind, facing, floor)
        if (kind === 'lodge' && !floor) {
          for (const x of [-2, 2]) room.local(x, ground, 0, 0, () => trestle(room, 2.8, 0.51))
        }
      }
      const level = new T.Group()
      room.finish(level)
      levels[floor] = level
      group.add(level)
    }
    outside.visible = !show
    if (show) levels[floor].visible = true
    for (const tree of obstructions) tree.visible = !show
    for (const panel of panels) {
      panel.visible = floor !== 1
      panel.scale.y = floor === 0 && facing < 2 ? (kind === 'greathall' ? 0.22 : 0.34) : 1
      panel.position.y = (1 - panel.scale.y) * 0.321
    }
  }

  return {
    building,
    group,
    panels,
    obstructions,
    reveal,
    lower,
    step: threshold(building),
    open: false,
    swing: 0,
    get floor() {
      return floor
    },
  }
}

type Room = ReturnType<typeof buildRoom>

export function rooms(map: WorldMap) {
  const width = map.terrain[0].length
  const group = new T.Group()
  const floors = new Map<number, Room>()
  const houses = new Map<number, Room>()
  let open = new Set<Room>()
  let banks = new Set<Room>()
  const moving = new Set<Room>()
  const foreground = new Set<Room>()
  const key = (x: number, z: number) => z * width + x
  const at = (x: number, z: number) => floors.get(key(Math.round(x), Math.round(z)))
  let current: Room | undefined
  let initialized = false

  function add(building: MapObject) {
    const { x, z } = building
    const room = buildRoom(building, heightAt(map, x, z))
    houses.set(key(x, z), room)
    floors.set(key(room.step.x, room.step.z), room)
    const r = (footprint(building.kind) - 3) / 2
    for (let i = z - r; i <= z + r; i++) for (let j = x - r; j <= x + r; j++) floors.set(key(j, i), room)
    group.add(room.group)
  }

  function registerObstruction(building: MapObject, tree: T.Group) {
    houses.get(key(building.x, building.z))!.obstructions.push(tree)
  }

  function sync(doors: Tile[], player: Tile, sound?: (opening: boolean) => void) {
    const next = new Set<Room>()
    for (const door of doors) {
      const room = houses.get(key(door.x, door.z))
      if (room) next.add(room)
    }
    function toggle(room: Room, opening: boolean) {
      const { x, z } = room.building
      room.open = opening
      if (!initialized || !sound) room.swing = Number(opening)
      else if (Math.hypot(player.x - x, player.z - z) < 10) sound(opening)
      moving.add(room)
    }
    for (const room of open) if (!next.has(room)) toggle(room, false)
    for (const room of next) if (!open.has(room)) toggle(room, true)
    open = next
    initialized = true
  }

  function tellers(tiles: Tile[]) {
    const next = new Set<Room>()
    for (const tile of tiles) {
      const bank = at(tile.x, tile.z)
      if (bank?.building.kind === 'bank') next.add(bank)
    }
    for (const bank of banks) if (!next.has(bank) && current !== bank) bank.reveal(-1)
    for (const bank of next) if (!banks.has(bank) && current !== bank) bank.reveal(0)
    banks = next
  }

  function update(dt: number, player: Tile, floor = 0) {
    const room = at(player.x, player.z)
    const changed = room !== current || (!!room && room.floor !== floor)
    if (changed) {
      if (current !== room) {
        if (current && !banks.has(current)) current.reveal(-1)
        for (const other of foreground) other.lower(false)
        foreground.clear()
        if (room) {
          for (const other of houses.values()) {
            if (
              other === room ||
              !blocksInterior(other.building, room.building, other.group.position.y - room.group.position.y)
            )
              continue
            other.lower(true)
            foreground.add(other)
          }
        }
      }
      current = room
      current?.reveal(floor)
    }
    const turning = moving.size > 0
    for (const entry of moving) {
      const t = (entry.swing = clamp(entry.swing + (entry.open ? 1 : -1) * dt * 4, 0, 1))
      const angle = (Math.PI / 2) * t * t * (3 - 2 * t)
      entry.panels[0].rotation.y = -angle
      if (entry.panels[1]) entry.panels[1].rotation.y = angle
      if (t === Number(entry.open)) moving.delete(entry)
    }
    return changed || turning
  }

  function height(x: number, z: number, floor = 0) {
    const room = at(x, z)
    if (!room) return heightAt(map, x, z)
    const { building, group } = room
    const distance = Math.max(Math.abs(x - building.x), Math.abs(z - building.z))
    const edge = footprint(building.kind) / 2
    if (hasStairs(building) && distance < edge - 1)
      return group.position.y + hallHeight(building, x, z, floor)
    return group.position.y + ground * clamp((edge - distance) * 1.4, 0, 1)
  }

  return {
    group,
    add,
    registerObstruction,
    tellers,
    tellerVisible: (room: MapObject) => banks.has(houses.get(key(room.x, room.z))!),
    sync,
    update,
    height,
    get current() {
      return current
    },
    isOpen: (building: MapObject) => !!houses.get(key(building.x, building.z))?.open,
    visible: (x: number, z: number, includeDoors = false) => {
      const room = at(x, z)
      return (
        !room ||
        room === current || banks.has(room) ||
        ((includeDoors || room.open) && room.step.x === Math.round(x) && room.step.z === Math.round(z))
      )
    },
  }
}
