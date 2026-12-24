import * as T from 'three/webgpu'
import { attribute, wgslFn } from 'three/tsl'
import type { MapObject } from '../world.ts'
import { gust, gustShader } from './air.ts'
import { restVertex, shapePosition, shapeVertex, type ShapeBatch } from './batch.ts'
import { foliageMotion } from './foliage-motion.ts'
import { treeWear, type Instance, type Plant } from './geometry.ts'
import { cutHeight } from './props.ts'

export type Tree = Plant & { object: MapObject; base: number }

const bend = wgslFn<[T.Node, T.Node, T.Node]>(`
  fn swayTree(pos: vec3f, root: vec4f, clock: f32) -> vec3f {
    if (root.w == 0. || clock == 0.) { return pos; }
    let d = pos - root.xyz;
    let load = gustAt(root.xyz, clock - .16) - .4;
    let angle = root.w * (load + .065 * sin(3.7*clock + root.x - root.z - 17.*root.w));
    return pos + angle * vec3f(-.23*d.y, .23*d.x - .97*d.z, .97*d.y);
  }
  ${gustShader}
`)

export function canopy() {
  const motion = foliageMotion()
  const { clock } = motion
  const root = attribute('treeRoot', 'vec4')
  const position = bend(shapePosition, root, clock)
  const shear = new T.Matrix4()

  function bind(trees: Iterable<Tree>) {
    const batches: ShapeBatch[] = []
    const materials = new Map<T.Material, T.MeshStandardNodeMaterial>()
    for (const { object: { x, z, kind }, parts, base } of trees) {
      const pivot = kind === 'bush' ? base : base + cutHeight
      const flex = kind === 'aspen' ? .095 : kind === 'fir' ? .045 : .06
      for (const { mesh, index } of parts) {
        if (!mesh.castShadow) continue
        const geometry = mesh.geometry
        let roots = geometry.getAttribute('treeRoot')
        if (!roots) {
          batches.push(mesh)
          roots = new T.InstancedBufferAttribute(new Float32Array(geometry.instanceCount * 4), 4)
          geometry.setAttribute('treeRoot', roots)
          mesh.boundsPadding = .35
          mesh.boundingBox = mesh.boundingSphere = null
          let material = materials.get(mesh.material)
          if (!material) {
            material = (mesh.material as T.MeshStandardNodeMaterial).clone()
            material.positionNode = position
            if (material.side === T.DoubleSide) motion.bind(material, position, bend(restVertex, root, motion.previous))
            material.colorNode = treeWear
            materials.set(mesh.material, material)
          }
          mesh.material = material
        }
        const height = geometry.getAttribute('shapeOrigin').getY(index) - pivot
        const weight = kind === 'fir' || kind === 'spruce' ? 1
          : mesh.primitive instanceof T.BoxGeometry ? .35 : .35 + .65 * T.MathUtils.smoothstep(height, 0, 3.6)
        roots.setXYZW(index, x, pivot, z, kind === 'bush' ? .14 : flex * weight)
      }
    }
    return { batches, position: bend(shapeVertex, root, clock), motion }
  }

  function bendPart(matrix: T.Matrix4, { mesh, index }: Instance) {
    const roots = mesh.geometry.getAttribute('treeRoot')
    const time = clock.value
    if (!time || !roots) return
    const x = roots.getX(index), y = roots.getY(index), z = roots.getZ(index), flex = roots.getW(index)
    const load = gust(x, z, time - .16) - .4
    const angle = flex * (load + .065 * Math.sin(3.7 * time + x - z - 17 * flex))
    const dx = -.23 * angle, dz = .97 * angle
    shear.set(1, dx, 0, -dx * y, -dx, 1, -dz, dx * x + dz * z, 0, dz, 1, -dz * y, 0, 0, 0, 1)
    matrix.premultiply(shear)
  }

  return { bind, clock, bendPart, motion }
}
