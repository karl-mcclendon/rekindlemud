import type catalog from '../data/crafting.json'
import type { Material } from './protocol'

export function craftsmanship(thirds: number, profession: keyof typeof catalog.craftsmanship, skill: number): number
export function quality(m: Material): number
export function grade(m: Material): string
export function protection(m: Material): number
