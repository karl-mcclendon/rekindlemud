import * as T from 'three/webgpu'
import { output, vec4 } from 'three/tsl'
import type { Tile } from '../protocol.ts'
import { localTile, type MapObject } from '../world.ts'
import { hallStandard } from './great-hall.ts'
import { gust } from './air.ts'

function heraldry() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 512
  const g = canvas.getContext('2d')!
  const bone = '#f4e2ae'
  const bronze = '#c59551'
  function polygon(fill: string, ...points: [number, number][]) {
    g.beginPath()
    for (const [x, y] of points) g.lineTo(x, y)
    g.closePath()
    g.fillStyle = fill
    g.fill()
  }
  g.fillStyle = '#607648'
  g.fillRect(0, 0, 256, 512)
  for (const side of [-1, 1]) {
    g.save()
    g.translate(128, 0)
    g.scale(side, 1)
    g.fillStyle = '#39482e'
    g.fillRect(114, 0, 14, 512)
    g.fillStyle = bronze
    g.fillRect(109, 0, 3, 512)
    g.fillRect(103, 29, 1.4, 483)
    polygon('#4e6138', [0, 42], [98, 42], [0, 186])
    polygon('#4b6037', [0, 322], [98, 255], [98, 336], [0, 484])
    polygon(bronze, [0, 272], [91, 213], [66, 244], [0, 290])
    polygon(bone, [0, 225], [93, 73], [78, 142], [0, 247])
    polygon('#dac494', [2, 249], [95, 133], [83, 176], [2, 265])
    polygon(bone, [10, 266], [97, 170], [86, 204])
    polygon(bone, [0, 200], [28, 116], [13, 126], [0, 168])
    polygon('#ecd6a3', [0, 180], [24, 242], [0, 313])
    polygon(bronze, [0, 341], [89, 279], [82, 301], [0, 362])
    polygon(bronze, [0, 371], [68, 318], [57, 345], [0, 390])
    polygon(bronze, [0, 64], [13, 80], [0, 96])
    g.restore()
  }
  polygon('#423a2c', [112, 265], [149, 254], [134, 275], [153, 292], [122, 316])
  polygon(bone, [112, 257], [131, 261], [152, 277], [155, 305], [143, 294], [125, 320], [116, 284])
  polygon('#402f24', [127, 275], [146, 282], [133, 283])
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

export function standards(group: T.Group, halls: (MapObject & { y: number })[]) {
  const { x, y, z, width } = hallStandard
  const poles = halls.map(hall => {
    const axis = localTile(hall, 1, 0)
    return { ...localTile(hall, x, z), y: hall.y + y, dx: axis.x - hall.x, dz: axis.z - hall.z }
  })
  const cols = 20
  const rows = 14
  const vertices = (cols + 1) * (rows + 1)
  const slots = Math.min(36, poles.length)
  const positions = new T.BufferAttribute(new Float32Array(vertices * slots * 3), 3).setUsage(T.DynamicDrawUsage)
  const indices = []
  const uv = []
  const cloth: [number, number][] = []
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const u = i / cols
      const lip = i % 5 < 2 ? -0.04 : 0.09
      const end = 3.72 - 0.95 * Math.max(0, 1 - 3 * Math.abs(u - 0.5))
        - 0.13 * (1 + Math.sin(i * 17.52)) - (i % 6 === 1 ? 0.24 : 0)
      const v = j === 0 ? lip : j <= 10 ? j * 0.227 : 2.27 + (end - 2.27) * (j - 10) / 4
      cloth.push([2 * u - 1, v])
      uv.push(u, 1 - v / 3.83)
    }
  }
  for (let k = 0; k < slots; k++) {
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = k * vertices + j * (cols + 1) + i
        const b = a + cols + 1
        indices.push(a, b, a + 1, b, b + 1, a + 1)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', positions)
  geometry.setAttribute('uv', new T.Float32BufferAttribute(Array(slots).fill(uv).flat(), 2))
  const material = new T.MeshStandardNodeMaterial({ map: heraldry(), side: T.DoubleSide, roughness: 1, flatShading: true })
  material.outputNode = vec4(output.rgb, 0.39)
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  group.add(mesh)

  return (time: number, player: Tile) => {
    let visible = 0
    for (const pole of poles) {
      if (Math.abs(player.x - pole.x) > 22 || Math.abs(player.z - pole.z) > 22) continue
      const { dx, dz } = pole
      const crosswind = dz - 0.22 * dx
      for (let i = 0; i < vertices; i++) {
        const [u, v] = cloth[i]
        const f = Math.max(0, v / 3.72)
        const force = gust(pole.x, pole.z, time - v * 0.135)
        const wave = Math.sin(v * 2.84 - time * 5.32 + 0.54 * u + pole.z) + 0.41 * Math.sin(v * 5.1 - time * 7.16 - 1.46 * u)
        const tilt = force * 0.33 + 0.058 * wave
        const ripple = 0.044 * Math.sin(u * 9.7 + v + 0.42 * Math.sin(time * 3.2 - v)) + 0.03 * Math.cos(6 * u - 1.75 * v + 1.16 * time)
        const billow = Math.min(f * 8, 1) * (ripple + 0.08) + f * (0.16 * wave + 0.3 * force)
        const across = u * width / 2 + crosswind * v * Math.sin(tilt) * (0.35 + 0.37 * f)
        const lift = f * (0.08 * Math.sin(6 * u - v - time * 3.61) + 0.08 * wave)
        positions.setXYZ(visible * vertices + i, pole.x + dx * across - dz * billow,
          pole.y - v * Math.cos(tilt) + lift, pole.z + dz * across + dx * billow)
      }
      if (++visible === slots) break
    }
    geometry.setDrawRange(0, visible * rows * cols * 6)
    mesh.visible = visible > 0
    if (mesh.visible) geometry.computeVertexNormals()
    positions.needsUpdate = mesh.visible
  }
}
