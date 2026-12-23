import * as T from 'three/webgpu'
import { gust } from './air.ts'

const profiles = {
  hearth: { count: 12, spread: 0.328, depth: 0.328, width: 0.107, height: 0.59, sparks: 2 },
  campfire: { count: 10, spread: 0.196, depth: 0.196, width: 0.105, height: 0.63, sparks: 2 },
  forge: { count: 12, spread: 0.547, depth: 0.126, width: 0.129, height: 0.55, sparks: 2 },
  oven: { count: 6, spread: 0.18, depth: 0.054, width: 0.102, height: 0.305, sparks: 0 },
  lodge: { count: 8, spread: 0.264, depth: 0.072, width: 0.135, height: 0.615, sparks: 2 },
  candle: { count: 1, spread: 0, depth: 0, width: 0.044, height: 0.152, sparks: 0 },
}

export type FlameKind = keyof typeof profiles

export function flicker(t: number, x: number, z: number) {
  const phase = 1.87 * Math.round(x) + 3.57 * Math.round(z)
  return 1 + 0.105 * Math.sin(t * 8.1 + phase) + 0.076 * Math.sin(t * 15.7 + phase * 2.2)
}

const diagonal = new T.Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2)
const across = [-1, -0.68, 0, 0.68, 1]
const activity = 0.62

export class FlameGeometry extends T.BufferGeometry {
  readonly kind: FlameKind
  private readonly steps: number
  private readonly vertices: T.BufferAttribute

  constructor(kind: FlameKind) {
    super()
    this.kind = kind
    const { count, sparks, height, spread } = profiles[kind]
    this.steps = kind === 'candle' ? 5 : 16
    const indices: number[] = []
    const colors: number[] = []
    for (let i = 0; i < count; i++) {
      const heat = kind === 'candle' ? 2.1 : 0.86 + 0.38 * Math.cos(i * 2.4)
      for (let j = 0; j <= this.steps; j++) {
        const t = j / this.steps
        const glow = heat * (1 - t ** 3) * (0.13 + 0.87 * T.MathUtils.smoothstep(t, 0, 0.18))
        const core = 1 - T.MathUtils.smoothstep(t, 0.22, 0.85)
        const ember = 0.76 * (1 - T.MathUtils.smoothstep(t, 0.22, 0.88))
        const smoke = 0.14 * T.MathUtils.smoothstep(t, 0.32, 0.75)
        for (const edge of across) {
          const a = colors.length / 3
          const b = a + across.length
          if (j < this.steps && edge < 1) indices.push(a, a + 1, b, b, a + 1, b + 1)
          const density = glow * (1 - Math.abs(edge)) ** 1.4
          colors.push(
            density * (ember + smoke),
            density * (ember * 0.4 * core + smoke * 0.77),
            density * (ember * 0.06 * core + smoke * 0.63)
          )
        }
      }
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

  animate(time: number, x: number, z: number, right = diagonal) {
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
      const phase = seed + angle + time * activity * (9 + 2.5 * Math.sin(i * 7.3))
      const beat = 0.21 * Math.sin(phase * 0.79) + 0.13 * Math.sin(phase * 1.37 + angle)
      const rise = 1 + activity * (pulse - 1 + beat)
      const size = candle ? 1 + 0.29 * beat : (0.99 - 0.46 * (round ? u : root * root)) * rise
      const h = height * size
      const dx = h * (0.12 * Math.sin(phase * 0.56) - 0.09 * wind) - rx * (round ? 0.35 : 0.25)
      const dz = h * (0.49 * wind + 0.08 * Math.cos(phase * 0.69)) - rz * 0.14
      const sway = candle ? width * 0.12 : Math.min(width * 0.82, h * 0.14)
      for (let j = 0; j <= this.steps; j++) {
        const t = j / this.steps
        const wave = phase - 9 * t
        const curl = Math.sin(wave) + 0.43 * Math.sin(1.83 * wave + angle)
        const px = rx + dx * t * t
        const pz = rz + dz * t * t
        const pinch = 1.23 * Math.cos(wave + 1.2) + 0.73 * Math.sin(1.67 * wave)
        const r = width * (0.75 + 0.37 * t) * (1 + 0.48 * t * pinch)
        for (const edge of across) {
          const w = r * edge + sway * t * curl
          v.setXYZ(k++, px + right.x * w, t * h, pz + right.z * w)
        }
      }
    }
    for (let i = 0; i < sparks; i++) {
      const cycle = time * (0.62 + 0.23 * Math.cos(i * 7)) + i * 0.618 + seed
      const age = (cycle - Math.floor(cycle)) * 1.73
      const a = Math.floor(cycle) * 4.1 + i * 2.4
      const px = spread * 0.88 * Math.sin(a) + 0.083 * Math.sin(a + age * 4) - 0.12 * wind * age
      const pz = depth * Math.cos(a) + 0.49 * age * wind
      const y = height * (0.37 + age * (1.71 - 0.57 * age))
      const r = age < 1 ? 0.012 * Math.sin(age * Math.PI) : 0
      v.setXYZ(k++, px, y - r * 2.7, pz)
      v.setXYZ(k++, px - r * right.x, y, pz - r * right.z)
      v.setXYZ(k++, px, y + r * 1.8, pz)
      v.setXYZ(k++, px + r * right.x, y, pz + r * right.z)
    }
    v.needsUpdate = true
  }
}

export function flameMaterial() {
  return new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    side: T.DoubleSide, forceSinglePass: true,
  })
}

export function sceneryFlames(world: T.Group, camera: T.OrthographicCamera) {
  const visible: T.Mesh<FlameGeometry>[] = []
  const view = new T.Frustum()
  const matrix = new T.Matrix4()
  const position = new T.Vector3()
  const right = new T.Vector3()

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
      right.setFromMatrixColumn(camera.matrixWorld, 0).transformDirection(matrix.copy(mesh.matrixWorld).invert())
      mesh.geometry.animate(t, position.x, position.z, right)
      active = true
    }
    return active
  }
  return { collect, animate }
}
