import { flicker } from './flames.ts'
import * as T from 'three/webgpu'
import { mrt, output, renderOutput, sampler, screenCoordinate, screenUV, texture, uniform, vec4, wgslFn } from 'three/tsl'
import { heightAt } from '../elevation.ts'
import { localTile, type MapObject } from '../world.ts'
import type { FoliageMotion } from './foliage-motion.ts'
import type { Projection } from './projection.ts'
import { sceneryPatches } from './warmup.ts'
import { vegetationShadows, type Canopy } from './vegetation-shadows.ts'
import { SUN } from './world.ts'
import shader from './lighting.wgsl?raw'
import temporal from './foliage.wgsl?raw'

const scenePixels = 3_000_000
const displayPixels = 4 * scenePixels
const warmupLayer = 31
const shadeTown = wgslFn<[T.Node, T.Node, T.Node, T.Node, T.Node, T.Node, T.Node, T.Node, T.Node, T.Node, T.Node]>(shader)
const resolveFoliage = wgslFn<[T.Node, T.Node, T.Node, T.Node, T.Node, T.Node, T.Node, T.Node, T.Node]>(temporal)

function quad(color: T.Node, screen = false) {
  const material = new T.NodeMaterial()
  material.depthTest = material.depthWrite = false
  material.fragmentNode = screen ? renderOutput(color, T.NoToneMapping, T.SRGBColorSpace) : color
  const mesh = new T.QuadMesh(material)
  return { draw: (renderer: T.WebGPURenderer) => mesh.render(renderer), dispose: () => material.dispose() }
}

