import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Box3, Group, Vector3 } from 'three'
import { dyes, garments, hairColors, palette, starterClothes } from '../web/clothing.ts'
import { actorFigure } from '../web/figures/actor.ts'
import { cloaks, createFigure, facialStyles, skins, styles } from '../web/figures/index.ts'
import { Joint, Rig } from '../web/figures/rig.ts'
import { wildlife } from '../web/figures/wildlife.ts'
import catalog from '../data/crafting.json' with { type: 'json' }

const defaultLook = { style: 0, cloak: 0, skin: 1 }
const wearables = [
  'boots',
  'gloves',
  'lantern',
  'leggings',
  'sleeves',
  'cloak',
  'belt',
  'bracer',
  'vest',
  'leather_cuirass',
  'cap',
  'shield',
  'diploma',
  'axe',
]
const residents = ['Gatewarden', 'Porter', 'Weaver', 'Scribe', 'Tutor', 'Keeper']

function appearance(geometry) {
  const { position, color } = geometry.attributes
  assert.equal(position.count, color.count)
  assert.ok(position.array.every(Number.isFinite), 'nonfinite vertex in character geometry')
  return createHash('sha256').update(position.array).update(color.array).digest('hex')
}

test('every appearance option changes the visible model', () => {
  const appearances = new Set()
  for (const style of styles.keys()) {
    for (const cloak of cloaks.keys()) {
      for (const skin of skins.keys()) {
        const figure = createFigure({ style, cloak, skin }, null, false)
        const body = figure.root.children.find((child) => child.isSkinnedMesh)
        const key = appearance(body.geometry)
        assert.ok(!appearances.has(key), JSON.stringify({ style, cloak, skin }))
        appearances.add(key)
        figure.dispose()
      }
    }
  }
  assert.equal(appearances.size, styles.length * cloaks.length * skins.length)
})

test('both figures support every haircut, facial hair and glasses combination', () => {
  assert.equal(styles.length, 7)
  assert.equal(facialStyles.length, 6)
  assert.equal(hairColors.length, 10)
  const models = new Set()
  function check(look) {
    const figure = createFigure(look, null, false)
    const key = appearance(figure.root.children.find(child => child.isSkinnedMesh).geometry)
    assert.ok(!models.has(key), JSON.stringify(look))
    models.add(key)
    figure.dispose()
  }
  for (const figure of [0, 1]) {
    for (const style of styles.keys()) {
      for (const facialHair of facialStyles.keys()) {
        for (const glasses of [0, 1, 2]) check({ ...defaultLook, figure, style, facialHair, glasses })
      }
    }
    for (let hair = 1; hair < hairColors.length; hair++) check({ ...defaultLook, figure, style: 1, hair })
  }
})

test('undressing exposes white cloth with distinct shoulder, waist and hip proportions', () => {
  function proportions(figure) {
    const avatar = createFigure({ ...defaultLook, figure, skin: 4 }, null, false)
    avatar.setGear([], {})
    avatar.update(0, 0, false, false)
    avatar.root.updateMatrixWorld(true)
    const body = avatar.root.children.find(node => node.isSkinnedMesh)
    const { position, color } = body.geometry.attributes
    const p = new Vector3()
    const shoulders = new Box3()
    const waist = new Box3()
    const hips = new Box3()
    for (let i = 0; i < position.count; i++) {
      if (Math.min(color.getX(i), color.getY(i), color.getZ(i)) < 0.5) continue
      body.getVertexPosition(i, p)
      if (p.y > 1.25 && p.y < 1.49) shoulders.expandByPoint(p)
      if (p.y > 1 && p.y < 1.15) waist.expandByPoint(p)
      if (p.y > 0.72 && p.y < 0.9) hips.expandByPoint(p)
    }
    avatar.dispose()
    const span = bounds => bounds.max.x - bounds.min.x
    assert.ok([shoulders, waist, hips].every(bounds => span(bounds) > 0))
    return { shoulders: span(shoulders), hipsToWaist: span(hips) / span(waist) }
  }
  const first = proportions(0)
  const second = proportions(1)
  assert.ok(second.shoulders < first.shoulders * 0.9)
  assert.ok(second.hipsToWaist > first.hipsToWaist * 1.1)
})

