import * as T from 'three/webgpu'
import { gust } from './air.ts'

const profiles = {
  hearth: { count: 12, spread: 0.328, depth: 0.328, width: 0.107, height: 0.59, sparks: 5 },
  campfire: { count: 10, spread: 0.196, depth: 0.196, width: 0.114, height: 0.554, sparks: 4 },
  forge: { count: 17, spread: 0.562, depth: 0.14, width: 0.161, height: 0.864, sparks: 7 },
  oven: { count: 6, spread: 0.18, depth: 0.054, width: 0.102, height: 0.305, sparks: 0 },
  lodge: { count: 8, spread: 0.264, depth: 0.072, width: 0.135, height: 0.615, sparks: 2 },
  candle: { count: 1, spread: 0, depth: 0, width: 0.044, height: 0.152, sparks: 0 },
}

export type FlameKind = keyof typeof profiles

export function flicker(t: number, x: number, z: number) {
  const phase = 1.87 * Math.round(x) + 3.57 * Math.round(z)
  return 1 + 0.105 * Math.sin(t * 8.1 + phase) + 0.076 * Math.sin(t * 15.7 + phase * 2.2)
}

export class FlameGeometry extends T.BufferGeometry {
  readonly kind: FlameKind
  private readonly vertices: T.BufferAttribute

  constructor(kind: FlameKind) {
    super()
    this.kind = kind
    const { count, sparks, height, spread } = profiles[kind]
    const indices: number[] = []
    const colors: number[] = []
    for (let i = 0; i < count; i++) {
      const start = i * 13
      for (let j = 0; j < 4; j++) {
        const a = start + j,
          b = start + ((j + 1) % 4)
        indices.push(a, b, b + 4, a, b + 4, a + 4, a + 4, b + 4, b + 8, a + 4, b + 8, a + 8, a + 8, b + 8, start + 12)
      }
      const hot = i % 3 === 0
      for (let j = 0; j < 4; j++) colors.push(1.5, hot ? 0.68 : 0.32, 0.025)
      for (let j = 0; j < 4; j++) colors.push(1.7, hot ? 0.98 : 0.46, hot ? 0.24 : 0.038)
      for (let j = 0; j < 4; j++) colors.push(1.4, hot ? 0.47 : 0.137, 0.013)
      colors.push(1.09, 0.064, 0.005)
    }
    for (let i = 0; i < sparks; i++) {
      const a = colors.length / 3
      indices.push(a, a + 1, a + 2, a, a + 2, a + 3)
      colors.push(0.93, 0.07, 0.003, 1, 0.38, 0.01, 1.6, 0.86, 0.134, 1, 0.33, 0.012)
    }
    this.vertices = new T.BufferAttribute(new Float32Array(colors.length), 3).setUsage(T.DynamicDrawUsage)
    this.setAttribute('position', this.vertices)
    this.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    this.setIndex(indices)
    this.animate(0, 0, 0)
    this.computeVertexNormals()
    this.boundingSphere = new T.Sphere(new T.Vector3(0, height, 0), height * 1.5 + spread)
  }

  animate(time: number, x: number, z: number) {
    const { count, spread, depth, width, height, sparks } = profiles[this.kind]
    const candle = this.kind === 'candle'
    const round = this.kind === 'hearth' || this.kind === 'campfire'
    const wind = this.kind === 'hearth' ? gust(x, z, time) : 0
    const seed = 1.87 * x + 3.57 * z
    const pulse = flicker(time, x, z)
    const v = this.vertices
    let k = 0
    for (let i = 0; i < count; i++) {
      const angle = i * 2.4
      const u = i / count
      const radius = this.kind === 'hearth' ? 0.63 + 0.37 * u : Math.sqrt(u)
      const root = round ? radius * Math.cos(angle) : ((i + 0.5) * 2) / count - 1
      const rx = spread * root
      const rz = depth * Math.sin(angle) * (round ? radius : 1)
      const phase = seed + angle + time * (8.6 + 2.5 * Math.sin(i * 7.3))
      const beat = 0.31 * Math.sin(phase) + 0.18 * Math.sin(phase * 1.87 + angle)
      const size = candle ? 1 + 0.29 * beat : (0.89 - 0.31 * (round ? u : root * root)) * (pulse + beat)
      const h = height * size
      const sway = Math.sin(phase * 0.81) * 0.17 + Math.sin(phase * 1.46) * 0.11
      const dx = h * (sway - 0.09 * wind) - rx * (this.kind === 'campfire' ? 0.32 : 0.07)
      const dz = h * (0.49 * wind + 0.089 * Math.cos(phase * 0.69)) - rz * 0.11
      for (let j = 0; j < 3; j++) {
        const t = j === 0 ? 0 : j === 1 ? 0.31 : 0.67
        const bend = t * t
        const px = rx + dx * bend + t * (1 - t) * width * Math.cos(phase + 1.6)
        const pz = rz + dz * bend
        const y = t * h
        const r = width * (j === 0 ? 0.82 : j === 1 ? 1 - beat * 0.31 : 0.46)
        v.setXYZ(k++, px - r, y, pz)
        v.setXYZ(k++, px, y, pz + r * 0.73)
        v.setXYZ(k++, px + r, y, pz)
        v.setXYZ(k++, px, y, pz - r * 0.73)
      }
      v.setXYZ(k++, rx + dx, h, rz + dz)
    }
    for (let i = 0; i < sparks; i++) {
      const cycle = time * (0.62 + 0.23 * Math.cos(i * 7)) + i * 0.618 + seed
      const age = (cycle - Math.floor(cycle)) * 1.73
      const a = Math.floor(cycle) * 4.1 + i * 2.4
      const px = spread * 0.88 * Math.sin(a) + 0.083 * Math.sin(a + age * 4) - 0.12 * wind * age
      const pz = depth * Math.cos(a) + 0.49 * age * wind
      const y = height * (0.37 + age * (1.71 - 0.57 * age))
      const r = age < 1 ? 0.021 * Math.sin(age * Math.PI) : 0
      v.setXYZ(k++, px, y - r * 2.7, pz)
      v.setXYZ(k++, px - r, y, pz + r)
      v.setXYZ(k++, px, y + r * 1.8, pz)
      v.setXYZ(k++, px + r, y, pz - r)
    }
    v.needsUpdate = true
  }
}

export function flameMaterial() {
  return new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, forceSinglePass: true })
}

export function sceneryFlames(world: T.Group, camera: T.OrthographicCamera) {
  const visible: T.Mesh<FlameGeometry>[] = []
  const view = new T.Frustum()
  const matrix = new T.Matrix4()
  const position = new T.Vector3()

  function collect() {
    visible.length = 0
    world.traverseVisible(mesh => {
      if (mesh instanceof T.Mesh && !(mesh instanceof T.InstancedMesh) && mesh.geometry instanceof FlameGeometry) {
        mesh.updateWorldMatrix(true, false)
        visible.push(mesh)
      }
    })
  }
  collect()

  function animate(t: number) {
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    view.setFromProjectionMatrix(matrix, camera.coordinateSystem)
    let active = false
    for (const mesh of visible) {
      if (!view.intersectsObject(mesh)) continue
      position.setFromMatrixPosition(mesh.matrixWorld)
      mesh.geometry.animate(t, position.x, position.z)
      active = true
    }
    return active
  }
  return { collect, animate }
}
