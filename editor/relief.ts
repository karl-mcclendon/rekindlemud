import { objectCells, type WorldMap } from '../web/world'
import type { Tile } from '../web/protocol'
import { cornerHeight } from '../web/elevation'
import { maxGrade, type HeightEdit } from './height'
import type { Shape } from './paint'

export type HeightView = {
  point?: Tile
  start?: Tile
  edit?: HeightEdit
  shape: Shape
  sampling: boolean
  contours: boolean
  profile: HTMLCanvasElement
  row: HTMLElement
}

type Bounds = { x0: number; z0: number; x1: number; z1: number }

function gradient(h: WorldMap['heights'], x: number, z: number) {
  if (!h) return { dx: 0, dz: 0, grade: 0 }
  const west = Math.max(0, x - 1), east = Math.min(h[0].length - 1, x + 1)
  const north = Math.max(0, z - 1), south = Math.min(h.length - 1, z + 1)
  const dx = (h[z][east] - h[z][west]) / (east - west)
  const dz = (h[south][x] - h[north][x]) / (south - north)
  return { dx, dz, grade: Math.hypot(dx, dz) }
}

export function heightReadout(map: WorldMap, { x, z }: Tile, edit?: HeightEdit) {
  const h = edit?.heights ?? map.heights
  const before = cornerHeight(map, x, z)
  const after = h?.[z][x] ?? 0
  const value = (y: number) => (y > 0 ? '+' : '') + y.toFixed(2)
  const delta = before === after ? '' : ' → ' + value(after)
  const grade = maxGrade({ ...map, heights: h }, { x, z })
  return 'X ' + x + '   Z ' + z + '  ·  H ' + value(before) + delta + '  ·  Max grade ' + Math.round(grade * 100) + '%'
}

function profile(map: WorldMap, { profile: canvas, point, row }: HeightView, { x0, x1, z0, z1 }: Bounds) {
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  if (!w || !h) return
  const ctx = canvas.getContext('2d')!
  if (canvas.width !== w * 2 || canvas.height !== h * 2) {
    canvas.width = w * 2
    canvas.height = h * 2
  }
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  ctx.clearRect(0, 0, w, h)
  if (x1 <= x0 || z1 <= z0) {
    row.textContent = ''
    return
  }
  const z = point?.z ?? Math.round((z0 + z1) / 2)
  row.textContent = 'Z ' + z
  const heights = map.heights?.[z].slice(x0, x1 + 1) ?? []
  const low = Math.floor(Math.min(0, ...heights))
  const high = Math.ceil(Math.max(0, ...heights))
  const flat = high === low
  const right = w - (flat ? 4 : 29)
  const px = (x: number) => 4 + (x - x0) / (x1 - x0) * (right - 4)
  const py = (y: number) => flat ? h - 7 : 7 + (high - y) / (high - low) * (h - 14)
  if (!flat) {
    ctx.font = '11px Mono, monospace'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#b2c2c7'
    ctx.fillText((high > 0 ? '+' : '') + high, w - 1, py(high))
    ctx.fillText(String(low), w - 1, py(low))
  }
  ctx.beginPath()
  for (let x = x0; x <= x1; x++) ctx.lineTo(px(x), py(cornerHeight(map, x, z)))
  ctx.lineWidth = 1.5
  ctx.strokeStyle = '#e6c58b'
  ctx.stroke()
  ctx.lineTo(right, h)
  ctx.lineTo(4, h)
  ctx.fillStyle = '#b4935038'
  ctx.fill()
  ctx.fillStyle = '#c4d0cf66'
  ctx.fillRect(0, py(0), right + 2, 1)
  if (point) {
    ctx.fillRect(px(point.x), 0, 1, h)
    ctx.beginPath()
    ctx.arc(px(point.x), py(cornerHeight(map, point.x, point.z)), 3.5, 0, 2 * Math.PI)
    ctx.fillStyle = '#fff1d2'
    ctx.fill()
  }
}

