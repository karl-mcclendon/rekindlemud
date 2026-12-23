import * as T from 'three/webgpu'
import { uniform } from 'three/tsl'
import { heightAt } from '../elevation.ts'
import type { Tile } from '../protocol.ts'
import type { WorldMap, Ground } from '../world.ts'
import { air } from './air.ts'
import { boughs, foliage } from './boughs.ts'
import { fireLeaves } from './fire-tree.ts'
import type { FoliageMotion } from './foliage-motion.ts'
import { grass } from './grass.ts'
import { standards } from './standards.ts'

export function wind(world: T.Group, map: WorldMap, groundAt: (x: number, z: number) => Ground, motion: FoliageMotion) {
  const group = new T.Group()
  const halls = map.objects.filter(o => o.kind === 'greathall').map(o => ({ ...o, y: heightAt(map, o.x, o.z) }))
  const banners = halls.length ? standards(group, halls) : undefined
  const clock = uniform(0)
  const trees = map.objects.filter(o => o.kind === 'firetree')
  if (trees.length) {
    const leaves = boughs()
    for (const { x, z } of trees) fireLeaves(leaves, x, heightAt(map, x, z), z)
    leaves.finish(group, foliage(motion))
  }
  const plants = grass(world, map, groundAt, clock)
  const smoke = air(group, map)
  world.add(group)
  function update(time: number, player: Tile, indoors: boolean, now: number) {
    plants.update(player, now)
    group.visible = !indoors
    if (indoors) return
    clock.value = time
    banners?.(time, player)
    smoke(time, player)
  }
  function dispose() {
    plants.field.dispose()
    group.removeFromParent()
    for (const mesh of group.children) {
      if (!(mesh instanceof T.Mesh)) continue
      mesh.geometry.dispose()
      mesh.material.map?.dispose()
      mesh.material.dispose()
    }
  }
  return { update, dispose, press: plants.press }
}
