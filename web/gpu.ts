import type { WebGPURenderer } from 'three/webgpu'

const devices = new WeakMap<WebGPURenderer, GPUDevice>()
let ready: GPUDevice | undefined

class WebGPUStartupError extends Error {}

export function gpuRequirement() {
  if (!window.isSecureContext) return 'WebGPU requires HTTPS or localhost. Open a secure connection to continue.'
  if (!navigator.gpu) return `This browser does not provide WebGPU. Open ${location.host} in desktop Chrome.`
}

export function gpuMessage(error: unknown, fallback: string) {
  return error instanceof WebGPUStartupError ? error.message : fallback
}

async function requestDevice() {
  const issue = gpuRequirement()
  if (issue) throw new WebGPUStartupError(issue)
  const preferred = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null)
  const adapter = preferred ?? await navigator.gpu.requestAdapter().catch(() => null)
  if (!adapter) throw new WebGPUStartupError(
    `No WebGPU adapter available. Open ${location.host} in desktop Chrome with graphics acceleration enabled.`
  )
  try {
    return await adapter.requestDevice()
  } catch (cause) {
    throw new WebGPUStartupError('WebGPU could not open the graphics device. Restart the browser and try again.', { cause })
  }
}

export async function prepareGPU() {
  const device = await requestDevice()
  ready = device
  device.lost.then(() => {
    if (ready === device) ready = undefined
  })
}

export async function createRenderer(canvas: HTMLCanvasElement, options: { alpha?: boolean; antialias?: boolean } = {}) {
  const { WebGPURenderer } = await import('three/webgpu')
  const device = ready ?? (await requestDevice())
  ready = undefined
  try {
    const context = canvas.getContext('webgpu')
    if (!context) throw new WebGPUStartupError('This browser cannot create a WebGPU canvas. Try desktop Chrome.')
    const renderer = new WebGPURenderer({ canvas, context, device, alpha: false, ...options })
    renderer._getFallback = null
    renderer.onDeviceLost = () => {
      if (devices.has(renderer)) canvas.dispatchEvent(new Event('gpulost'))
    }
    await renderer.init()
    devices.set(renderer, device)
    return renderer
  } catch (cause) {
    device.destroy()
    if (cause instanceof WebGPUStartupError) throw cause
    throw new WebGPUStartupError('WebGPU could not initialize the renderer. Reload the page and try again.', { cause })
  }
}

export function disposeRenderer(renderer: WebGPURenderer) {
  const device = devices.get(renderer)
  if (!device) return
  devices.delete(renderer)
  renderer.dispose()
  renderer.domElement.getContext('webgpu')?.unconfigure()
  device.destroy()
}