function contours(ctx: CanvasRenderingContext2D, map: WorldMap, scale: number, peak: number,
  { x0, z0, x1, z1 }: Bounds, size: number, point?: Tile) {
  const h = map.heights!
  const interval = scale < 10 && peak >= 2 ? 2 : scale > 30 ? 0.5 : 1
  const major = new Path2D(), minor = new Path2D()
  const labels = new Map<number, Tile>()
  const width = map.terrain[0].length
  let objects: ReturnType<typeof objectCells> | undefined
  type Vertex = [number, number, number]
  function cut([x, z, y]: Vertex, [u, v, b]: Vertex, level: number) {
    const t = (level - y) / (b - y)
    return { x: x + t * (u - x), z: z + t * (v - z) }
  }
  function segment(a: Vertex, b: Vertex, c: Vertex, level: number) {
    const up = a[2] >= level, right = b[2] >= level, down = c[2] >= level
    if (up === right && right === down) return
    if (up === right) [a, c] = [c, a]
    else if (up === down) [a, b] = [b, a]
    const p = cut(a, b, level), q = cut(a, c, level)
    const path = level % 1 ? minor : major
    path.moveTo(p.x, p.z)
    path.lineTo(q.x, q.z)
    if (path === minor || labels.has(level) || !level || scale < 10) return
    const x = (p.x + q.x) / 2, z = (p.z + q.z) / 2
    if (x < x0 * scale + 35 || x > x1 * scale - 35 || z < z0 * scale + 28 || z > z1 * scale - 28) return
    if (point && Math.hypot(x - point.x * scale, z - point.z * scale) < size * scale / 2 + 24) return
    if (Math.hypot(x - (map.spawn.x + 0.5) * scale, z - (map.spawn.z + 0.5) * scale) < 38) return
    for (const label of labels.values()) if (Math.abs(label.x - x) < 64 && Math.abs(label.z - z) < 44) return
    objects ??= objectCells(map)
    for (let j = Math.floor((z - 10) / scale); j <= (z + 10) / scale; j++)
      for (let i = Math.floor((x - 17) / scale); i <= (x + 17) / scale; i++)
        if (objects.has(j * width + i)) return
    labels.set(level, { x, z })
  }
  for (let z = z0; z < z1; z++)
    for (let x = x0; x < x1; x++) {
      const nw = h[z][x], ne = h[z][x + 1], sw = h[z + 1][x], se = h[z + 1][x + 1]
      const lo = Math.min(nw, ne, sw, se), hi = Math.max(nw, ne, sw, se)
      if (lo === hi) continue
      for (let level = Math.ceil(lo / interval) * interval; level <= hi; level += interval) {
        if (level === 0 && lo === 0 || level % 1 && scale / (hi - lo) < 18) continue
        if (level % (interval * 2) && (hi - lo) * 2 > interval * scale) continue
        const left = x * scale, top = z * scale
        const b: Vertex = [left + scale, top, ne], c: Vertex = [left, top + scale, sw]
        segment([left, top, nw], b, c, level)
        segment([left + scale, top + scale, se], b, c, level)
      }
    }
  ctx.save()
  ctx.lineCap = 'round'
  ctx.strokeStyle = '#16241d86'
  ctx.lineWidth = 0.9
  ctx.stroke(minor)
  ctx.lineWidth = 2.4
  ctx.stroke(major)
  ctx.strokeStyle = '#ffeec7d1'
  ctx.lineWidth = 1
  ctx.stroke(major)
  ctx.font = '11px Mono, monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const [level, { x, z }] of labels) {
    ctx.fillStyle = '#182125e6'
    ctx.fillRect(x - 15, z - 8, 30, 16)
    ctx.fillStyle = '#f1e9d7'
    ctx.fillText((level > 0 ? '+' : '') + level, x, z)
  }
  ctx.restore()
}

