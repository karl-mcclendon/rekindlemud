import {
  Bone,
  BoxGeometry,
  BufferGeometry,
  Color,
  Euler,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix4,
  MeshStandardNodeMaterial,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Uint16BufferAttribute,
  Vector3,
  DoubleSide,
} from 'three/webgpu'

export type Point = [number, number, number]
type Section = [y: number, radiusX: number, radiusZ: number, z?: number, offsetX?: number]

export const shade = (color: number, light: number) => new Color(color).multiplyScalar(light).getHex()
const cube = new BoxGeometry().toNonIndexed().getAttribute('position')
const facet = new IcosahedronGeometry(1).getAttribute('position')
const paletteSize = 24

export class Rig {
  bones: Joint[] = []
  positions: number[] = []
  colors: number[] = []
  indices: number[] = []
  weights: number[] = []

  geometry(base?: BufferGeometry) {
    const geometry = new BufferGeometry()
    function add(name: string, values: number[], size: number, Attribute = Float32BufferAttribute) {
      const source = base?.getAttribute(name).array
      const offset = source?.length ?? 0
      const attribute = new Attribute(offset + values.length, size)
      if (source) attribute.array.set(source)
      attribute.array.set(values, offset)
      geometry.setAttribute(name, attribute)
    }
    add('position', this.positions, 3)
    add('color', this.colors, 3)
    add('skinIndex', this.indices, 4, Uint16BufferAttribute)
    add('skinWeight', this.weights, 4)
    geometry.computeVertexNormals()
    this.positions = []
    this.indices = []
    this.weights = []
    this.colors = []
    return geometry
  }

  mesh(base?: BufferGeometry) {
    const material = new MeshStandardNodeMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.96,
      side: DoubleSide,
    })
    const model = new SkinnedMesh(this.geometry(base), material)
    model.boundingSphere = new Sphere(new Vector3(0, 1, 0), 1.56)
    model.castShadow = model.receiveShadow = true
    model.add(this.bones[0])
    const palette = this.bones.slice()
    while (palette.length < paletteSize) palette.push(this.bones[0])
    model.bind(new Skeleton(palette))
    return model
  }
}

export class Joint extends Bone {
  private readonly rig: Rig
  private readonly slot: number
  private readonly rgb = new Color()

  constructor(parent: Rig | Joint, x: number, y: number, z: number) {
    super()
    this.rig = parent instanceof Rig ? parent : parent.rig
    this.slot = this.rig.bones.length
    this.rig.bones.push(this)
    this.position.set(x, y, z)
    if (parent instanceof Joint) parent.add(this)
  }

  private vertex(color: number, point: Point) {
    const { r, g, b } = this.rgb.setHex(color)
    this.rig.positions.push(...point)
    this.rig.colors.push(r, g, b)
    this.rig.indices.push(this.slot, 0, 0, 0)
    this.rig.weights.push(1, 0, 0, 0)
  }

  polygon(color: number, points: Point[]) {
    for (let k = 2; k < points.length; k++) {
      this.vertex(color, points[0])
      this.vertex(color, points[k - 1])
      this.vertex(color, points[k])
    }
  }

  strip(color: number, a: Point[], b: Point[], closed = true, end: Joint = this) {
    const edges = closed ? a.length : a.length - 1
    for (let i = 0; i < edges; i++) {
      const j = (i + 1) % a.length
      this.vertex(color, a[i])
      this.vertex(color, a[j])
      end.vertex(color, b[i])
      this.vertex(color, a[j])
      end.vertex(color, b[j])
      end.vertex(color, b[i])
    }
  }

  loft(color: number, x: number, sections: Section[], sides = 8, brightness = 1) {
    const first = this.rig.colors.length
    let previous: Point[] | null = null
    for (const [y, rx, rz, z = 0, offset = 0] of sections) {
      const ring = Array.from({ length: sides }, (_, i): Point => {
        const a = ((i + 0.5) * Math.PI * 2) / sides
        return [x + offset + Math.sin(a) * rx, y, z + Math.cos(a) * rz]
      })
      if (previous) this.strip(color, previous, ring)
      else this.polygon(color, [...ring].reverse())
      previous = ring
    }
    if (previous) this.polygon(color, previous)
    if (brightness !== 1) {
      for (let i = first; i < this.rig.colors.length; i++) this.rig.colors[i] *= brightness
    }
  }

  private solid(
    shape: typeof cube,
    color: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    tilt: number,
    pitch: number
  ) {
    const matrix = new Matrix4().makeRotationFromEuler(new Euler(pitch, 0, tilt))
    matrix.scale(new Vector3(sx, sy, sz)).setPosition(x, y, z)
    const p = new Vector3()
    for (let i = 0; i < shape.count; i++) {
      p.fromBufferAttribute(shape, i).applyMatrix4(matrix)
      this.vertex(color, [p.x, p.y, p.z])
    }
  }

  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0, pitch = 0) {
    this.solid(cube, color, x, y, z, w, h, d, tilt, pitch)
  }

  gem(color: number, x: number, y: number, z: number, rx: number, ry = rx, rz = rx, tilt = 0) {
    this.solid(facet, color, x, y, z, rx, ry, rz, tilt, 0)
  }
}