test('each shared swatch maps to one unique item per garment', () => {
  assert.equal(new Set(palette.map(dye => dye.color)).size, palette.length)
  assert.equal(new Set(palette.map(dye => dye.name)).size, palette.length)
  for (const slot of garments) {
    for (const dye of palette) assert.equal(dyes[slot][dye.ids[slot]], dye)
  }
})

test('worn clothes match creation, including dye zero, every layer combination and exchanged dyes', () => {
  const looks = new Set()
  for (const figure of [0, 1]) {
    const look = { ...defaultLook, style: 1, figure, facialHair: 1, glasses: 2 }
    const player = createFigure(look, null, true)
    const observer = actorFigure({ ...look, id: 'p1', name: 'Rowan', x: 0, z: 0 }, false)
    const [body, silhouette] = player.root.children.filter(node => node.isSkinnedMesh)
    const other = observer.root.children.find(node => node.isSkinnedMesh)
    const initial = appearance(body.geometry)
    const outfit = starterClothes(look)
    function wear(clothes) {
      player.setGear([], clothes)
      observer.setEquipment(false, { clothes, armor: {}, shield: false })
      const key = appearance(body.geometry)
      assert.equal(appearance(other.geometry), key)
      assert.equal(silhouette.geometry, body.geometry)
      assert.equal(body.skeleton.bones.length, 24)
      assert.ok(!looks.has(key), JSON.stringify({ figure, clothes }))
      looks.add(key)
      return key
    }
    for (let mask = 0; mask < (1 << garments.length); mask++) {
      const worn = Object.fromEntries(garments.filter((_, i) => mask & (1 << i)).map(slot => [slot, outfit[slot]]))
      wear(worn)
    }
    assert.equal(appearance(body.geometry), initial)
    for (const slot of garments) {
      for (let dye = 1; dye < dyes[slot].length; dye++) {
        const preview = createFigure({ ...look, [slot]: dye }, null, false)
        const worn = wear({ ...outfit, [slot]: dye })
        assert.equal(worn, appearance(preview.root.children.find(node => node.isSkinnedMesh).geometry))
        preview.dispose()
      }
    }
    player.setGear([], outfit)
    assert.equal(appearance(body.geometry), initial)
    player.dispose()
    observer.dispose()
  }
})

test('stowing a hooded cloak exposes the selected hair', () => {
  const covered = new Set()
  const exposed = new Set()
  for (const style of styles.keys()) {
    const look = { ...defaultLook, style, hair: 3 }
    const hooded = createFigure({ ...look, hood: true }, null, false)
    const uncovered = createFigure(look, null, false)
    const first = hooded.root.children.find(node => node.isSkinnedMesh)
    const second = uncovered.root.children.find(node => node.isSkinnedMesh)
    const before = appearance(first.geometry)
    covered.add(before)
    assert.notEqual(before, appearance(second.geometry))
    for (const figure of [hooded, uncovered]) figure.setGear([], {})
    assert.equal(appearance(first.geometry), appearance(second.geometry))
    exposed.add(appearance(first.geometry))
    hooded.setGear([], starterClothes(look))
    assert.equal(appearance(first.geometry), before)
    hooded.dispose()
    uncovered.dispose()
  }
  assert.equal(covered.size, 1)
  assert.equal(exposed.size, styles.length)
})

test('leather armor layers by region and replaces the hood and dyed boots until stowed', () => {
  const pieces = Object.entries(catalog.items).filter(([, item]) => item.armor)
  assert.equal(pieces.length, 18)
  for (const figure of [0, 1]) {
    const look = { ...defaultLook, figure, hood: true, style: 2 }
    const player = actorFigure({ ...look, id: 'p1', name: 'Rowan', x: 0, z: 0 }, true)
    const [body, silhouette] = player.root.children.filter(node => node.isSkinnedMesh)
    const outfit = starterClothes(look)
    function wear(armor, clothes = outfit) {
      player.setEquipment(false, { clothes, armor, shield: false })
      assert.equal(silhouette.geometry, body.geometry)
      return appearance(body.geometry)
    }
    const initial = wear({})
    const models = new Set([initial])
    for (const [id, item] of pieces) {
      const armor = { [item.armor.slot]: id }
      const key = wear(armor)
      assert.ok(!models.has(key), id)
      models.add(key)
      if (item.armor.slot === 'feet') assert.equal(wear(armor, { ...outfit, boots: 3 }), key)
      if (item.armor.slot === 'head') {
        const uncovered = createFigure({ ...look, hood: false, style: 4 }, null, false)
        uncovered.setGear([id], outfit)
        assert.equal(appearance(uncovered.root.children.find(node => node.isSkinnedMesh).geometry), key)
        uncovered.dispose()
      }
    }
    const leather = Object.fromEntries(pieces.filter(([, item]) => !item.armor.hardened).map(([id, item]) => [item.armor.slot, id]))
    const full = wear(leather)
    for (const [id, item] of pieces) {
      if (item.armor.hardened) assert.notEqual(wear({ ...leather, [item.armor.slot]: id }), full)
    }
    assert.equal(wear({}), initial)
    player.dispose()
  }
})

