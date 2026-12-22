export function ridges(width: number, height: number) {
  const resolution = 6
  const texture = document.createElement('canvas')
  const w = texture.width = width * resolution
  const h = texture.height = height * resolution
  const ctx = texture.getContext('2d')!
  const image = ctx.createImageData(w, h)
  const previous = new Float32Array(w)
  for (let z = 0; z < h; z++) {
    let northwest = 0
    for (let x = 0; x < w; x++) {
      const u = x / resolution
      const v = z / resolution
      const a = u * 0.37 + v * 0.22 + Math.sin(v * 0.42) + 0.4 * Math.sin(1.1 * u - 1.4 * v)
      const b = v * 0.28 - u * 0.16 + Math.sin(u * 0.29) + 0.17 * Math.sin(2.3 * u + v)
      const ridge = Math.sin(a) + Math.cos(b) + Math.sin(1.9 * b + 0.8 * a) * 0.36
      const y = 1 - Math.abs(ridge) * 0.43 + 0.07 * Math.sin(u * 0.59 + v * 0.83)
      const slope = x && z ? y - northwest : 0
      northwest = previous[x]
      previous[x] = y
      const light = Math.max(0, Math.min(1, 0.18 + y * 0.3 + slope * 2.5 + Math.max(0, y - 0.91) * 2.1))
      const i = (z * w + x) * 4
      image.data[i] = 44 + light * 137
      image.data[i + 1] = 60 + light * 130
      image.data[i + 2] = 72 + light * 124
      image.data[i + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return { texture, resolution }
}
