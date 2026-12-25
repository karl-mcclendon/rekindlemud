import {
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  GreaterDepth,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PCFSoftShadowMap,
  RingGeometry,
  Scene,
  SkinnedMesh,
} from 'three/webgpu'
import { createRenderer, disposeRenderer } from '../gpu.ts'
import type { Appearance, Clothes, Gear, RosterCharacter } from '../protocol'
import type { Swing } from './gear.ts'
import { makeModel, type Height } from './model.ts'

export { cloaks, skins } from './model.ts'
export { styles, facialStyles } from './head.ts'

export function gearIds(axe: boolean, gear: Gear) {
  const ids: string[] = []
  if (axe) ids.push('axe')
  else if (gear.weapon) ids.push(gear.weapon)
  if (gear.shield) ids.push('shield')
  for (const piece of Object.values(gear.armor)) if (piece) ids.push(piece)
  return ids
}

function footprint(self: boolean) {
  const radii = [0.001, 0.129, 0.26, 0.398, 0.515, 0.522, 0.552, 0.558, 0.691, 0.787]
  const geometry = new RingGeometry(0, 1, 48, radii.length - 1).rotateX(-Math.PI / 2)
  const positions = geometry.getAttribute('position')
  const colors: number[] = []
  for (let i = 0; i < positions.count; i++) {
    const band = Math.floor(i / 49)
    const radius = radii[band]
    const angle = ((i % 49) * Math.PI) / 24
    positions.setXYZ(i, radius * Math.cos(angle), 0.037, -radius * Math.sin(angle))
    if (self && (band === 5 || band === 6)) colors.push(0.72, 0.53, 0.29, 0.59)
    else colors.push(0.019, 0.014, 0.016, 0.85 * (1 - (radius / 0.787) ** 2) ** 3)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 4))
  return new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }))
}

export function createFigure(look: Appearance, role: string | null, self: boolean, height?: Height) {
  const root = new Group()
  const center = root.position
  let lastX = NaN
  let lastZ = NaN
  let sin = 0
  let cos = 1
  const floor: Height | undefined = height && ((x, z) => {
    x *= model.scale.x
    z *= model.scale.z
    return (height(center.x + x * cos + z * sin, center.z + z * cos - x * sin) - center.y) / model.scale.y
  })
  const { model, update: animate, setGear: equip, dispose: release } = makeModel(look, role, floor)
  const contact = footprint(self)
  root.add(model, contact)
  if (role === 'Porter') model.scale.set(1.15, 1.03, 1.14)
  if (role === 'Weaver') model.scale.set(1.03, 0.915, 1.04)
  if (role === 'Scribe') model.scale.setScalar(0.952)
  model.renderOrder = 3
  const hidden = self
    ? new MeshBasicMaterial({
        color: 0xffb568,
        depthFunc: GreaterDepth,
        depthWrite: false,
        side: DoubleSide,
      })
    : null
  const silhouette = hidden ? new SkinnedMesh(model.geometry, hidden) : null
  if (silhouette) {
    silhouette.boundingSphere = model.boundingSphere
    silhouette.bind(model.skeleton, model.bindMatrix)
    silhouette.renderOrder = 2
    root.add(silhouette)
  }
  function setGear(ids: string[], clothes?: Clothes) {
    if (equip(ids, clothes) && silhouette) {
      silhouette.geometry = model.geometry
      if (silhouette.boundingBox) silhouette.computeBoundingBox()
    }
  }
  let depth = 0
  let wake: Mesh<RingGeometry, MeshBasicMaterial> | undefined
  function update(dt: number, time: number, moving: boolean, running: boolean, swimming = false, swing?: Swing, attack?: number) {
    if (swimming && !wake) {
      wake = new Mesh(new RingGeometry(0.953,1,42).rotateX(-Math.PI/2),
        new MeshBasicMaterial({color:0xc0eaf1,transparent:true,depthWrite:false}))
      root.add(wake)
    }
    if (wake) {
      depth += ((swimming ? 1.05 : 0) - depth)*Math.min(1,dt*9)
      model.position.y = -depth*(1 + 0.039*Math.sin(3.4*time))
      model.rotation.x = moving ? 0.17*depth : 0
      if (silhouette) silhouette.visible = depth < 0.04
      contact.visible = !swimming
      const phase = (time*0.87)%1
      wake.visible = swimming
      wake.position.set(0,0.014,moving ? -0.52*phase : 0)
      wake.material.opacity = (1-phase)*0.85
      wake.scale.set(0.43 + phase*0.55,1,0.46 + phase*(moving ? 1 : 0.59))
    }
    if (height) {
      sin = Math.sin(root.rotation.y)
      cos = Math.cos(root.rotation.y)
      contact.rotation.y = -root.rotation.y
      if (lastX !== center.x || lastZ !== center.z) {
        lastX = center.x
        lastZ = center.z
        const points = contact.geometry.getAttribute('position')
        for (let i = 0; i < points.count; i++) {
          const y = height(center.x + points.getX(i), center.z + points.getZ(i))
          points.setY(i, y - center.y + 0.037)
        }
        points.needsUpdate = true
      }
    }
    animate(dt, time, moving, running, swing, attack)
  }
  function dispose() {
    root.removeFromParent()
    release()
    contact.geometry.dispose()
    contact.material.dispose()
    hidden?.dispose()
    wake?.geometry.dispose()
    wake?.material.dispose()
  }
  return { root, update, setGear, dispose }
}

