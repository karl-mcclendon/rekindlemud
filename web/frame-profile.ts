import type { Vector3, WebGPURenderer } from 'three/webgpu'

const baseline = 600
const capacity = 7200
const ms = (value: number) => Math.round(value * 100) / 100

type Frame = {
  index: number
  atMs: number
  active: boolean
  frameMs: number | null
  maxRafGapMs: number | null
  skipped: number
  cpuMs: number
  queueMs: number | null
  cameraStep: number
  draws: number
  triangles: number
  geometries: number
  textures: number
  width: number
  height: number
}

export function frameProfile(renderer: WebGPURenderer, position: Vector3) {
  const { info, domElement } = renderer
  const first: Frame[] = []
  const recent: Frame[] = []
  const lastPosition = position.clone()
  const start = performance.now()
  let count = 0
  let previous: number | undefined
  let lastCallback: number | undefined
  let maxGap = 0
  let skipped = 0
  let begin = 0
  let draws = 0
  let triangles = 0
  let nextProbe = start
  let pending: Frame | undefined

  function pause() {
    previous = lastCallback = pending = undefined
    skipped = maxGap = 0
  }

  function callback(time: number, render: boolean) {
    if (lastCallback !== undefined) maxGap = Math.max(maxGap, time - lastCallback)
    lastCallback = time
    if (!render) {
      skipped++
      return
    }
    begin = performance.now()
    draws = info.render.drawCalls
    triangles = info.render.triangles
  }

  function record(active: boolean) {
    const end = performance.now()
    const frame: Frame = {
      index: count,
      atMs: ms(begin - start),
      active,
      frameMs: previous === undefined ? null : ms(begin - previous),
      maxRafGapMs: previous === undefined ? null : ms(maxGap),
      skipped,
      cpuMs: ms(end - begin),
      queueMs: null,
      cameraStep: previous === undefined ? 0 : Math.round(position.distanceTo(lastPosition) * 1e5) / 1e5,
      draws: info.render.drawCalls - draws,
      triangles: info.render.triangles - triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      width: domElement.width,
      height: domElement.height,
    }
    lastPosition.copy(position)
    previous = begin
    skipped = maxGap = 0
    if (count < baseline) first.push(frame)
    else recent[(count - baseline) % capacity] = frame
    count++
    if (!pending && end >= nextProbe) {
      pending = frame
      nextProbe = end + 1000
      renderer.waitForGPU().then(() => {
        if (pending === frame) frame.queueMs = ms(performance.now() - end)
      }, () => {}).finally(() => {
        if (pending === frame) pending = undefined
      })
    }
  }

  function frames() {
    const split = recent.length === capacity ? (count - baseline) % capacity : 0
    return first.concat(recent.slice(split), recent.slice(0, split))
  }

  function stats(gaps: number[]) {
    gaps.sort((a, b) => a - b)
    const duration = gaps.reduce((sum, gap) => sum + gap, 0)
    const fps = Math.round(1000 * gaps.length / duration)
    return `${fps} fps · p95 ${gaps[Math.ceil(gaps.length * 0.95) - 1]} ms`
  }

  function summary() {
    const recentGaps: number[] = []
    const movingGaps: number[] = []
    let movingMs = 0
    const samples = frames()
    const oldest = count > baseline + capacity ? baseline : 0
    for (let i = samples.length - 1; i >= oldest; i--) {
      const f = samples[i]
      if (!f.frameMs) continue
      if (f.atMs >= begin - start - 5000) recentGaps.push(f.frameMs)
      if (movingMs < 5000 && f.cameraStep > 0) {
        movingGaps.push(f.frameMs)
        movingMs += f.frameMs
      }
    }
    if (!recentGaps.length) return 'Waiting for frames.'
    const moving = movingGaps.length ? ` · Moving camera · ${stats(movingGaps)}` : ''
    return `Last 5s · ${stats(recentGaps)}${moving}`
  }

  function save() {
    const data = { browser: navigator.userAgent, totalFrames: count, frames: frames() }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
    link.download = `rekindle-frames-${Date.now()}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  }

  return { callback, record, pause, frames, summary, save }
}