export function lighting(renderer: T.WebGPURenderer, scene: T.Scene, view: Projection, world: T.Group, canopy: Canopy & { motion: FoliageMotion }) {
  const { camera, map, center } = view
  const cull = sceneryPatches(world)
  renderer.outputColorSpace = T.LinearSRGBColorSpace
  renderer.depth = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  renderer.setClearColor(0x26323b)

  const sky = new T.HemisphereLight(0xabcaff, 0x928981, 1.52)
  const sun = new T.DirectionalLight(0xf3e6d4, 7.1)
  const cloudSun = uniform(new T.Vector3().copy(SUN))
  const sources = map.objects.flatMap(site => {
    const height = heightAt(map, site.x, site.z)
    function source(x: number, y: number, z: number, intensity: number, fire = false, inside = false) {
      return {
        ...localTile(site, x, z),
        y: height + y,
        room: inside ? site : undefined,
        intensity,
        fire,
        distance: Infinity,
      }
    }
    switch (site.kind) {
      case 'greathall':
        return [-1, 1].flatMap(side => [
          source(side * 2.04, 2.43, 7.61, 4.55),
          source(side * 3, 2.43, 0, 12, false, true),
        ])
      case 'forge': {
        const side = site.facing === 1 || site.facing === 2 ? 1 : -1
        return [
          source(2, 1.34, 5.48, 5, true),
          source(-1.25, 2.12, 5.09, 3.2),
          source(side * 3.77, 1.34, -0.428, 5, true, true),
          source(2, 0.82, -1, 1.6, true, true),
        ]
      }
      case 'weavery':
      case 'joinery':
      case 'tanyard':
        return [-1, 1].map(side => source(side * 1.83, 2.12, -4.21, 5, false, true))
      case 'store':
        return [source(0, 2.19, -3.31, 5.4, false, true)]
      case 'lodge':
        return [source(0, 0.86, -4.23, 2.6, true, true)]
      case 'bakery': {
        const side = site.facing === 1 || site.facing === 2 ? 1 : -1
        return [source(side * 4.21, 1.23, -0.22, 2.4, true, true), source(-2, 1.35, -0.38, 1.6, true, true)]
      }
      case 'oven':
        return [source(0, 0.95, 0.62, 1.6, true)]
      case 'hearth':
        return [source(0, 0.42, 0, 1.6, true)]
      default:
        return []
    }
  })
  const lights = Array.from({ length: Math.min(2, sources.length) }, () => new T.PointLight(0xffac56, 0, 5))
  for (const light of lights) scene.add(light)
  function daylight(player: { x: number; z: number }, time: number, room?: MapObject) {
    sun.color.setHex(room ? 0xffdfac : 0xf3e6d4)
    sun.intensity = room ? 7.9 : 7.1
    if (room) cloudSun.value.setScalar(0)
    else cloudSun.value.copy(SUN)
    for (const source of sources) {
      source.distance = room === source.room ? Math.hypot(source.x - player.x, source.z - player.z) : Infinity
    }
    sources.sort((a, b) => a.distance - b.distance)
    const cutoff = Math.min(24, sources[2]?.distance ?? Infinity)
    for (const [i, light] of lights.entries()) {
      const source = sources[i]
      const { x, y, z, fire, distance } = source
      const intensity = fire ? flicker(time, x, z) : 1
      light.position.set(x, y, z)
      light.color.setHex(fire ? 0xff792d : 0xffac56)
      light.intensity = source.intensity * intensity * T.MathUtils.smoothstep(cutoff - distance, 0, 1.35)
    }
  }
  const direction = new T.Vector3().copy(SUN)
  const across = new T.Vector3().crossVectors(sun.up, direction).normalize()
  const up = new T.Vector3().crossVectors(direction, across).normalize()
  sun.position.copy(direction)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { near: 0.2, far: 136, coordinateSystem: renderer.coordinateSystem })
  const shadowSize = innerWidth < 710 ? 2048 : 3072
  sun.shadow.mapSize.set(shadowSize, shadowSize)
  sun.shadow.normalBias = 0.028
  sun.shadow.bias = -0.00032
  scene.add(sky, sun, sun.target)
  const updateVegetation = vegetationShadows(camera, sun, canopy)

  const depth = new T.DepthTexture(1, 1, T.UnsignedIntType)
  const buffer = new T.RenderTarget(1, 1, { samples: 4, count: 2, depthTexture: depth })
  buffer.texture.colorSpace = T.SRGBColorSpace
  buffer.texture.name = 'output'
  buffer.textures[1].name = 'wind'
  const outputs = mrt({ output, wind: vec4(0, 0, 0, 1) })
  const wind = texture(buffer.textures[1])
  let image = new T.RenderTarget(1, 1, { depthBuffer: false, type: T.HalfFloatType })
  let previousImage = image.clone()
  const current = image.clone()
  const history = texture(previousImage.texture)
  const reprojection = uniform(new T.Vector4())
  let lastZoom = 0
  const pitch = uniform(new T.Vector2())
  const unproject = uniform(new T.Matrix4())
  const offset = uniform(new T.Vector2())
  const clock = uniform(0)
  const distanceScale = uniform(camera.far - camera.near)
  const shaded = shadeTown(
    texture(buffer.texture),
    wind,
    sampler(wind),
    texture(depth),
    screenCoordinate,
    pitch,
    uniform(new T.Vector2(map.terrain[0].length, map.terrain.length)),
    distanceScale,
    unproject,
    clock,
    cloudSun
  )
  const intermediate = quad(shaded)
  const resolve = quad(resolveFoliage(texture(current.texture), wind, history, sampler(history),
    screenCoordinate, pitch, distanceScale, reprojection, canopy.motion.scale))
  const frame = texture(image.texture, screenUV.add(offset))
  const display = quad(vec4(frame.rgb, 1), true)

  function resize(width: number, height: number, density: number) {
    const area = width * height
    const scale = Math.min(density, 2, Math.sqrt(scenePixels / area))
    const output = density / Math.ceil(density * Math.sqrt(area / displayPixels))
    renderer.setDrawingBufferSize(Math.round(width * output), Math.round(height * output), 1)
    buffer.setSize(Math.round(width * scale), Math.round(height * scale))
    current.setSize(buffer.width, buffer.height)
    image.setSize(buffer.width, buffer.height)
    previousImage.setSize(buffer.width, buffer.height)
    lastZoom = 0
  }

  async function warmup(meshes: T.Mesh[]) {
    if (!meshes.length) return renderer.waitForGPU()
    const target = renderer.getRenderTarget()
    const previousMRT = renderer.getMRT()
    const depth = renderer.depth
    const shadows = sun.shadow.autoUpdate
    const refresh = sun.shadow.needsUpdate
    const mask = camera.layers.mask
    const objects = [sky, sun, ...lights, ...meshes]
    const previous = objects.map(({ layers, visible, frustumCulled }) => ({
      mask: layers.mask,
      visible,
      frustumCulled,
    }))
    let compiled: Promise<void>
    try {
      camera.layers.set(warmupLayer)
      for (const object of objects) {
        object.layers.enable(warmupLayer)
        object.visible = true
        object.frustumCulled = false
      }
      sun.shadow.autoUpdate = false
      sun.shadow.needsUpdate = false
      renderer.depth = buffer.depthBuffer
      renderer.setRenderTarget(buffer)
      renderer.setMRT(outputs)
      compiled = renderer.compileAsync(scene, camera)
    } finally {
      renderer.setMRT(previousMRT)
      renderer.setRenderTarget(target)
      renderer.depth = depth
      sun.shadow.autoUpdate = shadows
      sun.shadow.needsUpdate = refresh
      camera.layers.mask = mask
      objects.forEach((object, index) => {
        object.layers.mask = previous[index].mask
        object.visible = previous[index].visible
        object.frustumCulled = previous[index].frustumCulled
      })
    }
    await Promise.all([compiled, renderer.waitForGPU()])
  }

  function draw(time: number, ahead?: T.Mesh) {
    clock.value = time
    view.alignToBuffer(buffer.width, buffer.height, offset.value)
    const { x, y, z } = view.bufferShift
    pitch.value
      .set((camera.right - camera.left) / buffer.width, (camera.top - camera.bottom) / buffer.height)
      .divideScalar(camera.zoom)
    const weight = canopy.motion.begin(pitch.value, lastZoom === camera.zoom)
    reprojection.value.set(x, y, z, weight)
    lastZoom = camera.zoom
    unproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    const radius = Math.ceil(Math.hypot(camera.right, camera.top * Math.SQRT2) / camera.zoom) + 7
    const shadow = sun.shadow.camera
    const changed = shadow.right !== radius
    if (changed) {
      Object.assign(shadow, { left: -radius, right: radius, top: radius, bottom: -radius })
      shadow.updateProjectionMatrix()
    }
    const target = sun.target.position
    const moved = changed || target.distanceToSquared(center) > 16
    if (moved) {
      target.copy(center).round()
      const pitch = (2 * radius) / shadowSize
      for (const axis of [across, up]) {
        const distance = target.dot(axis)
        target.addScaledVector(axis, Math.round(distance / pitch) * pitch - distance)
      }
      sun.position.addVectors(target, direction)
      sun.updateMatrixWorld()
      sun.target.updateMatrixWorld()
      sun.shadow.updateMatrices(sun)
    }
    cull(camera, sun.shadow.getFrustum(), ahead)
    updateVegetation(moved)
    renderer.setRenderTarget(buffer)
    renderer.setMRT(outputs)
    if (ahead) ahead.frustumCulled = false
    try {
      renderer.render(scene, camera)
    } finally {
      renderer.setMRT(null)
      if (ahead) ahead.frustumCulled = true
      camera.clearViewOffset()
    }
    history.value = previousImage.texture
    frame.value = image.texture
    renderer.setRenderTarget(current)
    intermediate.draw(renderer)
    renderer.setRenderTarget(image)
    resolve.draw(renderer)
    renderer.setRenderTarget(null)
    display.draw(renderer)
    canopy.motion.end()
    const swap = previousImage
    previousImage = image
    image = swap
  }

  function dispose() {
    sun.shadow.dispose()
    depth.dispose()
    buffer.dispose()
    current.dispose()
    image.dispose()
    previousImage.dispose()
    display.dispose()
    intermediate.dispose()
    resolve.dispose()
  }

  return { resize, draw, warmup, dispose, daylight }
}