async function studio(canvas: HTMLCanvasElement) {
  const renderer = await createRenderer(canvas, { alpha: true, antialias: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 12)
  const sun = new DirectionalLight(0xffdfb5, 3.2)
  sun.position.set(-2.48, 3.92, 3.72)
  sun.target.position.set(0, 1, 0)
  sun.castShadow = true
  sun.shadow.normalBias = 0.012
  Object.assign(sun.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: 0.1, far: 9 })
  sun.shadow.camera.coordinateSystem = renderer.coordinateSystem
  sun.shadow.camera.updateProjectionMatrix()
  const rim = new DirectionalLight(0xb8dbff, 3.1)
  rim.position.set(2.45, 1.2, -1.8)
  const back = new DirectionalLight(0xffbe76, 1.55)
  back.position.set(-1, 1.3, -1.8)
  scene.add(sun, sun.target, rim, back, new HemisphereLight(0xbacff8, 0xb9a28c, 1.43))
  function frameCamera(width: number, height: number, portrait = false, halfWidth = 0.77) {
    camera.position.set(0, portrait ? 1.85 : 1.59, 5)
    camera.lookAt(0, portrait ? 1.742 : 1.021, 0)
    camera.top = portrait ? Math.max(0.4, 0.284 * height / width) : Math.max(1.11, halfWidth * height / width)
    camera.bottom = -camera.top
    camera.right = camera.top * width / height
    camera.left = -camera.right
    camera.updateProjectionMatrix()
  }
  function close() {
    sun.shadow.dispose()
    disposeRenderer(renderer)
  }
  return { renderer, scene, camera, sun, frameCamera, close }
}

export async function renderRoster(targets: { actor: RosterCharacter; canvas: HTMLCanvasElement }[], signal: AbortSignal) {
  if (!targets.length || signal.aborted) return
  const source = document.createElement('canvas')
  const { renderer, scene, camera, frameCamera, close } = await studio(source)
  try {
    renderer.setDrawingBufferSize(480, 640, 1)
    frameCamera(source.width, source.height)
    for (const { actor, canvas } of targets) {
      await new Promise(resolve => setTimeout(resolve, 0))
      if (signal.aborted) return
      const figure = createFigure(actor, null, false)
      try {
        const ids = gearIds(actor.axe, actor.gear)
        figure.setGear(ids, actor.gear.clothes)
        figure.root.rotation.y = ids.length ? -0.174 : 0.26
        figure.update(0, 0, false, false)
        scene.add(figure.root)
        renderer.render(scene, camera)
        canvas.width = source.width
        canvas.height = source.height
        canvas.getContext('2d')?.drawImage(source, 0, 0)
      } finally {
        figure.dispose()
      }
    }
  } finally {
    close()
  }
}

