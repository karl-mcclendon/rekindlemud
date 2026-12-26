import type { access } from './access'
import { art, groundTile, plan, swatch } from './art'
import { doorway, footprint, hasDoor, hasFront, inBounds, names, objectAt, open, type Ground, type Kind, type MapObject, type Rect, type WorldMap } from '../web/world'
import { fenceLinks } from '../web/fence-links'
import { drawCorners, drawWallLinks } from '../web/map-joins'
import type { Tile } from '../web/protocol'
import { buildingError, cornerMode, setJoin, type CornerTool } from './paint'
import { heightCursor, relief, type HeightView } from './relief'

export function board(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  const bed = document.createElement('canvas')
  const shade = document.createElement('canvas')
  const landscape = bed.getContext('2d')!
  let cached = ''
  let scale = 1
  let minScale = 2
  let fitted = true
  let offsetX = 0
  let offsetY = 0
  let grid = true
  let hover: Tile | undefined

  function fit(map: WorldMap) {
    const w = map.terrain[0].length
    const h = map.terrain.length
    fitted = true
    scale = Math.max(0.125, Math.min((canvas.clientWidth - 78) / w, (canvas.clientHeight - 70) / h))
    minScale = Math.min(2, scale)
    offsetX = (canvas.clientWidth - w * scale) / 2
    offsetY = (canvas.clientHeight - h * scale) / 2
    hover = undefined
  }

  function zoom(factor: number, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
    const next = Math.min(110, Math.max(minScale, scale * factor))
    offsetX = x + ((offsetX - x) * next) / scale
    offsetY = y + ((offsetY - y) * next) / scale
    fitted = false
    scale = next
    hover = undefined
  }

  function markers(map: WorldMap, tool: CornerTool, preview: boolean) {
    const radius = Math.max(2, Math.min(5, scale * 0.18))
    ctx.save()
    ctx.scale(scale, scale)
    ctx.lineWidth = 1.5 / scale
    function dot(x: number, z: number, selected: boolean) {
      ctx.beginPath()
      ctx.arc(x, z, (selected ? radius + 1 : radius) / scale, 0, Math.PI * 2)
      ctx.fillStyle = selected ? '#ffcd66' : '#19262e'
      ctx.strokeStyle = selected ? '#422a15' : '#fff1d0'
      ctx.fill()
      ctx.stroke()
    }
    if (tool.action !== 'reset') {
      for (let z = 1; z < map.terrain.length; z++) {
        for (let x = 1; x < map.terrain[0].length; x++) {
          if (preview && hover?.x === x && hover.z === z) continue
          if (cornerMode(map.terrain, { x, z }, tool)) dot(x, z, false)
        }
      }
    }
    for (const { x, z } of map.joins ?? []) {
      if (preview && hover?.x === x && hover.z === z) continue
      dot(x, z, true)
    }
    if (hover && preview) {
      ctx.translate(hover.x, hover.z)
      ctx.beginPath()
      for (const dx of [-1, 1]) {
        for (const dz of [-1, 1]) {
          ctx.moveTo(dx * 0.4, dz * 0.92)
          ctx.lineTo(dx * 0.92, dz * 0.92)
          ctx.lineTo(dx * 0.92, dz * 0.4)
        }
      }
      ctx.lineWidth = 4 / scale
      ctx.strokeStyle = '#211d17b0'
      ctx.stroke()
      ctx.lineWidth = 2 / scale
      ctx.strokeStyle = '#ffeaad'
      ctx.stroke()
    }
    ctx.restore()
  }

  function outline(rect: Rect, color: string, dashed = false, bold = false) {
    const x = rect.x * scale
    const z = rect.z * scale
    const w = rect.w * scale
    const h = rect.h * scale
    ctx.fillStyle = color + (dashed ? '1a' : '45')
    ctx.fillRect(x, z, w, h)
    ctx.setLineDash(dashed ? [5, 3] : [])
    ctx.strokeStyle = '#0a11179c'
    ctx.lineWidth = bold ? 4 : 2.5
    ctx.strokeRect(x, z, w, h)
    ctx.strokeStyle = color
    ctx.lineWidth = bold ? 2.5 : 1.5
    ctx.strokeRect(x, z, w, h)
    ctx.setLineDash([])
  }

  function draw(map: WorldMap, size: number, options: {
    survey?: ReturnType<typeof access>
    residents: Tile[]
    corner?: CornerTool
    height?: HeightView
    zones: boolean
    selected: number
    range: boolean
    area?: Rect
    building?: Kind
    facing: number
    erase: boolean
    removed: MapObject[]
  }) {
    const { corner, zones, selected, area, building, facing, survey, residents } = options
    const width = map.terrain[0].length
    const height = map.terrain.length
    const dpr = Math.min(devicePixelRatio, 2)
    const w = Math.round(canvas.clientWidth * dpr)
    const h = Math.round(canvas.clientHeight * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight)
    const right = width * scale
    const bottom = height * scale
    const change = hover && corner && cornerMode(map.terrain, hover, corner)
    const preview = { ...map }
    if (change && hover) setJoin(preview, hover, change)
    const key = [w, h, scale, offsetX, offsetY, grid, !!options.height, map.terrain.join(' '), JSON.stringify(preview.joins)].join('|')
    if (key !== cached) {
      cached = key
      if (bed.width !== w || bed.height !== h) {
        bed.width = w
        bed.height = h
      }
      landscape.setTransform(dpr, 0, 0, dpr, 0, 0)
      const viewportW = canvas.clientWidth
      const viewportH = canvas.clientHeight
      landscape.clearRect(0, 0, viewportW, viewportH)
      landscape.translate(offsetX, offsetY)
      landscape.fillStyle = '#111d1f'
      landscape.shadowColor = '#0009'
      landscape.shadowBlur = 20
      landscape.fillRect(0, 0, right, bottom)
      landscape.shadowBlur = 0
      function ground(kind: Ground, x: number, z: number, run = 1) {
        const left = x * scale
        const top = z * scale
        if (
          left + scale * run < -offsetX ||
          left > viewportW - offsetX ||
          top + scale < -offsetY ||
          top > viewportH - offsetY
        )
          return
        if (kind !== 'm' && scale > 10) {
          groundTile(landscape, kind, x, z, scale)
          return
        }
        const { texture: sheet, resolution: r } = swatch(kind, width, height, !!options.height)
        landscape.drawImage(sheet, x * r, z * r % sheet.height, run * r, r, left, top, run * scale + 0.7, scale + 0.7)
      }
      for (const [z, row] of map.terrain.entries()) {
        for (let x = 0; x < width;) {
          let run = 1
          if (scale <= 10 || row[x] === 'm') while (row[x + run] === row[x]) run++
          ground(row[x] as Ground, x, z, run)
          x += run
        }
      }
      drawCorners(landscape, map.terrain, scale, ground, preview.joins)
      if (grid) {
        landscape.font = '11px Mono, monospace'
        landscape.textAlign = 'center'
        landscape.textBaseline = 'middle'
        landscape.fillStyle = '#83969c'
        const stride = scale < 1 ? 10 : scale < 4 ? 5 : 1
        const interval = scale < 1.5 ? 50 : scale < 3 ? 20 : scale < 9 ? 10 : 5
        landscape.lineWidth = 0.7
        landscape.strokeStyle = '#182a27' + (scale < 9 ? '39' : '65')
        landscape.beginPath()
        for (let i = 0; i < width; i += stride) {
          landscape.moveTo(i * scale, 0)
          landscape.lineTo(i * scale, bottom)
          if (!(i % interval)) landscape.fillText(String(i), (i + 0.5) * scale, -15)
        }
        for (let i = 0; i < height; i += stride) {
          landscape.moveTo(0, i * scale)
          landscape.lineTo(right, i * scale)
          if (!(i % interval)) landscape.fillText(String(i), -19, (i + 0.5) * scale)
        }
        landscape.stroke()
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(bed, 0, 0)
    ctx.setTransform(dpr, 0, 0, dpr, offsetX * dpr, offsetY * dpr)
    const x0 = Math.max(0, Math.floor(-offsetX / scale))
    const z0 = Math.max(0, Math.floor(-offsetY / scale))
    const x1 = Math.min(width, Math.ceil((canvas.clientWidth - offsetX) / scale))
    const z1 = Math.min(height, Math.ceil((canvas.clientHeight - offsetY) / scale))
    relief(ctx, shade, map, scale, { x0, z0, x1, z1 }, size, options.height)
    drawWallLinks(ctx, map, scale, '#53504b', '#a49a85')
    const cursor = options.height
    const radius = cursor && !cursor.sampling && (cursor.shape === 'brush' || cursor.shape === 'line') ? size * scale / 2 : 0
    const core = size > 1 && radius > 25 ? radius * 0.4 : 0
    function object(kind: Kind, x: number, z: number, orientation: number) {
      const size = footprint(kind)
      const r = (size - 1) / 2
      const sprite = hasDoor(kind) ? plan(kind) : art(kind)[0]
      if (orientation) {
        ctx.save()
        ctx.translate((x + 0.5) * scale, (z + 0.5) * scale)
        ctx.rotate(-orientation * Math.PI / 2)
        ctx.drawImage(sprite, -size / 2 * scale, -size / 2 * scale, size * scale, size * scale)
        ctx.restore()
      } else ctx.drawImage(sprite, (x - r) * scale, (z - r) * scale, size * scale, size * scale)
      if (hasDoor(kind) && size * scale >= 70 && kind !== 'cabin') {
        const text = names[kind]
        const cx = (x + 0.5) * scale
        const cz = (z + 0.5) * scale
        ctx.font = '600 12px system-ui'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const w = ctx.measureText(text).width + 14
        if (cursor?.point) {
          const dx = Math.abs(cx - cursor.point.x * scale), dz = Math.abs(cz - cursor.point.z * scale)
          const near = Math.hypot(Math.max(0, dx - w / 2), Math.max(0, dz - 10))
          const far = Math.hypot(dx + w / 2, dz + 10)
          if (near < 16 || near <= radius && radius <= far || near <= core && core <= far) return
        }
        ctx.fillStyle = '#09131bd9'
        ctx.fillRect(cx - w / 2, cz - 10, w, 20)
        ctx.fillStyle = '#f6e4bc'
        ctx.fillText(text, cx, cz)
      }
    }
    const neighbors = fenceLinks(map)
    for (const { x, z, kind, facing } of map.objects) {
      if (x < x0 - 4 || x > x1 + 4 || z < z0 - 4 || z > z1 + 4) continue
      if (kind === 'fence') {
        const links = neighbors(x, z)
        if (links.length) {
          const cx = (x + 0.5) * scale
          const cz = (z + 0.5) * scale
          ctx.beginPath()
          for (const step of links) {
            ctx.moveTo(cx, cz)
            ctx.lineTo(cx + step.x * scale / 2, cz + step.z * scale / 2)
          }
          ctx.strokeStyle = '#513823'
          ctx.lineWidth = scale * 0.31
          ctx.stroke()
          ctx.strokeStyle = '#d89f64'
          ctx.lineWidth = scale * 0.16
          ctx.stroke()
          ctx.fillStyle = '#49301c'
          ctx.fillRect(cx - scale * 0.23, cz - scale * 0.23, scale * 0.46, scale * 0.46)
          ctx.fillStyle = '#efc487'
          ctx.fillRect(cx - scale * 0.16, cz - scale * 0.15, scale * 0.32, scale * 0.28)
          continue
        }
      }
      object(kind, x, z, facing ?? 0)
    }
    for (const { x, z } of map.axes ?? []) {
      const size = Math.max(8, scale)
      ctx.drawImage(art('axe')[0], (x + 0.5) * scale - size / 2, (z + 0.5) * scale - size / 2, size, size)
    }
    ctx.strokeStyle = '#ceb98d'
    ctx.lineWidth = 1
    ctx.strokeRect(-1, -1, right + 2, bottom + 2)
    if (survey) {
      for (let z = z0; z < z1; z++) {
        for (let x = x0; x < x1;) {
          const cell = survey.cells[z * width + x]
          let end = x + 1
          while (end < x1 && survey.cells[z * width + end] === cell) end++
          if (cell !== 2) {
            ctx.fillStyle = cell === 0 ? '#0d131aaa' : cell === 1 ? '#ff685abb' : '#4ce9f8a6'
            ctx.fillRect(x * scale, z * scale, (end - x) * scale, scale)
          }
          x = end
        }
      }
      for (const door of survey.doors)
        outline({ ...door, w: 1, h: 1 }, survey.reachable(door) ? '#77ffb4' : '#ff5b44', false, true)
    }
    if (zones) {
      if (map.arrival) outline(map.arrival, '#ffdc8a')
      const groups = map.spawns ?? []
      for (const [i, group] of groups.entries()) {
        const color = i === selected ? '#ffffff' : { villager: '#ffe2a1', sheep: '#d8d1ba', deer: '#68ebfd', wolf: '#b3c5df', boar: '#cc9969', bear: '#ff9570' }[group.kind]
        const { range, area } = group
        if (area.w !== range.w || area.h !== range.h) outline(range, color, true, i === selected)
        outline(area, color, false, i === selected)
        if (i === selected || scale >= 18) {
          const text = group.name + (group.count > 1 ? ' ×' + group.count : '')
          ctx.font = '600 12px system-ui'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          const x = (area.x + area.w / 2) * scale
          const z = area.z * scale - 11
          const width = ctx.measureText(text).width + 12
          ctx.fillStyle = '#111d23ea'
          ctx.fillRect(x - width / 2, z - 9, width, 18)
          ctx.fillStyle = color
          ctx.fillText(text, x, z)
        }
      }
    }
    if (zones || survey) {
      for (const point of residents) {
        ctx.beginPath()
        ctx.arc((point.x + 0.5) * scale, (point.z + 0.5) * scale, Math.max(2, Math.min(5, scale * 0.35)), 0, Math.PI * 2)
        ctx.fillStyle = survey && !survey.reachable(point) ? '#ff5b44' : '#fff4d4'
        ctx.strokeStyle = '#19262e'
        ctx.lineWidth = 1.5
        ctx.fill()
        ctx.stroke()
      }
    }
    ctx.save()
    ctx.translate((map.spawn.x + 0.5) * scale, (map.spawn.z + 0.5) * scale)
    const r = Math.max(8, Math.min(18, scale * 0.7))
    ctx.fillStyle = '#11202c'
    ctx.strokeStyle = '#ffdc8a'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, 2 * Math.PI)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#ffdc8a'
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const l = i % 2 ? r * 0.24 : r * 0.8
      ctx.lineTo(l * Math.cos((i * Math.PI) / 4), l * Math.sin((i * Math.PI) / 4))
    }
    ctx.fill()
    ctx.restore()
    const footprintBox = (obj: MapObject) => {
      const w = footprint(obj.kind)
      const r = (w - 1) / 2
      return { x: obj.x - r, z: obj.z - r, w, h: w }
    }
    for (const obj of options.removed) {
      ctx.globalAlpha = 0.56
      object(obj.kind, obj.x, obj.z, obj.facing ?? 0)
      ctx.globalAlpha = 1
      outline(footprintBox(obj), '#ff644f', false, true)
    }
    if (options.height) {
      const edit = options.height.edit
      if (edit?.foundations.size) {
        for (const obj of map.objects) {
          if (footprint(obj.kind) === 1) continue
          const key = obj.z * (width + 1) + obj.x
          for (const pad of edit.foundations) {
            if (!pad.has(key)) continue
            const active = edit.leveled.has(pad)
            const color = active ? '#ffdd95' : '#e9c48e'
            outline(footprintBox(obj), color, !active)
            if (hasDoor(obj.kind)) {
              const door = doorway(obj)
              if (inBounds(map, door.x, door.z)) outline({ ...door, w: 1, h: 1 }, color, !active)
            }
          }
        }
      }
      heightCursor(ctx, map, scale, size, options.height)
    } else if (corner) markers(map, corner, !!change)
    else if (area) outline(area, '#fff4d4', options.range, true)
    else if (building && hover && inBounds(map, hover.x, hover.z)) {
      const r = (size - 1) / 2
      const error = buildingError(map, hover, building, facing)
      const door = doorway({ ...hover, kind: building, facing })
      ctx.globalAlpha = 0.66
      object(building, hover.x, hover.z, facing)
      ctx.globalAlpha = 1
      outline({ x: hover.x - r, z: hover.z - r, w: size, h: size }, error ? '#ff8466' : '#fff4d4')
      if (hasFront(building)) outline({ ...door, w: 1, h: 1 }, open(map, door.x, door.z) ? '#93efbb' : '#ff8466')
    } else if (hover && inBounds(map, hover.x, hover.z)) {
      const radius = (size - 1) / 2
      const left = Math.max(0, hover.x - radius)
      const top = Math.max(0, hover.z - radius)
      const dx = Math.min(width, hover.x + radius + 1) - left
      const dz = Math.min(height, hover.z + radius + 1) - top
      if (options.erase) {
        for (const obj of map.objects) {
          if (footprint(obj.kind) === 1) continue
          const rect = footprintBox(obj)
          if (rect.x < left + dx && rect.x + rect.w > left && rect.z < top + dz && rect.z + rect.h > top)
            outline(rect, '#ff644f', false, true)
        }
      } else {
        const target = objectAt(map, hover.x, hover.z)
        if (target && footprint(target.kind) > 1) outline(footprintBox(target), '#ffbb92', true)
      }
      outline({ x: left, z: top, w: dx, h: dz }, options.erase ? '#ff8c75' : '#fff4d4')
    }
  }

  return {
    draw,
    fit,
    zoom,
    get hover() { return hover },
    focus(area: Rect, range: Rect) {
      fitted = false
      const x = area.x + area.w / 2
      const z = area.z + area.h / 2
      const width = 2 * Math.max(x - range.x, range.x + range.w - x) + 4
      const height = 2 * Math.max(z - range.z, range.z + range.h - z) + 4
      scale = Math.min(canvas.clientWidth / width, canvas.clientHeight / height, 32)
      minScale = Math.min(minScale, scale)
      offsetX = canvas.clientWidth / 2 - x * scale
      offsetY = canvas.clientHeight / 2 - z * scale
    },
    center(map: WorldMap, preferSpawn = true) {
      const x = Math.floor((canvas.clientWidth / 2 - offsetX) / scale)
      const z = Math.floor((canvas.clientHeight / 2 - offsetY) / scale)
      if ((!preferSpawn || !fitted) && inBounds(map, x, z)) return { x, z }
      return map.spawn
    },
    point(x: number, y: number, corner: boolean) {
      const snap = corner ? Math.round : Math.floor
      hover = { x: snap((x - offsetX) / scale), z: snap((y - offsetY) / scale) }
      return hover
    },
    leave() {
      hover = undefined
    },
    pan(dx: number, dy: number) {
      fitted = false
      offsetX += dx
      offsetY += dy
    },
    toggleGrid() {
      return (grid = !grid)
    },
  }
}