test('each town resident has a distinct appearance', () => {
  const appearances = new Set()
  for (const role of residents) {
    const figure = createFigure(defaultLook, role, false)
    const body = figure.root.children.find((child) => child.isSkinnedMesh)
    appearances.add(appearance(body.geometry))
    figure.dispose()
  }
  assert.equal(appearances.size, residents.length)
})

test('players, villagers and wildlife share a 24-matrix skinning palette without extra joints', () => {
  for (const role of [null, ...residents, 'deer', 'bear']) {
    const figure = role === 'deer' || role === 'bear' ? wildlife(role, 1) : createFigure(defaultLook, role, !role)
    if (!role) figure.setGear(wearables)
    const body = figure.root.children.find(node => node.isSkinnedMesh)
    const joints = body.getObjectsByProperty('isBone', true)
    const { bones, boneMatrices } = body.skeleton
    assert.equal(bones.length, 24)
    assert.equal(boneMatrices.length, 24 * 16)
    assert.ok(joints.every(joint => bones.includes(joint)))
    assert.ok(bones.slice(joints.length).every(joint => joint === bones[0]))
    assert.ok(body.geometry.attributes.skinIndex.array.every(index => index < joints.length))
    figure.dispose()
  }
})

test('padding keeps the last joint animated even when a rig exceeds the shared palette', () => {
  for (const count of [2, 25]) {
    const rig = new Rig()
    const root = new Joint(rig, 0, 0, 0)
    for (let i = 1; i < count; i++) new Joint(root, 0, 0, 0)
    const last = rig.bones.at(-1)
    last.box(0xffffff, 0, 0, 0, 1, 1, 1)
    const body = rig.mesh()
    assert.equal(rig.bones.length, count)
    assert.equal(body.skeleton.bones.length, Math.max(count, 24))
    const before = body.getVertexPosition(0, new Vector3())
    last.position.x = 3
    body.updateMatrixWorld()
    body.skeleton.update()
    assert.equal(body.skeleton.boneMatrices[(count - 1) * 16 + 12], 3)
    assert.equal(body.getVertexPosition(0, new Vector3()).x, before.x + 3)
    body.skeleton.dispose()
    body.geometry.dispose()
    body.material.dispose()
  }
})

test('each equipment slot is visible alone and with other items to both wearer and observers', () => {
  const player = createFigure(defaultLook, null, true)
  const observer = createFigure(defaultLook, null, false)
  const [body, silhouette] = player.root.children.filter((node) => node.isSkinnedMesh)
  const other = observer.root.children.find((node) => node.isSkinnedMesh)
  const appearances = new Set()
  player.root.traverse((node) => node.layers.set(1))
  const skeleton = body.skeleton
  const sets = [
    [],
    wearables,
    ...wearables.flatMap((id, i) => [
      [id],
      wearables.filter((other) => id !== other),
      ...wearables.slice(i + 1).map((other) => [id, other]),
    ]),
  ]
  for (const ids of sets) {
    player.setGear(ids)
    observer.setGear(ids)
    const worn = body.geometry
    const key = appearance(worn)
    assert.equal(key, appearance(other.geometry))
    assert.equal(silhouette.geometry, worn)
    assert.equal(skeleton, body.skeleton)
    assert.equal(body.layers.mask, 2)
    assert.equal(silhouette.layers.mask, 2)
    player.setGear([...ids, ...ids.slice().reverse(), 'unrecognized'])
    assert.equal(body.geometry, worn)
    appearances.add(key)
  }
  assert.equal(appearances.size, sets.length)
  player.dispose()
  observer.dispose()
})