export function relief(ctx: CanvasRenderingContext2D, shade: HTMLCanvasElement, map: WorldMap,
  scale: number, bounds: Bounds, size: number, view?: HeightView) {
  if (view) profile(map, view, bounds)
  const h = map.heights
  if (!h || bounds.x0 >= bounds.x1 || bounds.z0 >= bounds.z1) return
  const width = h[0].length, depth = h.length
  if (shade.width !== width || shade.height !== depth) {
    shade.width = width
    shade.height = depth
  }
  const layer = shade.getContext('2d')!
  const image = layer.createImageData(width, depth)
  let peak = 0
  for (let z = bounds.z0; z <= bounds.z1; z++)
    for (let x = bounds.x0; x <= bounds.x1; x++) {
      peak = Math.max(peak, Math.abs(h[z][x]))
      const { dx, dz, grade } = gradient(h, x, z)
      if (!grade) continue
      const light = ((dx + dz) * 0.65 - 0.28 * grade * grade) / Math.hypot(1, grade)
      const i = (z * width + x) * 4
      image.data[i] = light > 0 ? 255 : 12
      image.data[i + 1] = light > 0 ? 240 : 25
      image.data[i + 2] = light > 0 ? 180 : 42
      image.data[i + 3] = Math.abs(Math.max(-0.6, Math.min(0.42, light))) * (view ? 295 : 165)
    }
  layer.putImageData(image, 0, 0)
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, (width - 1) * scale, (depth - 1) * scale)
  ctx.clip()
  ctx.drawImage(shade, -scale / 2, -scale / 2, width * scale, depth * scale)
  ctx.restore()
  if (view?.contours && scale >= 1 && peak) contours(ctx, map, scale, peak, bounds, size, view.point)
}

export function heightCursor(ctx: CanvasRenderingContext2D, map: WorldMap, scale: number, size: number,
  { point, edit, shape, start = point, sampling }: HeightView) {
  if (!point || !start) return
  const x = point.x * scale, z = point.z * scale, radius = size * scale / 2
  function ink(color: string, dash: number[] = []) {
    ctx.setLineDash(dash)
    ctx.strokeStyle = '#10191fd9'
    ctx.lineWidth = 3.4
    ctx.stroke()
    ctx.strokeStyle = color
    ctx.lineWidth = 1.45
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.save()
  if (edit?.boundary.length) {
    ctx.beginPath()
    for (const [x0, z0, x1, z1] of edit.boundary) {
      ctx.moveTo(x0 * scale, z0 * scale)
      ctx.lineTo(x1 * scale, z1 * scale)
    }
    const dash = scale / Math.max(1, Math.round(scale / 9))
    ctx.setLineDash([dash * 0.64, dash * 0.36])
    ctx.strokeStyle = '#efc986'
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.setLineDash([])
  }
  if (!sampling && (shape === 'rect' || shape === 'ellipse')) {
    const left = Math.min(point.x, start.x) * scale
    const top = Math.min(point.z, start.z) * scale
    const w = Math.max(2, Math.abs(point.x - start.x) * scale)
    const h = Math.max(2, Math.abs(point.z - start.z) * scale)
    ctx.beginPath()
    if (shape === 'rect') ctx.rect(left, top, w, h)
    else ctx.ellipse(left + w / 2, top + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI)
    ink('#fff3d1')
  } else {
    if (shape === 'line' && !sampling) {
      ctx.beginPath()
      ctx.moveTo(start.x * scale, start.z * scale)
      ctx.lineTo(x, z)
      ink('#f5ddac', [6, 4])
    }
    ctx.beginPath()
    ctx.arc(x, z, sampling ? 9 : radius, 0, Math.PI * 2)
    ctx.fillStyle = '#ffdf850d'
    ctx.fill()
    ink('#fff5dd')
    if (radius > 25 && !sampling && size > 1) {
      ctx.beginPath()
      ctx.arc(x, z, radius * 0.4, 0, Math.PI * 2)
      ink('#f3ca7e', [5, 4])
    }
  }
  ctx.translate(x, z)
  ctx.rotate(Math.PI / 4)
  ctx.fillStyle = '#ffdc8b'
  ctx.fillRect(-3.5, -3.5, 7, 7)
  ctx.strokeStyle = '#111c24'
  ctx.lineWidth = 1.6
  ctx.strokeRect(-3.5, -3.5, 7, 7)
  const { dx, dz, grade } = gradient(map.heights, point.x, point.z)
  if (grade > 0.025 && !sampling) {
    ctx.rotate(Math.atan2(-dz, -dx) - Math.PI / 4)
    ctx.beginPath()
    ctx.moveTo(10, -4)
    ctx.lineTo(15, 0)
    ctx.lineTo(10, 4)
    ink('#fff2cc')
  }
  ctx.restore()
}
