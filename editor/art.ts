import { house } from '../web/town/houses.ts'
import { ridges } from '../web/ridges'
import { names, terrainColors, type Ground, type Kind } from '../web/world'

export const labels = {
  g: 'Grass',
  d: 'Dirt',
  s: 'Sand',
  p: 'Paving',
  w: 'Water',
  m: 'Mountain',
  ...names,
  axe: 'Axe',
}

type Material = Ground | Kind | 'axe'

function tileArt(material: Material, seed: number) {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 64
  const ctx = tile.getContext('2d')!
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  function box(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  function shape(color: string, ...points: number[]) {
    ctx.fillStyle = color
    ctx.beginPath()
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
    ctx.fill()
  }
  function foliage(x: number, y: number, r: number) {
    for (const color of ['#173c2e', '#346540', '#618b41', '#8ba342']) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(x, y, r, 0, 2 * Math.PI)
      ctx.fill()
      y -= r * 0.27
      x -= r * 0.1
      r *= 0.8
    }
  }
  function oval(x: number, y: number, rx: number, ry: number, color: string) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI)
    ctx.fill()
  }
  const roof = house(material as Kind)?.roof
  const oak = '#a26a41'
  const pine = '#d9a561'
  const dark = '#52392a'
  const iron = '#394450'
  if (material in terrainColors) {
    box(0, 0, 64, 64, terrainColors[material as Ground])
    if (material === 'p') {
      for (let i = 0; i < 4; i++) {
        for (let j = -1; j < 3; j++) {
          const x = 28 * j + (i % 2) * 14
          box(x, i * 16, 28, 16, '#666661')
          box(x + 1, i * 16 + 1, 26, 13, '#c8c1ac')
          box(x + 1, i * 16 + 3, 26, 11, random() > 0.5 ? '#a9a698' : '#979891')
        }
      }
    }
    for (let i = 0; i < 65; i++) {
      const x = Math.floor(random() * 64)
      const y = Math.floor(random() * 64)
      const tint = random() > 0.5 ? '#111c2226' : '#fffcc12b'
      if (material === 'g' && i % 5 === 0) shape(tint, x - 4, y - 6, x, y - 2, x + 4, y - 8, x + 1, y + 2)
      else box(x, y, material === 'w' ? 5 + random() * 14 : random() * 6, 1 + random() * 2, tint)
    }
    if (material === 'm') {
      const peak = 26 + random() * 12
      shape('#b3bdbe', 1, 55, peak, 5, 63, 55)
      shape('#445161', peak, 5, 63, 55, 24, 55)
      shape('#f0fafc', peak, 5, peak + 14, 29, peak + 3, 23, peak - 2, 31, peak - 7, 24, peak - 16, 30)
    }
  } else if (material === 'axe') {
    oval(32, 32, 32, 32, '#193b31')
    shape(dark, 8, 50, 41, 9, 48, 15, 17, 57)
    shape(pine, 10, 50, 42, 10, 46, 14, 15, 54)
    shape('#adbdc3', 24, 15, 32, 7, 57, 25, 44, 39, 38, 25)
    shape('#fff3d6', 44, 39, 39, 28, 50, 20, 57, 25)
  } else if (material === 'fir' || material === 'spruce') {
    const old = material === 'fir'
    box(28, 38, 8, 23, dark)
    for (let i = 0; i < 3; i++) {
      const y = 54 - i * 12
      const r = (old ? 31 : 25) - i * 6
      shape(old ? '#153833' : '#1d4b39', 32, y - 32, 32 + r, y, 32, y + 3, 32 - r, y)
      shape(old ? '#2e6455' : '#548455', 32, y - 32, 31, y - 4, 32 - r, y)
    }
  } else if (material === 'firetree') {
    shape('#695755', 8, 59, 24, 49, 19, 34, 9, 21, 26, 32, 31, 48, 37, 30, 52, 21, 57, 8, 57, 26, 43, 35, 37, 51, 52, 59)
    shape('#b07749', 29, 54, 37, 30, 52, 21, 40, 35, 33, 54)
    shape('#806453', 41, 29, 41, 14, 46, 29)
    shape('#435943', 1, 23, 6, 11, 21, 3, 17, 15, 30, 6, 25, 26, 13, 29)
    shape('#80905b', 4, 19, 8, 10, 20, 4, 15, 15)
  } else if (material === 'snag') {
    shape('#695755', 22, 60, 28, 37, 9, 27, 28, 30, 28, 3, 34, 12, 38, 7, 37, 23, 56, 10, 50, 23, 37, 30, 41, 60)
    shape('#bd804a', 26, 58, 30, 33, 31, 58)
  } else if (material === 'oldcrossing') {
    for (let i = 0; i < 4; i++) {
      box(6 + i * 3, 4 + i * 8, 52 - i * 6, 11, iron)
      box(7 + i * 3, 4 + i * 8, 50 - i * 6, 5, '#9a9688')
    }
    for (const x of [10, 36]) {
      box(x, 42, 12, 18, dark)
      box(x, 46, 12, 5, iron)
      shape(pine, x, 42, x + 2, 36, x + 6, 42, x + 12, 39, x + 12, 44)
    }
  } else if (material === 'bridgebrace') {
    for (const x of [9, 43]) {
      box(x, 13, 12, 38, dark)
      box(x + 1, 13, 5, 38, oak)
    }
    box(1, 24, 62, 16, dark)
    box(1, 24, 62, 11, pine)
    box(42, 24, 8, 8, iron)
  } else if (material === 'aspen') {
    box(28, 29, 8, 32, dark)
    oval(33, 29, 21, 25, '#293f35')
    oval(30, 22, 18, 20, '#586d43')
    oval(25, 18, 12, 14, '#80905b')
  } else if (material === 'stump' || material === 'barrel') {
    const barrel = material === 'barrel'
    const y = barrel ? 13 : 30
    oval(32, 49, 21, 10, dark)
    box(11, y, 42, 49 - y, dark)
    box(16, y, 23, 51 - y, oak)
    oval(32, y, 21, 10, pine)
    oval(32, y, 14, 6, oak)
    if (barrel) {
      box(10, 24, 44, 5, iron)
      box(10, 42, 44, 5, iron)
    }
  } else if (material === 'greathall' && roof) {
    const slate = '#' + roof.toString(16).padStart(6, '0')
    box(4, 35, 56, 24, dark)
    box(7, 39, 50, 17, '#dbb57d')
    shape(slate, 0, 39, 9, 24, 55, 24, 64, 39)
    box(24, 14, 16, 16, dark)
    box(29, 16, 6, 9, '#ffcd72')
    shape(slate, 19, 15, 32, 1, 45, 15)
    for (const x of [10, 46]) {
      box(x, 41, 8, 13, dark)
      box(x + 2, 43, 4, 9, '#ffe199')
    }
    box(21, 33, 22, 26, dark)
    box(26, 42, 12, 17, slate)
    shape('#e9b966', 12, 38, 32, 18, 52, 38)
    shape(slate, 17, 38, 32, 23, 47, 38)
    shape('#ffd578', 32, 26, 34, 31, 39, 33, 34, 35, 32, 40, 30, 35, 25, 33, 30, 31)
    box(19, 59, 26, 3, '#b6b1a0')
  } else if (roof) {
    box(6, 28, 52, 31, dark)
    box(9, 32, 46, 24, material === 'bank' ? '#bdc0b9' : pine)
    for (const x of [12, 40]) {
      box(x, 37, 12, 14, dark)
      box(x + 2, 39, 8, 9, '#f8da8f')
    }
    box(25, 39, 14, 21, dark)
    box(23, 59, 18, 4, '#d3cab0')
    box(45, 5, 9, 20, '#665648')
    shape(dark, 1, 35, 13, 10, 51, 10, 63, 35)
    shape('#' + roof.toString(16).padStart(6, '0'), 2, 31, 13, 7, 51, 7, 62, 31)
    box(12, 7, 40, 3, '#ffffff55')
    if (material === 'clinic') {
      box(29, 11, 6, 17, '#f6f0dd')
      box(23, 17, 18, 5, '#f6f0dd')
    }
    if (material === 'hall' || material === 'bank')
      shape('#efcf92', 12, 30, 32, 12, 52, 30)
    if (material === 'forge') {
      box(43, 2, 12, 24, '#777c80')
      box(41, 1, 16, 5, iron)
    }
    if (material === 'joinery') {
      shape('#eed396', 17, 12, 48, 12, 48, 16, 34, 16, 34, 31, 30, 31, 30, 16, 17, 16)
      box(23, 19, 18, 3, '#bd9452')
    }
    if (material === 'weavery') {
      box(21, 10, 22, 19, '#296159')
      for (const y of [11, 25]) box(21, y, 22, 3, '#ead6ac')
      shape('#ead6ac', 32, 14, 39, 20, 32, 25, 25, 20)
    }
    if (material === 'tanyard') {
      shape('#dba66e', 18, 11, 32, 15, 46, 11, 42, 20, 46, 29, 32, 26, 18, 29, 22, 20)
    }
  } else if (material === 'well') {
    oval(32, 44, 29, 17, '#626465')
    oval(32, 37, 29, 16, '#d7d1bb')
    oval(32, 37, 21, 11, '#316677')
    box(10, 14, 5, 25, dark)
    box(49, 14, 5, 25, dark)
    shape('#39767a', 0, 22, 32, 1, 64, 22)
  } else if (material === 'stall') {
    box(8, 17, 48, 42, dark)
    box(13, 26, 38, 15, '#3f3026')
    box(6, 39, 52, 9, pine)
    for (let i = 0; i < 7; i++) box(4 + i * 8, 8, 8, 20, i % 2 ? '#f5e5b9' : '#b04132')
  } else if (material === 'sign' || material === 'lamp') {
    box(29, 18, 7, 43, dark)
    if (material === 'lamp') {
      oval(32, 26, 32, 30, '#ffd27277')
      box(26, 36, 12, 25, iron)
      box(17, 55, 30, 7, iron)
      box(13, 9, 38, 34, iron)
      box(18, 14, 28, 24, '#ffde72')
      box(23, 15, 16, 21, '#fff8cc')
      shape(iron, 7, 13, 32, 1, 57, 13)
    } else {
      box(5, 10, 54, 25, dark)
      box(8, 13, 48, 19, pine)
      shape(dark, 14, 21, 40, 21, 40, 17, 49, 23, 40, 29, 40, 25, 14, 25)
    }
  } else if (material === 'fence' || material === 'bench') {
    if (material === 'fence') {
      box(0, 23, 64, 18, dark)
      box(0, 27, 64, 7, pine)
      for (const x of [4, 42]) {
        box(x, 16, 18, 30, dark)
        box(x + 2, 18, 14, 12, '#efc487')
      }
    } else {
      for (const x of [9, 45]) box(x, 15, 10, 40, iron)
      box(1, 13, 62, 9, dark)
      box(1, 24, 62, 18, oak)
      box(1, 24, 62, 6, pine)
      box(1, 34, 62, 6, pine)
    }
  } else if (material === 'leatherbench') {
    for (const x of [8, 48]) box(x, 31, 8, 28, dark)
    box(2, 19, 60, 18, oak)
    box(2, 19, 60, 11, pine)
    shape('#93472c', 9, 25, 23, 19, 40, 24, 34, 42, 20, 49, 12, 43)
    shape('#bc7645', 9, 25, 23, 19, 40, 24, 38, 30, 10, 30)
    box(44, 12, 10, 11, '#e0c692')
    box(42, 10, 14, 3, dark)
    box(42, 22, 14, 3, dark)
  } else if (material === 'sawbench') {
    for (const x of [9, 46]) {
      box(x, 32, 8, 27, dark)
      box(x, 7, 8, 23, oak)
    }
    box(12, 12, 40, 5, pine)
    box(9, 24, 45, 6, '#d2d6ce')
    box(2, 30, 60, 10, oak)
    box(2, 30, 60, 4, pine)
    box(11, 47, 42, 4, dark)
  } else if (material === 'tannery' || material === 'loom') {
    for (const x of [7, 50]) box(x, 1, 7, 62, dark)
    for (const y of [6, 51]) box(2, y, 60, 6, pine)
    if (material === 'tannery') {
      shape(oak, 12, 10, 31, 16, 52, 10, 45, 24, 44, 39, 52, 52, 31, 44, 12, 52, 19, 39, 18, 25)
      shape(pine, 19, 16, 31, 21, 45, 16, 39, 32, 44, 45, 31, 39, 19, 45, 24, 32)
    } else {
      for (let x = 18; x < 50; x += 5) box(x, 12, 2, 19, '#ead6ac')
      box(16, 26, 32, 31, '#37716e')
      for (const y of [29, 51]) box(16, y, 32, 3, '#f4dfae')
      shape('#f4dfae', 32, 33, 39, 41, 32, 49, 25, 41)
    }
  } else if (material === 'anvil') {
    box(16, 37, 30, 23, oak)
    box(10, 34, 42, 7, iron)
    shape(iron, 2, 10, 61, 10, 49, 21, 38, 21, 36, 27, 41, 36, 17, 36, 23, 27, 18, 21, 2, 21)
    box(2, 9, 56, 5, '#d0d4d0')
    box(16, 46, 30, 5, dark)
  } else if (material === 'hearth') {
    oval(32, 46, 28, 15, '#79716a')
    oval(32, 45, 21, 11, dark)
    shape('#f17320', 12, 43, 14, 23, 23, 29, 31, 3, 40, 28, 52, 18, 50, 42, 32, 53)
    shape('#ffdf80', 19, 44, 29, 32, 33, 24, 39, 38, 44, 36, 38, 47, 30, 50)
  } else if (material === 'mill') {
    box(5, 43, 52, 13, dark)
    oval(31, 39, 27, 10, '#a29988')
    box(27, 18, 8, 22, iron)
    shape(oak, 8, 13, 53, 13, 39, 30, 22, 30)
    oval(31, 12, 23, 7, dark)
    oval(31, 12, 20, 4, '#e4ae52')
    box(31, 38, 26, 4, iron)
    box(53, 27, 5, 14, pine)
  } else if (material === 'oven') {
    box(20, 3, 18, 17, dark)
    box(17, 2, 24, 5, iron)
    oval(32, 37, 27, 26, '#b66b47')
    box(5, 34, 54, 25, dark)
    oval(32, 37, 17, 15, '#351f20')
    shape('#ffaf3d', 17, 42, 24, 33, 26, 39, 31, 28, 41, 39, 45, 35, 46, 42)
    box(1, 43, 62, 6, '#bd9d79')
  } else if (material === 'corn') {
    box(30, 8, 4, 51, '#a4a552')
    for (const y of [22, 40]) {
      shape('#455c32', 32, y + 18, 14, y, 4, y + 3, 11, y - 6, 23, y - 3)
      shape('#859846', 32, y + 13, 44, y - 5, 55, y - 7, 61, y, 51, y - 1, 40, y + 11)
    }
    shape('#dcc483', 32, 15, 24, 3, 31, 9, 33, 0, 35, 8, 42, 3)
  } else if (material === 'wheat') {
    for (const x of [11, 31, 51]) {
      const y = x === 31 ? 20 : 29
      box(x - 1, y, 3, 58 - y, pine)
      shape('#f1c366', x - 7, y, x, y - 18, x + 7, y, x, y + 13)
      shape('#b89746', x, 55, x - 9, y + 9, x + 2, 46, x + 9, y + 10)
    }
  } else if (material === 'woodpile') {
    for (let i = 0; i < 3; i++) {
      const x = 6 + 9 * i
      const y = 45 - 14 * i
      box(x, y - 7, 52 - 18 * i, 15, dark)
      for (let j = 0; j < 3 - i; j++) oval(x + 8 + j * 18, y, 7, 7, pine)
    }
  } else if (material === 'cart' || material === 'crate') {
    box(9, 8, 46, 47, dark)
    box(13, 12, 38, 39, oak)
    for (let i = 0; i < 4; i++) box(13, 12 + i * 12, 38, 3, pine)
    if (material === 'cart') for (const x of [19, 45]) oval(x, 50, 11, 11, iron)
    else shape(pine, 12, 12, 19, 12, 52, 44, 52, 51, 45, 51, 12, 18)
  } else if (material === 'tree') {
    box(28, 32, 9, 29, '#573f2a')
    box(29, 32, 4, 26, '#9d6938')
    foliage(21, 36, 14)
    foliage(44, 34, 14)
    foliage(33, 22, 17)
  } else if (material === 'bush') {
    shape('#504138', 29, 57, 16, 31, 30, 46, 34, 21, 36, 43, 49, 31, 35, 57)
    for (const [x, y] of [[18, 41], [45, 38], [26, 28], [38, 20]]) {
      for (const [color, h] of [['#293f35', y + 5], ['#455f44', y], ['#70845b', y - 6]] as const) {
        shape(color, x - 14, h, x - 4, h - 9, x + 5, h - 8, x + 14, h,
          x + 6, h - 1, x + 3, h + 5, x - 3, h, x - 10, h + 4)
      }
    }
  } else if (material === 'stonehead') {
    shape('#656661', 12, 59, 8, 18, 20, 3, 43, 4, 55, 16, 51, 58)
    shape('#a9a58e', 11, 21, 20, 3, 37, 4, 45, 19, 31, 26)
    shape('#938b76', 13, 29, 30, 35, 29, 53, 17, 48)
    shape('#393933', 12, 26, 30, 29, 29, 36, 18, 33)
    shape('#393933', 48, 25, 32, 29, 34, 36, 42, 33)
    shape('#d1c8a9', 31, 24, 34, 44, 25, 43)
    shape('#465734', 37, 8, 46, 2, 57, 15, 52, 31, 43, 18)
    shape('#758143', 3, 49, 19, 55, 30, 45, 27, 56, 43, 58, 55, 42, 54, 61, 11, 61)
  } else if (material === 'rock' || material === 'boulder') {
    if (material === 'rock') {
      ctx.translate(9, 10)
      ctx.scale(0.7, 0.7)
    }
    shape('#4d4c49', 4, 42, 14, 20, 38, 10, 53, 23, 60, 44, 43, 55, 15, 53)
    shape('#989894', 4, 42, 14, 20, 34, 31, 29, 51, 15, 50)
    shape('#c9c5af', 14, 20, 38, 10, 53, 23, 34, 31)
    shape('#72716e', 34, 31, 53, 23, 48, 42, 29, 51)
  } else {
    box(1, 12, 62, 41, '#53504b')
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++) {
        box(3 + j * 30, 13 + i * 13, 28, 11, '#a49a85')
        box(3 + j * 30, 13 + i * 13, 28, 3, '#e1cfac')
      }
  }
  return tile
}

