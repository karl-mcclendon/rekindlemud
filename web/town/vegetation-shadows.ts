import * as T from 'three/webgpu'
import { minHeight } from '../elevation.ts'
import { shapeColumns, type ShapeBatch } from './batch.ts'
import { SUN } from './world.ts'

export type Canopy = { batches: ShapeBatch[]; position: T.Node }

const visibleLayer = 1
const shadowLayer = 2
const travel = 0.75
const windMargin = 0.55
const filterMargin = 0.18
const stride = 20
const matrix = new T.Matrix4()
const sphere = new T.Sphere()

function indexedPositions(primitive: T.BufferGeometry) {
  const source = primitive.attributes.position
  const positions: number[] = [], indices: number[] = []
  const lookup = new Map<string, number>()
  for (let i = 0; i < (primitive.index?.count ?? source.count); i++) {
    const j = primitive.index ? primitive.index.getX(i) : i
    const x = source.getX(j), y = source.getY(j), z = source.getZ(j)
    const key = [x, y, z].join(',')
    if (!lookup.has(key)) {
      lookup.set(key, lookup.size)
      positions.push(x, y, z)
    }
    indices.push(lookup.get(key)!)
  }
  return {
    position: new T.Float32BufferAttribute(positions, 3),
    index: new T.Uint16BufferAttribute(indices, 1),
  }
}

function shadowBatch(source: ShapeBatch, primitive: ReturnType<typeof indexedPositions>, material: T.Material) {
  const count = source.geometry.instanceCount
  const buffer = new T.InstancedInterleavedBuffer(new Float32Array(stride * count), stride)
  const geometry = new T.InstancedBufferGeometry()
  geometry.setIndex(primitive.index)
  geometry.setAttribute('position', primitive.position)
  for (const [i, name] of [...shapeColumns, 'treeRoot'].entries()) {
    geometry.setAttribute(name, new T.InterleavedBufferAttribute(buffer, 4, i * 4))
  }
  const mesh = new T.Mesh(geometry, material)
  mesh.layers.set(shadowLayer)
  mesh.castShadow = true
  mesh.frustumCulled = mesh.matrixAutoUpdate = false
  source.add(mesh)

  const ranges = new Float32Array(6 * count)
  const selected = new Int32Array(count)
  const roots = source.geometry.attributes.treeRoot.array
  const matrices = source.instanceMatrix.array

  function project(axes: T.Vector3[], ray: T.Vector3) {
    selected.fill(-1)
    for (let i = 0; i < count; i++) {
      source.getMatrixAt(i, matrix)
      sphere.copy(source.primitive.boundingSphere!).applyMatrix4(matrix).applyMatrix4(source.matrixWorld)
      const radius = sphere.radius + windMargin
      const length = Math.max(0, (sphere.center.y + radius - minHeight + 1) / -ray.y)
      for (let j = 0; j < axes.length; j++) {
        const center = sphere.center.dot(axes[j])
        const delta = length * ray.dot(axes[j])
        ranges[i * 6 + j * 2] = center + Math.min(0, delta) - radius
        ranges[i * 6 + j * 2 + 1] = center + Math.max(0, delta) + radius
      }
    }
  }

  function select(limits: Float64Array) {
    let size = 0, changed = false
    for (let i = 0, k = 0; i < count; i++, k += 6) {
      if (ranges[k] > limits[1] || ranges[k + 1] < limits[0] ||
          ranges[k + 2] > limits[3] || ranges[k + 3] < limits[2] ||
          ranges[k + 4] > limits[5] || ranges[k + 5] < limits[4]) continue
      if (selected[size] !== i) {
        changed = true
        selected[size] = i
        for (let j = 0; j < 16; j++) buffer.array[size * stride + j] = matrices[i * 16 + j]
        for (let j = 0; j < 4; j++) buffer.array[size * stride + 16 + j] = roots[i * 4 + j]
      }
      size++
    }
    if (size > geometry.instanceCount) changed = true
    geometry.instanceCount = size
    mesh.visible = size > 0
    if (changed) {
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0, size * stride)
      buffer.needsUpdate = true
    }
  }
  return { mesh, project, select }
}

export function vegetationShadows(camera: T.OrthographicCamera, sun: T.DirectionalLight, canopy: Canopy) {
  camera.layers.enable(visibleLayer)
  sun.shadow.camera.layers.enable(shadowLayer)
  const primitives = new Map<T.BufferGeometry, ReturnType<typeof indexedPositions>>()
  const materials = new Map<T.Side, T.MeshBasicNodeMaterial>()
  type Batch = { source: ShapeBatch; version: number; shadow?: ReturnType<typeof shadowBatch> }
  const batches = canopy.batches.map((source): Batch => {
    source.layers.set(visibleLayer)
    return { source, version: -1 }
  })
  const eye = new T.Vector3(Infinity, 0, 0)
  const ray = new T.Vector3().copy(SUN).normalize().negate()
  const limits = new Float64Array(6)
  const axes: T.Vector3[] = []
  let width = 0, height = 0

  return (lightMoved: boolean) => {
    const right = camera.right / camera.zoom, top = camera.top / camera.zoom
    const refresh = lightMoved || width !== right || height !== top || eye.distanceToSquared(camera.position) > travel * travel
    if (refresh) {
      eye.copy(camera.position)
      width = right
      height = top
      if (!axes.length) {
        axes.push(new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0),
          new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1),
          camera.getWorldDirection(new T.Vector3()).cross(ray).normalize())
      }
      for (const [j, axis] of axes.entries()) {
        const center = axis.dot(eye)
        const extent = Math.abs(axis.dot(axes[0])) * width + Math.abs(axis.dot(axes[1])) * height
        limits[j * 2] = center - extent - travel - filterMargin
        limits[j * 2 + 1] = center + extent + travel + filterMargin
      }
    }
    const light = sun.shadow.getFrustum()
    for (const batch of batches) {
      const { source } = batch
      const version = source.instanceMatrix.version
      const changed = version !== batch.version
      if (!refresh && !changed) continue
      batch.version = version
      if (changed && batch.shadow) batch.shadow.project(axes, ray)
      if (!light.intersectsObject(source)) {
        if (batch.shadow) batch.shadow.mesh.visible = false
        continue
      }
      if (!batch.shadow) {
        const { primitive, material } = source
        const side = material.shadowSide ?? material.side
        if (!primitives.has(primitive)) primitives.set(primitive, indexedPositions(primitive))
        if (!materials.has(side)) {
          const shadow = new T.MeshBasicNodeMaterial({ side })
          shadow.positionNode = canopy.position
          materials.set(side, shadow)
        }
        batch.shadow = shadowBatch(source, primitives.get(primitive)!, materials.get(side)!)
        batch.shadow.project(axes, ray)
      }
      batch.shadow.select(limits)
    }
  }
}
