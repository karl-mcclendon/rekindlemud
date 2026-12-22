import palette from '../data/clothing.json' with { type: 'json' }
import type { Appearance, Clothes } from './protocol'

export { palette }
export const garments = ['cloak', 'shirt', 'pants', 'boots'] as const
export type Garment = typeof garments[number]
export const dyes = Object.fromEntries(garments.map(slot => [
  slot, palette.slice().sort((a, b) => a.ids[slot] - b.ids[slot]),
])) as Record<Garment, typeof palette>

export const hairColors = [
  { name: 'Walnut', color: '#432d23' },
  { name: 'Black', color: '#252122' },
  { name: 'Auburn', color: '#783d29' },
  { name: 'Copper', color: '#a76b3b' },
  { name: 'Flaxen', color: '#bb985e' },
  { name: 'Silver', color: '#b5b2a1' },
  { name: 'Chestnut', color: '#66452e' },
  { name: 'Wheat', color: '#d9bd86' },
  { name: 'Iron', color: '#666569' },
  { name: 'Snow', color: '#e8e4d7' },
]

export function clothingId(garment: Garment, dye: number) {
  return garment + ':' + dye
}

export function starterClothes({ cloak, shirt = 0, pants = 0, boots = 0 }: Appearance): Clothes {
  return { shirt, pants, boots, cloak }
}
