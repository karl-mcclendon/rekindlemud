export function bridgeTiles(rows: string[], span?: (start: number, across: number, vertical: boolean, length: number) => void) {
  const width = rows[0].length
  const tiles = new Set<number>()
  for (const vertical of [false, true]) {
    const along = vertical ? rows.length : width
    const across = vertical ? width : rows.length
    const at = (u: number, v: number) => vertical ? rows[u][v] : rows[v][u]
    for (let v = 2; v < across - 2; v++) {
      const paved = (u: number) => at(u, v) === 'p' && at(u, v - 1) === 'p' && at(u, v + 1) === 'p'
      const crossing = (u: number) => paved(u) && at(u, v - 2) === 'w' && at(u, v + 2) === 'w'
      for (let u = 0; u < along; u++) {
        if (!crossing(u)) continue
        const start = u
        while (u < along && crossing(u)) u++
        if (u - start < 2 || start === 0 || u === along || !paved(start - 1) || !paved(u)) continue
        for (let i = start; i < u; i++) {
          for (let j = v - 1; j <= v + 1; j++) tiles.add(vertical ? i * width + j : j * width + i)
        }
        span?.(start, v, vertical, u - start)
      }
    }
  }
  return tiles
}

export function underBridges(rows: string[], spans = bridgeTiles(rows)) {
  if (!spans.size) return rows
  const width = rows[0].length
  return rows.map((row, z) =>
    [...row].map((tile, x) => spans.has(z * width + x) ? 'w' : tile).join(''))
}
