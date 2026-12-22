import { Matrix4 } from 'three/webgpu'
import { maxHeight, minHeight } from '../elevation.ts'
import type { Tile } from '../protocol.ts'
import type { Section } from './geometry.ts'

export type RegisterResource = (tile: Tile, section: Section) => void

function harvest({ instances, surface, start, end }: Section) {
  const matrices = instances.map(({ mesh, index }) => {
    const matrix = new Matrix4()
    mesh.getMatrixAt(index, matrix)
    return matrix
  })
  const position = surface?.geometry.attributes.position
  const vertices = position?.array.slice(start, end)
  const depth = maxHeight - minHeight + 2
  const lower = new Matrix4().makeTranslation(0, -depth, 0)
  const hidden = new Matrix4()

  function show(visible: boolean) {
    instances.forEach(({ mesh, index }, i) => {
      mesh.setMatrixAt(index, visible ? matrices[i] : hidden.multiplyMatrices(lower, matrices[i]))
    })
    if (position && vertices && surface) {
      if (visible) position.array.set(vertices, start)
      else for (let i = start + 1; i < end; i += 3) position.array[i] -= depth
      position.needsUpdate = true
      surface.geometry.boundingBox = surface.geometry.boundingSphere = null
    }
  }
  show(false)
  return () => show(true)
}

export function resources(width: number) {
  const key = (t: Tile) => t.x + width * t.z
  const sites = new Map<number, Section>()
  const depleted = new Map<number, () => void>()

  function register(tile: Tile, section: Section) {
    sites.set(key(tile), section)
  }

  function sync(tiles: Tile[]) {
    const spent = new Set(tiles.map(key))
    for (const [id, restore] of depleted) {
      if (spent.has(id)) continue
      restore()
      depleted.delete(id)
    }
    for (const id of spent) {
      const section = sites.get(id)
      if (section && !depleted.has(id)) depleted.set(id, harvest(section))
    }
  }
  return { register, sync }
}