const tiles = new Map<Material, HTMLCanvasElement[]>()
export function art(key: Material) {
  if (!tiles.has(key))
    tiles.set(
      key,
      Array.from({ length: key in terrainColors ? 6 : 1 }, (_, i) => tileArt(key, i + 1))
    )
  return tiles.get(key)!
}

export function groundTile(ctx: CanvasRenderingContext2D, kind: Ground, x: number, z: number, size: number) {
  const variant = (x * 17 + z * 23 + x * z * 13 + (x ^ z)) % 6
  ctx.drawImage(art(kind)[variant], x * size, z * size, size + 0.7, size + 0.7)
  if (kind === 'g') {
    const tone = Math.sin(x * 0.48 + z * 0.19) + Math.sin(z * 0.74 - x * 0.18) + Math.cos((x + z) * 1.2) * 0.4
    ctx.fillStyle = tone < 0 ? 'rgba(21,69,42,' + -tone * 0.08 + ')' : 'rgba(226,206,98,' + tone * 0.065 + ')'
    ctx.fillRect(x * size, z * size, size, size)
  }
}

const swatches = new Map<Ground | 'relief', ReturnType<typeof ridges>>()

export function swatch(kind: Ground, width: number, height: number, relief = false): ReturnType<typeof ridges> {
  const rows = kind === 'g' || kind === 'm' ? height : 6
  const key = kind === 'm' && relief ? 'relief' : kind
  const cached = swatches.get(key)
  if (cached && cached.texture.width >= width * cached.resolution && cached.texture.height >= rows * cached.resolution)
    return cached
  if (key === 'm') {
    const mountains = ridges(width, height)
    swatches.set(kind, mountains)
    return mountains
  }
  const base = key === 'relief' ? swatch('m', width, height) : undefined
  const texture = document.createElement('canvas')
  const resolution = base?.resolution ?? 8
  texture.width = width * resolution
  texture.height = rows * resolution
  const ctx = texture.getContext('2d')!
  if (base) {
    ctx.drawImage(base.texture, 0, 0)
    ctx.fillStyle = '#1524318a'
    ctx.fillRect(0, 0, texture.width, texture.height)
  } else {
    for (let z = 0; z < rows; z++)
      for (let x = 0; x < width; x++) groundTile(ctx, kind, x, z, resolution)
  }
  const sheet = { texture, resolution }
  swatches.set(key, sheet)
  return sheet
}

