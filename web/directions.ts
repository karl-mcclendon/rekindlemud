export function direction(x: number, y: number) {
  if (!x && !y) return { dx: 0, dz: 0 }
  const angle = (Math.round(Math.atan2(y, x) / (Math.PI / 4)) * Math.PI) / 4
  const a = Math.round(Math.cos(angle))
  const b = Math.round(Math.sin(angle))
  return { dx: Math.sign(b + a), dz: Math.sign(b - a) }
}

export function keyDirection(keys: Set<string>) {
  const down = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
  return direction(
    down('d', 'arrowright') - down('a', 'arrowleft'),
    down('s', 'arrowdown') - down('w', 'arrowup')
  )
}