test('equipment changes release retired geometry and restore the original', () => {
  const player = createFigure(defaultLook, null, true)
  const body = player.root.children.find((node) => node.isSkinnedMesh)
  const bare = body.geometry
  let disposed = 0
  player.setGear(['boots'])
  body.geometry.addEventListener('dispose', () => disposed++)
  player.setGear(['boots'])
  assert.equal(disposed, 0)
  player.setGear(wearables)
  assert.equal(disposed, 1)
  body.geometry.addEventListener('dispose', () => disposed++)
  player.setGear([])
  assert.equal(disposed, 2)
  assert.equal(body.geometry, bare)
  player.dispose()
})

test('crafted gear matches the observer model and each attack reaches its target', () => {
  const actor = { ...defaultLook, x: 4, z: 5, id: 'p1', name: 'Eira' }
  const player = actorFigure(actor, true)
  const observer = actorFigure(actor, false)
  const [body, silhouette] = player.root.children.filter(node => node.isSkinnedMesh)
  const other = observer.root.children.find(node => node.isSkinnedMesh)
  const first = body.geometry.attributes.position.count
  const point = new Vector3()
  const outfits = new Set()
  for (const weapon of ['axe', 'knife', 'shears', 'pickaxe', 'sword', 'spear']) {
    const gear = { weapon: weapon === 'axe' ? undefined : weapon, shield: true, armor: { torso: 'leather_cuirass' }, clothes: starterClothes(actor) }
    player.setEquipment(weapon === 'axe', gear)
    observer.setEquipment(weapon === 'axe', gear)
    const model = appearance(body.geometry)
    assert.equal(appearance(other.geometry), model)
    assert.equal(silhouette.geometry, body.geometry)
    outfits.add(model)
    const reach = weapon === 'spear' ? 2 : 1
    function pose(progress) {
      player.update(1 / 60, 0, false, false, undefined, progress)
      player.root.updateMatrixWorld()
      let nearest = Infinity
      for (let i = first; i < body.geometry.attributes.position.count; i++) {
        body.getVertexPosition(i, point)
        assert.ok(point.y > 0 && silhouette.boundingSphere.containsPoint(point), weapon)
        nearest = Math.min(nearest, Math.hypot(point.x, point.z - reach))
      }
      return nearest
    }
    const rest = pose(0)
    assert.ok(rest > 0.3)
    for (let i = 1; i < 10; i++) {
      const distance = pose(i / 10)
      if (i === 5) assert.ok(distance < 0.2, weapon)
    }
    assert.equal(pose(1), rest)
  }
  assert.equal(outfits.size, 6)
  player.dispose()
  observer.dispose()
})

test('the axe clears the head, strikes the trunk and returns to rest on both reaches', () => {
  const figure = createFigure(defaultLook, null, true)
  const [body, silhouette] = figure.root.children.filter(node => node.isSkinnedMesh)
  const first = body.geometry.attributes.position.count
  figure.setGear(['axe'])
  const point = new Vector3()
  for (const diagonal of [false, true]) {
    const distance = diagonal ? Math.SQRT2 : 1
    function pose(elapsed) {
      figure.update(1 / 60, 0, false, false, false, { elapsed, diagonal })
      figure.root.updateMatrixWorld()
      let top = 0
      let gap = Infinity
      for (let i = first; i < body.geometry.attributes.position.count; i++) {
        body.getVertexPosition(i, point)
        top = Math.max(top, point.y)
        gap = Math.min(gap, Math.hypot(point.x, point.z - distance))
        assert.ok(silhouette.boundingSphere.containsPoint(point))
      }
      return { top, gap }
    }
    const idle = pose(0)
    assert.ok(idle.top < 1.9)
    assert.ok(pose(0.36).top > 2.3)
    assert.ok(pose(0.55).gap < 0.14)
    assert.deepEqual(pose(0.9), idle)
  }
  figure.dispose()
})

