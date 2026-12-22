export const TILE = 44
export const SCALE = TILE / Math.SQRT2
export const SUN = { x: 30, y: 31, z: -56 }
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

const referenceZoom = 1.62

export function responsiveZoom(width: number, height: number) {
  return clamp(Math.min(width / 870, height / 562), 0.9, referenceZoom)
}

export function cameraZoom(width: number, height: number) {
  const scale = Math.max(width / 1920, height / 1080)
  return Math.max(responsiveZoom(width, height), referenceZoom * scale)
}
