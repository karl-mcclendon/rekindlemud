import catalog from '../../data/crafting.json' with { type: 'json' }
import { base, details, packed } from '../../web/items.ts'
import type { Lot, State, Tile } from '../../web/protocol.ts'
import type { Bot } from './bot.ts'

function position(t: Tile) {
  return t.x + ',' + t.z
}

function label(lot: Lot) {
  return [lot.count > 1 ? lot.count + '×' : '', lot.material?.species, base(lot.key), details(lot)]
    .filter(Boolean).join(' ')
}

export function inventory(s: State) {
  const worn = [s.worn.weapon, s.worn.shield, ...Object.values(s.worn.armor)]
  const items = packed(s, Object.keys(s.inventory))
  return [
    'Equipped  ' + (worn.filter((l): l is Lot => !!l).map(label).join(', ') || 'none'),
    'Pack  ' + [s.coins + ' coins', ...items.map(label)].join(', '),
  ].join('\n')
}

export function look(bot: Bot) {
  const { state: s, me } = bot
  const skills = Object.entries(s.skills).filter(([, value]) => value).map(([name, v]) => name + ' ' + v.toFixed(1))
  return [
    [me.name, s.area, position(me), 'HP ' + s.vitals.hp + '/' + s.vitals.max_hp,
      'Stamina ' + s.stamina + '/' + s.max_stamina, s.activity?.label, s.hunting && 'hunting',
      s.goal && 'goal ' + JSON.stringify(s.goal), s.grave && 'grave ' + position(s.grave)].filter(Boolean).join('  '),
    'STR ' + s.stats.str + '  DEX ' + s.stats.dex + '  INT ' + s.stats.int + '  ' + skills.join(', '),
    inventory(s),
    ...bot.actors().map(a => [a.id, a.name, position(a), a.vitals && a.vitals.hp + ' HP'].filter(Boolean).join(' ')),
    ...s.corpses.map(c => 'Carcass ' + c.id + ' ' + c.kind + ' ' + position(c)),
    ...s.drops.map(d => 'Dropped ' + label(d.lot) + ' ' + position(d)),
    ...s.campfires.map(t => 'Campfire ' + position(t)),
  ].join('\n')
}

export function recipes(s: State, search = '') {
  return catalog.recipes.filter(r => [r.output, r.skill, r.station].some(k =>
    k.toLowerCase().includes(search.toLowerCase()))).map(r => {
    const inputs = Object.entries(r.inputs).map(([item, count]) => item + ' ' + (s.inventory[item] ?? 0) + '/' + count)
    return [r.output, r.station, r.skill + ' ' + s.skills[r.skill] + '/' + r.minimum, ...inputs].join('  ')
  }).join('\n')
}