test('animated actors stay grounded while world movement controls their position', () => {
  for (const role of [null, ...residents]) {
    const figure = createFigure(defaultLook, role, !role)
    if (!role) figure.setGear(wearables)
    const origin = new Vector3(-3, 1, 4)
    figure.root.position.copy(origin)
    figure.root.rotation.y = Math.PI / 4
    const meshes = figure.root.children.filter((child) => child.isSkinnedMesh)
    assert.equal(meshes.length, role ? 1 : 2)
    const [body, silhouette] = meshes
    for (let frame = 0; frame < 42; frame++) {
      figure.update(1 / 30, frame / 30, frame > 0 && frame < 32, frame > 16)
      figure.root.updateMatrixWorld(true)
      body.computeBoundingBox()
      const { min, max } = body.boundingBox
      assert.ok(min.y > -0.01 && min.y < 0.07)
      assert.ok(max.y > 1.8 && max.y < 2.12)
      assert.deepEqual(figure.root.position, origin)
      if (silhouette) {
        silhouette.computeBoundingBox()
        assert.deepEqual(silhouette.boundingBox, body.boundingBox)
      }
    }
    figure.dispose()
  }
})

function checkGround(figure, ground) {
  const body = figure.root.children.find((node) => node.isSkinnedMesh)
  const ring = figure.root.children.find((node) => !node.isSkinnedMesh)
  const p = new Vector3()
  const x = 2
  const north = 0
  assert.ok(ground(x, north) > ground(x, north + 2))
  for (const z of [north - 1, north, north + 1, north + 2, north + 3]) {
    for (let bearing = 0; bearing < 8; bearing++) {
      figure.root.position.set(x, ground(x, z), z)
      figure.root.rotation.y = bearing * Math.PI / 4
      figure.update(1 / 60, 0, false, false)
      figure.root.updateMatrixWorld(true)
      for (let i = 0; i < ring.geometry.attributes.position.count; i++) {
        ring.getVertexPosition(i, p).applyMatrix4(ring.matrixWorld)
        const gap = p.y - ground(p.x, p.z)
        assert.ok(gap > 0 && gap < 0.05)
      }
      let bottom = Infinity
      for (let i = 0; i < body.geometry.attributes.position.count; i++) {
        body.getVertexPosition(i, p).applyMatrix4(body.matrixWorld)
        bottom = Math.min(bottom, p.y - ground(p.x, p.z))
      }
      assert.ok(bottom > 0 && bottom < 0.03)
    }
  }
}

test('both figures and their rings follow slopes in boots and bare feet', () => {
  const ground = (_, z) => Math.min(1, Math.max(0, (3.5 - z) / 3))
  for (const figure of [0, 1]) {
    const avatar = createFigure({ ...defaultLook, figure }, null, true, ground)
    checkGround(avatar, ground)
    avatar.setGear([], {})
    checkGround(avatar, ground)
    avatar.setGear(wearables)
    checkGround(avatar, ground)
    avatar.dispose()
  }
})

function checkRelease(figure) {
  const scene = new Group()
  scene.add(figure.root)
  const resources = new Map()
  resources.set(figure.root.children.find((node) => node.isSkinnedMesh).geometry, 0)
  figure.setGear?.(wearables)
  for (const child of figure.root.children) {
    resources.set(child.material, 0)
    resources.set(child.geometry, 0)
    if (child.skeleton && !child.skeleton.boneTexture) {
      child.skeleton.computeBoneTexture()
      resources.set(child.skeleton.boneTexture, 0)
    }
  }
  for (const resource of resources.keys()) {
    resource.addEventListener('dispose', () => resources.set(resource, resources.get(resource) + 1))
  }
  figure.dispose()
  assert.equal(scene.children.length, 0)
  for (const count of resources.values()) assert.equal(count, 1)
}

test('leaving the world releases shared model resources exactly once', () => {
  checkRelease(createFigure(defaultLook, null, true))
})

test('skinning brings the blade across the carcass above the ground and returns to standing', () => {
  for (const tool of ['axe', 'knife', 'sword']) {
    const figure = createFigure(defaultLook, null, false)
    figure.setGear([tool])
    const model = figure.root.children.find(node => node.isSkinnedMesh)
    const hand = model.skeleton.bones.find(b => b.position.y === -0.297)
    const point = new Vector3()
    for (const elapsed of [0, 0.63, 0.92, 1.25, 2]) {
      figure.update(0.1, 0, false, false, false, { elapsed, skinning: true, diagonal: true })
      figure.root.updateMatrixWorld()
      if (!elapsed || elapsed === 2) {
        assert.ok(model.skeleton.bones[0].position.y > 0.85)
        continue
      }
      hand.localToWorld(tool === 'axe' ? point.set(0, 0.49, 0.238) : point.set(0, tool === 'knife' ? 0.46 : 0.89, 0))
      assert.ok(Math.abs(point.x) < 0.25 && point.y > 0.2 && point.y < 0.65 && point.z > 1, tool)
    }
    figure.dispose()
  }
})

