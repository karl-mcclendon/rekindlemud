import * as T from 'three/webgpu'
import { attribute, positionGeometry, wgslFn } from 'three/tsl'
import { gustShader } from './air.ts'
import type { Point } from './geometry.ts'
import type { FoliageMotion } from './foliage-motion.ts'

const gust = wgslFn<[T.Node, T.Node, T.Node]>(`
  fn bendBranch(pos: vec3f, root: vec3f, clock: f32) -> vec3f {
    let force = gustAt(root, clock);
    let angle = (force - .38)*.18 + .014*sin(clock*5.7 + root.y*2.1 + root.z);
    let d = pos - root;
    let a = sin(angle);
    let b = cos(angle);
    return root + vec3f(d.x + .21*d.y*a, d.y*b + d.z*a, d.z*b - d.y*a);
  }
  ${gustShader}
`)

export function foliage(motion: FoliageMotion) {
  const material = new T.MeshStandardNodeMaterial({
    flatShading: true, roughness: 1, side: T.DoubleSide, vertexColors: true,
  })
  const anchor = attribute('anchor', 'vec3')
  motion.bind(material, gust(positionGeometry, anchor, motion.clock), gust(positionGeometry, anchor, motion.previous))
  return material
}

export function boughs() {
  const positions: number[] = [], anchors: number[] = [], colors: number[] = []
  const shade = new T.Color()

  function face(root: Point, points: Point[], color: T.ColorRepresentation) {
    shade.set(color)
    for (const p of points) {
      positions.push(...p)
      anchors.push(...root)
      colors.push(shade.r, shade.g, shade.b)
    }
  }

  function finish(group: T.Group, material: T.Material) {
    if (!positions.length) return
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geo.setAttribute('anchor', new T.Float32BufferAttribute(anchors, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geo.computeVertexNormals()
    const mesh = new T.Mesh(geo, material)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  return { face, finish }
}
