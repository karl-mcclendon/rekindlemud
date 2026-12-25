import catalog from '../data/crafting.json' with { type: 'json' }

export function craftsmanship(thirds, profession, skill) {
  const [start, middle] = catalog.craftsmanship[profession]
  const rank = Math.round(skill * 10)
  const [low, high, step, span] = rank <= 500
    ? [start, middle, rank, 500]
    : [middle, 100, Math.min(rank, 900) - 500, 400]
  const retained = Math.floor(thirds * (low * span + (high - low) * step) / (100 * span))
  return Math.min(600, Math.max(3, retained + Math.max(0, rank - 900)))
}

export const quality = (m) => Math.floor(m.quality_thirds / 3)
export const grade = (m) => catalog.quality.find(g => quality(m) >= g.minimum).name

export function protection(m) {
  const base = catalog.protection[m.hardened ? 'hardened_leather' : 'leather']
  return Math.floor(base * quality(m) / 100)
}