export async function preview(canvas: HTMLCanvasElement, look: Appearance) {
  const { renderer, scene, camera, sun, frameCamera, close } = await studio(canvas)
  let figure: ReturnType<typeof createFigure>
  let angle = 0.26
  let portrait = false
  let halfWidth = 0.77
  let rotated = false
  let redraw = false
  let drag: { id: number; start: number; angle: number } | null = null
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const start = performance.now()
  let last = start
  let disposed = false
  let width = 0
  let height = 0
  let density = 0
  function draw(time: number) {
    if (disposed || !width || !height) return
    const elapsed = (time - last) * 0.001
    last = time
    const t = motion.matches ? 0 : (time - start) * 0.001
    figure.root.rotation.y = angle
    figure.update(Math.min(0.1, elapsed), t, false, false)
    sun.intensity = 3.14 + 0.092 * Math.sin(t * 5.9) + 0.064 * Math.cos(t * 10.25)
    renderer.render(scene, camera)
  }
  function set(appearance: Appearance) {
    if (disposed) return
    figure?.dispose()
    figure = createFigure(appearance, null, false)
    scene.add(figure.root)
    draw(performance.now())
  }
  function setGear(ids: string[], clothes?: Clothes) {
    if (disposed) return
    if (!rotated && ids.length) angle = -0.174
    figure.setGear(ids, clothes)
    const armed = ids.some(item => item === 'spear' || item === 'axe' || item === 'pickaxe' || item === 'sword' || item === 'knife' || item === 'shears' || item === 'shield')
    const span = clothes?.cloak !== undefined ? 1 : armed ? 0.932 : 0.77
    if (halfWidth !== span) {
      halfWidth = span
      frame()
    }
    redraw = true
  }
  function turn(direction: number) {
    rotated = true
    angle += direction * Math.PI / 6
    draw(performance.now())
  }
  function frame() {
    if (!width || !height) return
    frameCamera(width, height, portrait, halfWidth)
    if (figure) draw(performance.now())
  }
  function setPortrait(value: boolean) {
    if (portrait === value) return
    portrait = value
    frame()
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    const ratio = Math.min(devicePixelRatio || 1, 2)
    if (disposed || (width === w && height === h && density === ratio)) return
    width = w
    height = h
    density = ratio
    if (!w || !h) return
    renderer.setDrawingBufferSize(w, h, ratio)
    frame()
  }
  function down(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return
    canvas.setPointerCapture(event.pointerId)
    drag = { id: event.pointerId, start: event.clientX, angle }
  }
  function move(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return
    rotated = true
    angle = drag.angle + ((event.clientX - drag.start) * Math.PI * 2) / canvas.clientWidth
    draw(performance.now())
  }
  function release(event: PointerEvent) {
    if (drag?.id === event.pointerId) drag = null
  }
  const observer = new ResizeObserver(resize)
  function dispose() {
    if (disposed) return
    disposed = true
    observer.disconnect()
    canvas.removeEventListener('pointerdown', down)
    canvas.removeEventListener('pointermove', move)
    canvas.removeEventListener('lostpointercapture', release)
    figure?.dispose()
    close()
  }
  try {
    resize()
    set(look)
    observer.observe(canvas)
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('lostpointercapture', release)
    await renderer.setAnimationLoop((time) => {
      if (document.hidden || (!redraw && (motion.matches || time - last < 32))) return
      redraw = false
      draw(time)
    })
    return { set, setGear, setPortrait, turn, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
