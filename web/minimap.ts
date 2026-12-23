import './minimap.css'
import { byId, settings } from './dom'
import type { Tile } from './protocol'
import type { WorldMap } from './world'

export function minimap(chart: HTMLCanvasElement, world: WorldMap, open: () => void) {
  const button = byId('show-map')
  const canvas = byId<HTMLCanvasElement>('minimap')
  const cairn = byId('minimap-grave')
  const stone = cairn.querySelector('svg')!
  const ctx = canvas.getContext('2d', { alpha: false })!
  const width = world.terrain[0].length
  const height = world.terrain.length
  const radius = canvas.width / 2
  const rotation = Math.PI / 4
  const worldDiagonal = Math.hypot(width, height)
  const rim = ctx.createRadialGradient(radius, radius, radius * 0.68, radius, radius, radius)
  rim.addColorStop(0, '#201c1200')
  rim.addColorStop(1, '#19160970')
  const arrow = new Path2D('M18 0 L-12 12 -7 0 -12 -12 Z')
  const facet = new Path2D('M18 0 L-12 12 -7 0 Z')
  let lastTap = -Infinity
  button.onclick = event => {
    const touch = event instanceof PointerEvent && event.pointerType === 'touch'
    if (event.detail === 0 || event.detail === 2 || (touch && event.timeStamp - lastTap < 400)) {
      lastTap = -Infinity
      open()
    } else if (touch) lastTap = event.timeStamp
  }
  button.oncontextmenu = event => {
    event.preventDefault()
    settings.showModal()
  }

  let lastX: number, lastZ: number, lastAngle: number, lastScale: number
  let grave: Tile | null = null
  function markGrave(tile: Tile | null) {
    grave = tile
    cairn.hidden = !tile
    lastScale = 0
  }

  function follow({ x, z }: Tile, angle: number, defaultGroundDiagonal: number) {
    if (!defaultGroundDiagonal) return
    const scale = canvas.width / Math.min(defaultGroundDiagonal * 1.2, worldDiagonal)
    if (scale === lastScale && x === lastX && z === lastZ && Math.abs(angle - lastAngle) < 0.001) return
    lastScale = scale
    lastX = x
    lastZ = z
    lastAngle = angle
    ctx.fillStyle = '#262b29'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.save()
    ctx.translate(radius, radius)
    ctx.rotate(rotation)
    ctx.drawImage(chart, -(x + 0.5) * scale, -(z + 0.5) * scale, width * scale, height * scale)
    if (grave) {
      const dx = grave.x - x
      const dz = grave.z - z
      const bearing = dx || dz ? Math.atan2(dz, dx) + rotation : -Math.PI / 2
      const distance = Math.hypot(dx, dz) * scale * 100 / canvas.width
      const offset = Math.max(12, Math.min(distance, 42))
      stone.style.left = 50 + Math.cos(bearing) * offset + '%'
      stone.style.top = 50 + Math.sin(bearing) * offset + '%'
    }
    ctx.restore()
    ctx.fillStyle = rim
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.save()
    ctx.translate(radius, radius)
    ctx.rotate(Math.PI * 0.75 - angle)
    ctx.lineJoin = 'bevel'
    ctx.lineWidth = 7
    ctx.strokeStyle = '#131512'
    ctx.stroke(arrow)
    ctx.fillStyle = '#fff8de'
    ctx.fill(arrow)
    ctx.fillStyle = '#bf9b54'
    ctx.fill(facet)
    ctx.restore()
  }
  return { follow, markGrave }
}
