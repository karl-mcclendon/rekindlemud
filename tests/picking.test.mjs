import assert from 'node:assert/strict'
import test from 'node:test'
import { DoubleSide, Group, Matrix4, Vector3 } from 'three/webgpu'
import { actorFigure } from '../web/figures/actor.ts'
import { wildlife } from '../web/figures/wildlife.ts'
import { residentPicker } from '../web/picking.ts'
import { canopy } from '../web/town/canopy.ts'
import { resetSeed, Shapes } from '../web/town/geometry.ts'
import { woodcutting } from '../web/town/harvest.ts'
import { Projection } from '../web/town/projection.ts'
import { prop } from '../web/town/props.ts'
import { isTree, kinds } from '../web/world.ts'

const map = { objects: [], terrain: Array(24).fill('g'.repeat(24)) }
const width = 1440, height = 900
const view = new Projection(map)
view.follow({ x: 8, z: 8 }, 0, width, height)

function samples(mesh, matrix) {
  const { geometry } = mesh
  const count = Math.min(geometry.drawRange.count, geometry.index?.count ?? geometry.attributes.position.count)
  const triangles = new Map()
  const vertices = [new Vector3(), new Vector3(), new Vector3()]
  const normal = new Vector3(), edge = new Vector3()
  const forward = view.camera.getWorldDirection(new Vector3())
  for (let i = 0; i < count; i += 3) {
    for (let j = 0; j < 3; j++) {
      const index = geometry.index ? geometry.index.getX(i + j) : i + j
      mesh.getVertexPosition(index, vertices[j]).applyMatrix4(matrix)
    }
    const [a, b, c] = vertices
    normal.subVectors(b, a).cross(edge.subVectors(c, a))
    const facing = normal.dot(forward)
    if (Math.abs(facing) < 1e-9 || (facing > 0 && mesh.material.side !== DoubleSide)) continue
    const center = a.add(b).add(c).divideScalar(3)
    if (center.y < 0) continue
    const point = view.project(center.x, center.y, center.z)
    const joint = geometry.attributes.skinIndex?.getX(i) ?? 0
    if (!triangles.has(joint)) triangles.set(joint, [])
    triangles.get(joint).push(point)
  }
  const points = new Set()
  for (const group of triangles.values()) {
    for (const axis of ['x', 'y']) {
      group.sort((a, b) => a[axis] - b[axis])
      points.add(group[0])
      points.add(group.at(-1))
    }
  }
  return points
}

for (const [kind, index, shorn] of [['deer', 1], ['deer', 2], ['sheep', 1, false], ['sheep', 2, true], ['wolf', 1], ['boar', 1], ['bear', 1]]) {
  test(`picking follows the visible body of ${kind} ${index} from standing through the fall`, () => {
    const actor = { kind, id: 'n' + index, name: kind, x: 10, z: 10 }
    const body = { ...actor, id: 1, animal: actor.id }
    const live = actorFigure(actor, false)
    const dead = wildlife(kind, index)
    const figures = new Map(), bodies = new Map()
    const pick = residentPicker(view, figures, bodies)
    for (const fall of [0, .5, 1]) {
      const figure = fall ? dead : live
      figure.setShorn(!!shorn)
      figure.root.position.set(actor.x, 0, actor.z)
      const model = figure.root.children.find(child => child.isSkinnedMesh)
      figures.clear()
      if (fall) bodies.set(body.id, { body, figure })
      else figures.set(actor.id, { actor, exposed: true, position: view.project(actor.x, 2.15, actor.z), animal: live.animal })
      for (let facing = 0; facing < 8; facing++) {
        figure.root.rotation.y = facing * Math.PI / 4
        if (fall) dead.update(0, 0, false, undefined, fall)
        else live.update(.1, facing, false, false)
        figure.root.updateMatrixWorld(true)
        const points = samples(model, model.matrixWorld)
        assert.ok(points.size > 0)
        for (const p of points) {
          if (fall) figures.set('nearby', {
            actor: { kind: 'villager' }, exposed: true,
            position: { x: p.x, y: p.y - 36 * view.camera.zoom },
          })
          assert.equal(pick(p, width, height), fall ? body : actor, JSON.stringify({ kind, index, facing, fall, p }))
        }
        assert.equal(pick({ x: 500, y: 500 }, width, height), undefined)
      }
    }
    live.dispose()
    dead.dispose()
  })
}

for (const kind of kinds.filter(isTree)) {
  test(`picking covers the trunk and branches of ${kind} until felled`, () => {
    const tree = { kind, x: 10, z: 12 }
    const wood = woodcutting({ ...map, objects: [tree] }, view)
    const shapes = new Shapes()
    const scene = new Group()
    resetSeed(tree.x, tree.z, 713)
    const plant = shapes.plant(() => prop(shapes, kind, tree.x, tree.z))
    shapes.finish(scene)
    wood.registerPlant(tree, plant)
    wood.bindWind()
    const wind = canopy()
    const matrix = new Matrix4()
    for (const time of [0, 1, 3]) {
      wind.clock.value = time
      wood.update(time, time)
      const points = []
      for (const mesh of scene.children) {
        if (!mesh.castShadow || !mesh.isMesh || !mesh.geometry.isInstancedBufferGeometry) continue
        for (let index = 0; index < mesh.geometry.instanceCount; index++) {
          mesh.getMatrixAt(index, matrix)
          wind.bendPart(matrix, { mesh, index })
          points.push(...samples(mesh, matrix))
        }
      }
      assert.ok(points.length > 0)
      for (const p of points) {
        assert.equal(wood.treeAt(p.x, p.y), tree, JSON.stringify({ kind, time, p }))
      }
      assert.equal(wood.treeAt(500, 500), undefined)
      wood.sync([], [tree])
      for (const p of points) assert.equal(wood.treeAt(p.x, p.y), undefined)
      wood.sync([], [])
    }
  })
}
