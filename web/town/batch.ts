import * as T from 'three/webgpu'
import { attribute, Fn, mat4, normalLocal, positionGeometry, positionLocal, transformNormal, varying } from 'three/tsl'

export const shapeColumns = ['shapeX', 'shapeY', 'shapeZ', 'shapeOrigin']
const model = mat4(new T.JoinNode(shapeColumns.map(name => attribute(name, 'vec4')))).toVar()
export const restVertex = model.mul(positionGeometry).xyz
export const restPosition = varying(restVertex)
export const shapeVertex = model.mul(positionLocal).xyz
export const shapePosition = Fn(() => {
  normalLocal.assign(transformNormal(normalLocal, model))
  return shapeVertex
})()

const matrix = new T.Matrix4()
const box = new T.Box3()
const sphere = new T.Sphere()

export class ShapeBatch extends T.Mesh<T.InstancedBufferGeometry, T.Material> {
  readonly primitive: T.BufferGeometry
  readonly instanceMatrix: T.InstancedInterleavedBuffer
  boundsPadding = 0
  boundingBox: T.Box3 | null = null
  boundingSphere: T.Sphere | null = null

  constructor(primitive: T.BufferGeometry, material: T.Material, matrices: Float32Array, colors: Float32Array) {
    const geometry = new T.InstancedBufferGeometry()
    super(geometry, material)
    this.primitive = primitive
    if (!primitive.boundingSphere) primitive.computeBoundingSphere()
    geometry.boundingSphere = primitive.boundingSphere
    geometry.setIndex(primitive.index)
    for (const [name, data] of Object.entries(primitive.attributes)) geometry.setAttribute(name, data)
    this.instanceMatrix = new T.InstancedInterleavedBuffer(matrices, 16)
    geometry.instanceCount = this.instanceMatrix.count
    for (const [i, name] of shapeColumns.entries()) {
      geometry.setAttribute(name, new T.InterleavedBufferAttribute(this.instanceMatrix, 4, i * 4))
    }
    geometry.setAttribute('color', new T.InstancedBufferAttribute(colors, 3))
  }

  getColorAt(index: number, target: T.Color) {
    target.fromArray(this.geometry.attributes.color.array, index * 3)
  }

  getMatrixAt(index: number, target: T.Matrix4) {
    target.fromArray(this.instanceMatrix.array, index * 16)
  }

  setMatrixAt(index: number, value: T.Matrix4) {
    value.toArray(this.instanceMatrix.array, index * 16)
    this.instanceMatrix.needsUpdate = true
    this.boundingBox = this.boundingSphere = null
  }

  computeBoundingBox() {
    if (!this.primitive.boundingBox) this.primitive.computeBoundingBox()
    this.boundingBox = new T.Box3()
    for (let i = 0; i < this.geometry.instanceCount; i++) {
      this.getMatrixAt(i, matrix)
      this.boundingBox.union(box.copy(this.primitive.boundingBox!).applyMatrix4(matrix))
    }
    this.boundingBox.expandByScalar(this.boundsPadding)
  }

  computeBoundingSphere() {
    this.boundingSphere = new T.Sphere()
    for (let i = 0; i < this.geometry.instanceCount; i++) {
      this.getMatrixAt(i, matrix)
      this.boundingSphere.union(sphere.copy(this.primitive.boundingSphere!).applyMatrix4(matrix))
    }
    this.boundingSphere.radius += this.boundsPadding
  }

  override raycast(ray: T.Raycaster, hits: T.Intersection[]) {
    if (!this.boundingSphere) this.computeBoundingSphere()
    if (!ray.ray.intersectsSphere(sphere.copy(this.boundingSphere!).applyMatrix4(this.matrixWorld))) return
    const part = new T.Mesh(this.primitive, this.material)
    for (let i = 0; i < this.geometry.instanceCount; i++) {
      this.getMatrixAt(i, matrix)
      part.matrixWorld.multiplyMatrices(this.matrixWorld, matrix)
      const start = hits.length
      part.raycast(ray, hits)
      for (let j = start; j < hits.length; j++) {
        hits[j].object = this
        hits[j].instanceId = i
      }
    }
  }
}
