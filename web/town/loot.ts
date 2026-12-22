import * as T from 'three/webgpu'
import { Joint, Rig } from '../figures/rig.ts'
import { heightAt } from '../elevation.ts'
import type { Drop, Tile } from '../protocol.ts'
import { wear } from './geometry.ts'
import type { Projection } from './projection.ts'

function pack() {
  const rig = new Rig()
  const g = new Joint(rig, 0, 0, 0)
  g.loft(0x907456, 0, [[.014, .254, .197], [.139, .29, .219], [.276, .217, .162, 0, -.025], [.338, .083, .061, 0, -.069]], 7)
  g.loft(0xa18b6b, -.069, [[.327, .081, .064], [.442, .146, .102, -.03, -.054]], 6)
  g.loft(0x493625, -.062, [[.311, .116, .093], [.365, .108, .084]], 7)
  g.box(0x523b27, -.028, .241, .161, .027, .226, .034, .32, -.51)
  g.box(0x493625, -.132, .261, .127, .024, .194, .033, -.58, -.47)
  return rig.geometry()
}

function cairn() {
  const rig = new Rig()
  const g = new Joint(rig, 0, 0, 0)
  g.loft(0x464955, 0, [[0, .412, .273], [.237, .356, .156], [1.035, .244, .129], [1.227, .159, .104, -.028, -.071]], 6)
  g.loft(0x696968, 0, [[1.031, .25, .136], [1.239, .166, .107, -.029, -.069]], 6)
  for (const s of [-1, 1]) {
    g.gem(0x635e5c, s * .266, .15, .044, .234, .211, .237)
  }
  g.box(0xa2957a, -.062, .761, .121, .035, .478, .021)
  for (const y of [.726, .904]) g.box(0xa2957a, .014, y, .121, .032, .217, .022, .803)
  g.box(0x5d3a2c, 0, .24, .241, .585, .293, .297)
  g.box(0x82523a, 0, .396, .241, .551, .075, .287)
  for (const x of [-.154, .154]) {
    g.box(0x482c23, x, .263, .241, .067, .356, .332)
    g.box(0x8b806c, x, .264, .407, .083, .061, .023)
  }
  return rig.geometry()
}

export function groundLoot(view: Projection) {
  const group = new T.Group()
  const material = new T.MeshStandardNodeMaterial({ vertexColors: true, flatShading: true, roughness: 1, side: T.DoubleSide })
  material.colorNode = wear
  const parcels = new T.InstancedMesh(pack(), material, 256)
  const stone = new T.Mesh(cairn(), material)
  parcels.count = 0
  stone.visible = false
  for (const mesh of [parcels, stone]) mesh.castShadow = mesh.receiveShadow = true
  group.add(parcels, stone)
  let piles: Drop[] = []
  let monument: Tile | null = null
  const model = new T.Matrix4().makeRotationY(.75)
  const position = new T.Vector3()

  function place(x: number, z: number) {
    return position.set(x, heightAt(view.map, x, z), z)
  }

  function sync(drops: Drop[], grave: Tile | null) {
    monument = grave
    stone.visible = !!grave
    if (grave) {
      stone.position.copy(place(grave.x - .094, grave.z + .079))
      stone.rotation.y = .68
    }
    if (drops === piles) return
    piles = drops
    parcels.count = drops.length
    drops.forEach(({ x, z }, i) => parcels.setMatrixAt(i, model.setPosition(place(x + .218, z - .093))))
    parcels.instanceMatrix.needsUpdate = true
    parcels.boundingSphere = null
  }

  function lootAt(point: { x: number; y: number }): Tile | undefined {
    if (!group.visible) return
    const zoom = view.camera.zoom
    if (monument) {
      const { x, y } = view.project(stone.position.x, stone.position.y + .535, stone.position.z)
      if (Math.abs(point.x - x) <= 16 * zoom && Math.abs(point.y - y) <= 26 * zoom &&
          !view.occluded(x, y, stone.position.y + .535)) return monument
    }
    let radius = Math.max(13, 17 * zoom)
    let pick: Tile | undefined
    for (let i = 0; i < piles.length; i++) {
      parcels.getMatrixAt(i, model)
      position.setFromMatrixPosition(model)
      const { x, y } = view.project(position.x, position.y + .226, position.z)
      const distance = Math.hypot(point.x - x, point.y - y)
      if (distance < radius && !view.occluded(x, y, position.y + .226)) {
        radius = distance
        pick = piles[i]
      }
    }
    if (pick) return { x: pick.x, z: pick.z }
  }

  return { group, sync, lootAt }
}