const roofs = new Map<Kind, HTMLCanvasElement>()

export function plan(kind: Kind) {
  const info = house(kind)
  if (!info) return art(kind)[0]
  const cached = roofs.get(kind)
  if (cached) return cached
  const tile = document.createElement('canvas')
  tile.width = tile.height = 192
  const ctx = tile.getContext('2d')!
  const timber = '#553e30'
  const cedar = '#cea372'
  const roof = '#' + info.roof.toString(16).padStart(6, '0')
  function box(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  box(8, 8, 179, 178, '#1a191871')
  box(6, 5, 180, 163, timber)
  box(10, 9, 172, 153, roof)
  box(10, 9, 86, 153, '#ffffff1a')
  box(96, 9, 86, 153, '#13191f49')
  for (let i = 0; i < 9; i++) {
    const x = 10 + i * 19
    box(x, 9, 2, 153, '#00000028')
    for (let z = 12 + (i % 2) * 19; z < 160; z += 38) box(x, z, 19, 2, '#ffffff20')
  }
  box(90, 5, 12, 160, '#00000044')
  box(91, 5, 9, 157, roof)
  box(91, 5, 4, 157, '#ffffff42')
  box(9, 6, 173, 4, '#ffffff4d')
  box(6, 154, 180, 6, '#f0c891')
  box(62, 162, 68, 28, timber)
  for (let i = 0; i < 3; i++) box(66, 164 + i * 9, 60, 7, cedar)
  box(54, 126, 84, 39, timber)
  box(57, 129, 78, 31, '#' + info.paint.toString(16).padStart(6, '0'))
  if (kind === 'store' || kind === 'bakery')
    for (let i = 0; i < 4; i++) box(61 + i * 19, 129, 12, 31, '#f0dfb8')
  box(54, 155, 84, 5, cedar)
  if (kind === 'greathall') {
    box(2, 76, 188, 55, timber)
    box(5, 79, 182, 49, roof)
    box(5, 79, 182, 24, '#ffffff20')
    for (let i = 0; i < 5; i++) box(5, 79 + i * 11, 182, 2, '#00000024')
    box(5, 102, 182, 4, '#b0cbda70')
    box(68, 29, 56, 56, timber)
    box(71, 32, 50, 50, '#ba9554')
    box(73, 34, 46, 46, roof)
    ctx.fillStyle = '#ffffff33'
    ctx.beginPath()
    ctx.moveTo(73, 80)
    ctx.lineTo(73, 34)
    ctx.lineTo(119, 34)
    ctx.fill()
    box(92, 53, 8, 8, '#ffe090')
  } else {
    box(135, 35, 30, 31, '#16151a66')
    box(129, 29, 29, 29, '#b8a48e')
    box(135, 35, 17, 17, '#2a2623')
  }
  roofs.set(kind, tile)
  return tile
}
