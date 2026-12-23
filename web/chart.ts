import { drawCorners, drawWallLinks } from './map-joins'
import { ridges } from './ridges'
import { house } from './town/houses'
import { footprint, terrainColors, type Ground, type Kind, type WorldMap } from './world'

const ink: Partial<Record<Kind, string>> = {
  tree: '#264e32', aspen: '#54702f', spruce: '#2d5b39', fir: '#173f33',
  bush: '#466328', rock: '#60574b', boulder: '#4c4f47', wall: '#403936',
  wheat: '#d6b96d', corn: '#7b8d44',
}

export function draw(chart: HTMLCanvasElement, world: WorldMap) {
  const width = world.terrain[0].length
  const height = world.terrain.length
  const scale = Math.ceil(1200 / Math.max(width, height))
  chart.width = width * scale
  chart.height = height * scale
  const ctx = chart.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.lineWidth = 0.07
  const grass = new Path2D('M.25 .42 L.5 .7 L.72 .38 M.5 .7 L.47 .24')
  const wave = new Path2D('M.1 .42 h.5 m-.2 .24 h.4')
  const mountains = world.terrain.some((row) => row.includes('m')) && ridges(width, height)
  for (const [z, row] of world.terrain.entries()) {
    for (let x = 0; x < width; x++) {
      const ground = row[x] as Ground
      if (ground === 'm' && mountains) {
        const { texture, resolution: r } = mountains
        ctx.drawImage(texture, x * r, z * r, r, r, x, z, 1, 1)
        continue
      }
      ctx.fillStyle = terrainColors[ground]
      ctx.fillRect(x, z, 1, 1)
      if ((ground === 'g' || ground === 'w') && (x * 31 + z * 17 + x * z) % 11 === 3) {
        ctx.translate(x, z)
        ctx.strokeStyle = ground === 'w' ? '#cdefeaa6' : '#13262333'
        ctx.stroke(ground === 'w' ? wave : grass)
        ctx.translate(-x, -z)
      }
    }
  }
  drawCorners(ctx, world.terrain, 1, undefined, world.joins)
  drawWallLinks(ctx, world, 1, ink.wall!)
  const conifer = new Path2D('M0 -.74 L.42 .08 H.25 L.55 .5 H-.55 L-.25 .08 H-.42 Z')
  const head = new Path2D('M-1 1.1 L-1.2 -.65 L-.65 -1.3 H.65 L1.2 -.65 L1 1.1 Z')
  const fences = new Set(world.objects.filter((o) => o.kind === 'fence').map((o) => o.z * (width + 1) + o.x))
  for (const { x, z, kind, facing = 0 } of world.objects) {
    const size = footprint(kind)
    ctx.fillStyle = ink[kind] ?? '#744a2f'
    if (kind === 'wall') ctx.fillRect(x + 0.03, z + 0.03, 0.94, 0.94)
    else if (kind === 'fence') {
      const cell = z * (width + 1) + x
      ctx.fillRect(x + 0.3, z + 0.3, 0.4, 0.4)
      if (fences.has(cell + 1)) ctx.fillRect(x + 0.5, z + 0.38, 1, 0.24)
      if (fences.has(cell + width + 1)) ctx.fillRect(x + 0.38, z + 0.5, 0.24, 1)
    } else if (kind === 'stonehead') {
      ctx.translate(x + .5, z + .5)
      ctx.fillStyle = '#aca899'
      ctx.fill(head)
      ctx.fillStyle = '#444544'
      ctx.fillRect(-1, -.27, 2, .41)
      ctx.fillRect(-.2, .14, .4, .5)
      ctx.translate(-x - .5, -z - .5)
    } else if (size > 1) {
      ctx.save()
      ctx.translate(x + 0.5, z + 0.5)
      ctx.rotate(-facing * Math.PI / 2)
      ctx.scale(size, size)
      ctx.fillStyle = '#462f23'
      ctx.fillRect(-0.5, -0.5, 1, 1)
      const roof = house(kind)?.roof ?? (kind === 'well' ? 0x427069 : 0xc48941)
      ctx.fillStyle = '#' + roof.toString(16).padStart(6, '0')
      ctx.fillRect(-0.43, -0.43, 0.86, 0.86)
      ctx.fillStyle = '#fff7cc40'
      ctx.fillRect(-0.43, -0.43, 0.43, 0.86)
      ctx.fillStyle = '#200f072e'
      ctx.fillRect(0, -0.43, 0.43, 0.86)
      ctx.fillStyle = '#f8cf83'
      ctx.fillRect(-0.1, 0.42, 0.2, 0.08)
      ctx.restore()
    } else if (kind === 'spruce' || kind === 'fir') {
      ctx.translate(x + 0.5, z + 0.5)
      ctx.fill(conifer)
      ctx.translate(-x - 0.5, -z - 0.5)
    } else {
      ctx.beginPath()
      ctx.arc(x + 0.5, z + 0.5, kind === 'tree' || kind === 'boulder' ? 0.46 : 0.36, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}
