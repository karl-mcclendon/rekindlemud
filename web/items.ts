import catalog from '../data/crafting.json' with { type: 'json' }
import type { Lot, Material, State } from './protocol'

export function packed(state: State, ids: string[]): Lot[] {
  return ids.flatMap(key => state.lots[key] ?? (state.inventory[key] ? [{ key, count: state.inventory[key] }] : []))
}

export const base = (key: string) => key.split('#', 1)[0]

export function armorInfo(item: string) {
  const entry = catalog.items[base(item) as keyof typeof catalog.items]
  return entry && 'armor' in entry ? entry.armor : undefined
}

export function stats(item: string, grade: Lot['grade']) {
  if (!grade) return ''
  const armor = armorInfo(item)
  const damage = catalog.damage[item as keyof typeof catalog.damage]
  const power = armor ? catalog.protection[armor.hardened ? 'hardened_leather' : 'leather']
    : item === 'shield' ? catalog.protection.shield : damage
  if (!power) return ''
  const value = Math.round(power * catalog.quality[grade] / 100)
  if (armor) return value + ' armor · ' + armor.strength + ' STR'
  return value + (item === 'shield' ? ' protection' : ' damage')
}

export function materialName(item: string, m: Material) {
  const name = item === 'hide' ? 'hide' : catalog.items[item as keyof typeof catalog.items].name.toLowerCase()
  return m.species + ' ' + name
}

export function details(lot: Lot) {
  const { condition, grade } = lot
  if (!condition || !grade) return ''
  return [grade, stats(base(lot.key), grade), 'Durability ' + condition.current + '/' + condition.max].join(' · ')
}

export function materialLabel(lot: Lot) {
  const m = lot.material!
  return materialName(base(lot.key), m) + (lot.count > 1 ? ' × ' + lot.count : '')
}