test('shearing removes just the fleece from the moving sheep and its carcass', () => {
  const figure = wildlife('sheep', 1)
  const mesh = figure.root.children.find(node => node.isSkinnedMesh)
  const { geometry } = mesh
  const full = geometry.attributes.position.count
  const point = new Vector3()
  for (const shorn of [true, false]) {
    figure.setShorn(shorn)
    const count = Math.min(full, geometry.drawRange.count)
    assert.equal(count < full, shorn)
    assert.ok(count > full / 2)
    for (let frame = 0; frame <= 16; frame++) {
      const fall = frame / 16
      figure.update(.05, 1, false, undefined, fall)
      figure.root.updateMatrixWorld()
      const bounds = new Box3()
      for (let i = 0; i < count; i++) bounds.expandByPoint(mesh.getVertexPosition(i, point))
      assert.ok(Math.abs(bounds.min.y) < .03, JSON.stringify({ shorn, fall, bounds }))
      if (!fall) assert.equal(bounds.max.x > .45, !shorn)
    }
  }
  figure.dispose()
})

test('returning wildlife and its ground shadow fade in together', () => {
  for (const kind of ['deer', 'bear', 'sheep']) {
    const figure = actorFigure({ id: 'n1', name: kind, kind, x: 0, z: 0 }, false)
    const [body, shadow] = figure.root.children
    assert.equal(body.material.transparent, false)
    for (const [elapsed, opacity] of [[0, 0], [0.4, 0.5], [0.8, 1]]) {
      assert.equal(figure.appear(elapsed), opacity < 1)
      assert.equal(body.material.opacity, opacity)
      assert.equal(shadow.material.opacity, opacity)
      assert.equal(body.material.transparent, opacity < 1)
      assert.equal(!!body.material.castShadowNode, opacity < 1)
    }
    figure.dispose()
  }
})

test('falling wildlife folds to ground level inside its culling volume', () => {
  for (const [kind, index] of [['deer', 1], ['deer', 2], ['bear', 1]]) {
    const figure = wildlife(kind, index)
    const body = figure.root.children.find(node => node.isSkinnedMesh)
    const point = new Vector3()
    for (let frame = 0; frame <= 12; frame++) {
      figure.update(0.02, frame * 0.02, false, undefined, frame / 12)
      figure.root.updateMatrixWorld()
      let floor = Infinity
      let top = 0
      for (let i = 0; i < body.geometry.attributes.position.count; i++) {
        body.getVertexPosition(i, point)
        assert.ok(body.boundingSphere.containsPoint(point), kind)
        floor = Math.min(floor, point.y)
        top = Math.max(top, point.y)
      }
      assert.ok(floor > -0.01 && floor < 0.05, kind)
      if (frame === 0) assert.ok(top > 1.5, kind)
      if (frame === 12) assert.ok(top < 1.2, kind)
    }
    figure.dispose()
  }
})

test('wildlife variants take grounded strides and release their rigs when culled', () => {
  const appearances = new Set()
  const point = new Vector3()
  for (const kind of ['deer', 'bear', 'sheep']) {
    for (const index of [1, 2]) {
      const figure = wildlife(kind, index)
      const body = figure.root.children.find((child) => child.isSkinnedMesh)
      appearances.add(appearance(body.geometry))
      const vertices = body.geometry.attributes.position
      const feet = Array.from({ length: vertices.count }, (_, i) => i).filter((i) => vertices.getY(i) < 0.01)
      const stride = kind === 'deer' ? 0.35 : 0.5
      let lift = 0
      for (let frame = 0; frame < 60; frame++) {
        const moving = frame > 0 && frame < 45
        if (moving) figure.root.position.z += 1 / (30 * stride)
        figure.update(1 / 30, frame / 30, moving)
        figure.root.updateMatrixWorld(true)
        let lowest = Infinity
        for (const i of feet) {
          body.getVertexPosition(i, point)
          lowest = Math.min(lowest, point.y)
          lift = Math.max(lift, point.y)
        }
        assert.ok(lowest > 0 && lowest < 0.02)
      }
      assert.ok(lift > 0.1)
      checkRelease(figure)
    }
  }
  assert.equal(appearances.size, 6)
})
