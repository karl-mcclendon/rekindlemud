import { terrainCorners } from './terrain.ts'
import { wallLinks } from './wall-links.ts'
import { terrainColors, type Ground, type Join, type WorldMap } from './world.ts'

export function drawCorners(
  ctx: CanvasRenderingContext2D,
  terrain: string[],
  scale: number,
  sprite?: (kind: Ground, x: number, z: number) => void,
  joins?: Join[]
) {
  for (const { x, z, dx, dz, size, kind } of terrainCorners(terrain, undefined, joins)) {
    ctx.beginPath()
    ctx.moveTo(x * scale, z * scale)
    ctx.lineTo((x + dx * size) * scale, z * scale)
    ctx.lineTo(x * scale, (z + dz * size) * scale)
    if (sprite) {
      ctx.save()
      ctx.clip()
      sprite(kind, dx < 0 ? x - 1 : x, dz < 0 ? z - 1 : z)
      ctx.restore()
    } else {
      ctx.fillStyle = terrainColors[kind]
      ctx.fill()
    }
  }
}

export function drawWallLinks(
  ctx: CanvasRenderingContext2D,
  map: WorldMap,
  scale: number,
  color: string,
  stone?: string
) {
  const walls = map.objects.filter((object) => object.kind === 'wall')
  if (walls.length < 2) return
  const grid = map.terrain.map(() => [] as boolean[])
  for (const { x, z } of walls) grid[z][x] = true
  ctx.save()
  ctx.scale(scale, scale)
  ctx.beginPath()
  for (const { x, z } of walls) {
    const { sw, se } = wallLinks(grid, x, z)
    if (sw) {
      ctx.moveTo(x + 0.5, z + 0.5)
      ctx.lineTo(x - 0.5, z + 1.5)
    }
    if (se) {
      ctx.moveTo(x + 0.5, z + 0.5)
      ctx.lineTo(x + 1.5, z + 1.5)
    }
  }
  ctx.lineWidth = 0.5
  ctx.strokeStyle = color
  ctx.stroke()
  if (stone) {
    ctx.lineWidth = 0.41
    ctx.strokeStyle = stone
    ctx.stroke()
  }
  ctx.restore()
}
