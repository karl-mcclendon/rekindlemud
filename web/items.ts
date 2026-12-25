import catalog from '../data/crafting.json' with { type: 'json' }
import type { Lot, Material, State } from './protocol'
import { craftsmanship, grade, protection } from './quality.js'

export function packed(state: State, ids: string[]): Lot[] {
  return ids.flatMap(key => state.lots[key] ?? (state.inventory[key] ? [{ key, count: state.inventory[key] }] : []))
}

export const base = (key: string) => key.split('#', 1)[0]

const scale = 2500 * 2500
export const durability = (m: Material) => Math.floor(m.units / scale)
export function armorInfo(item: string) {
  const entry = catalog.items[base(item) as keyof typeof catalog.items]
  return entry && 'armor' in entry ? entry.armor : undefined
}

export function canMixGrades(lots: Lot[], need: number) {
  if (need < 2) return false
  return lots.some(({ material }) => {
    if (!material) return false
    const compatible = lots.filter(l => l.material?.species === material.species && l.material.hardened === material.hardened)
    return compatible.length > 1 && compatible.reduce((sum, l) => sum + l.count, 0) >= need
  })
}

export function averageLeather(lots: Lot[], mix: Record<string, number>, skill: number): Material | undefined {
  let first: Material | undefined
  let units = 0
  let thirds = 0
  let count = 0
  for (const [key, qty] of Object.entries(mix)) {
    if (!qty) continue
    const lot = lots.find(l => l.key === key)
    if (!lot?.material || !lot.preview || qty > lot.preview.length || qty < 0 || !Number.isInteger(qty)) return
    first ??= lot.material
    if (lot.material.species !== first.species || lot.material.hardened !== first.hardened) return
    for (const [life, score] of lot.preview.slice(0, qty)) {
      units += life
      thirds += score
    }
    count += qty
  }
  if (first) return {
    ...first, units: Math.floor(units / count),
    quality_thirds: craftsmanship(Math.floor(thirds / count), 'Leatherworking', skill),
  }
}

export function materialName(item: string, m: Material) {
  const name = item === 'hide' ? 'hide' : catalog.items[item as keyof typeof catalog.items].name.toLowerCase()
  return grade(m) + ' ' + m.species + ' ' + name
}

export function details(lot: Lot) {
  const { material: m, condition: c } = lot
  const parts: string[] = []
  const armor = armorInfo(lot.key)
  if (c) {
    parts.push('Durability ' + c.current + '/' + c.max)
    if (m && armor) parts.push(protection(m) + ' armor', armor.strength + ' STR')
  }
  return parts.join(' · ')
}

export function materialLabel(lot: Lot) {
  const m = lot.material!
  return materialName(base(lot.key), m) + (lot.count > 1 ? ' × ' + lot.count : '')
}

export function tan(m: Material, tanning: number, hardened: boolean) {
  const units = m.units / 2500 * (2000 + Math.round(tanning * 10)) + (hardened ? 10 * scale : 0)
  return { ...m, units, hardened, quality_thirds: craftsmanship(m.quality_thirds, 'Tanning', tanning) }
}
