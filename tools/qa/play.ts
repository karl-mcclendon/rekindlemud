import catalog from '../../data/crafting.json' with { type: 'json' }
import market from '../../data/market.json' with { type: 'json' }
import { base } from '../../web/items.ts'
import type { Tile, Lot, State } from '../../web/protocol.ts'
import { animals, doorway, hasDoor, inside, objectCells, open, type MapObject } from '../../web/world.ts'
import { Bot, distance, Interrupted } from './bot.ts'

type Site = Tile & { kind: string; room?: MapObject }
const resource: Record<string, string> = { logs: 'tree', wheat: 'wheat', ore: 'ore' }

function power(lot: Lot) {
  const dmg = catalog.damage[base(lot.key) as keyof typeof catalog.damage]
  return Math.round(dmg * catalog.quality[lot.grade!] / 100)
}

export function risk(s: State, kind: string, hp: number) {
  const weapon = s.worn.weapon
  const damage = (weapon ? power(weapon) : 3) + Math.floor(Math.max(0, s.stats.str - 10) / 3)
    + Math.floor(s.skills[weapon ? 'Melee' : 'Wrestling'] / 10) + Math.floor(s.skills.Tactics / 20)
  const blows = Math.ceil(hp / damage)
  const hit = kind === 'bear' ? 27 : kind === 'boar' ? 16 : kind === 'wolf' ? 9 : 0
  const delay = kind === 'bear' ? 1.3 : kind === 'boar' ? 1.5 : 1
  const seconds = (blows - 1) * .9
  const incoming = kind === 'bear' ? 1 + Math.floor(seconds / delay) : Math.ceil(Math.max(0, seconds - .8) / delay)
  return { blows, stamina: blows * 8, damage: incoming * hit, hit }
}

export function location(bot: Bot) {
  const { goal, activity, next_step } = bot.state
  return { x: bot.me.x, z: bot.me.z, goal, next: next_step, activity: activity?.label }
}

export class Play {
  readonly b: Bot
  safe = true
  prey?: string
  private cells: ReturnType<typeof objectCells>
  private ore?: Site[]

  constructor(b: Bot) {
    this.b = b
    this.cells = objectCells(b.world)
  }

  find(name: string): Site[] {
    const b = this.b
    if (name === 'spawn') return [{ ...b.world.spawn, kind: name }]
    if (name === 'campfire') return b.nearest(b.state.campfires.map(t => ({ ...t, kind: name })))
    if (name === 'trader') {
      const traders = b.world.spawns?.filter(s => s.kind === 'villager' && /trader|merchant/i.test(s.name)) ?? []
      return b.nearest(traders.map(s => ({ x: s.area.x, z: s.area.z, kind: s.name })))
    }
    if (name === 'tanner') name = 'tannery'
    if (name === 'ore') {
      if (!this.ore) {
        this.ore = []
        b.world.terrain.forEach((row, z) => {
          for (let x = row.indexOf('m'); x >= 0; x = row.indexOf('m', x + 1)) {
            if (this.adjacent({ x, z })) this.ore!.push({ kind: 'ore', x, z })
          }
        })
      }
      return b.nearest(this.ore.filter(t => !b.state.depleted.some(d => !distance(t, d))))
    }
    return b.sites(resource[name] ?? name)
  }

  adjacent(t: Tile) {
    return this.b.nearest([{ x: t.x - 1, z: t.z }, { x: t.x + 1, z: t.z },
      { x: t.x, z: t.z - 1 }, { x: t.x, z: t.z + 1 }])
      .find(p => open(this.b.world, p.x, p.z, this.cells))
  }

  async outside() {
    const b = this.b
    const room = b.world.objects.find(o => inside(o, b.me))
    if (!room) return
    if (b.me.floor) throw Error('Descend the stairs first')
    await b.door(room)
    await b.move(doorway(room))
  }

  async travel(name: string) {
    const b = this.b
    const site = this.find(name)[0]
    if (!site) throw Error('No known location for ' + name)
    const room = site.room ?? b.world.objects.find(o => hasDoor(o.kind) &&
      (!distance(o, site) || inside(o, site)))
    if (!room || !inside(room, b.me)) {
      await this.outside()
      if (room) {
        await b.move(doorway(room))
        await b.door(room)
      }
    }
    if (site.room || site.kind === 'teller') return b.station(site)
    if (room) return doorway(room)
    const destination = site.kind === 'spawn' || animals.some(k => k === site.kind)
      ? site : this.adjacent(site)
    if (!destination) throw Error('No open tile beside ' + name)
    await b.move(destination)
    return destination
  }

  async equip(item: string, species?: string) {
    const b = this.b
    const { worn, lots } = b.state
    const matches = (l: Lot | null) => l && (l.key === item || base(l.key) === item)
      && (!species || l.material?.species === species)
    if ([worn.weapon, worn.shield, ...Object.values(worn.armor)].some(matches)) return
    const choices = (lots[base(item)] ?? []).filter(l => l.condition && matches(l))
    const best = choices.sort((a, b) => catalog.quality[b.grade!] - catalog.quality[a.grade!]
      || b.condition!.current - a.condition!.current)[0]
    if (!best) throw Error('No equipment matching ' + [species, item].filter(Boolean).join(' '))
    await b.use(best.key)
  }

  async gather(item: string, count: number) {
    const b = this.b
    if (!resource[item]) throw Error('Gather logs, wheat or ore')
    await this.outside()
    if (item !== 'wheat') await this.equip(item === 'logs' ? 'axes' : 'pickaxe')
    const amount = () => b.state.inventory[item] ?? 0
    const before = amount()
    let attempts = 0
    while (amount() - before < count && attempts < 6 * count + 6) {
      const target = this.find(item).find(t => this.adjacent(t))
      if (!target) throw Error('No accessible ' + item)
      if (distance(b.me, target) > 5) await b.move(this.adjacent(target)!)
      const { x, z } = target
      await b.work(item === 'logs' ? { type: 'chop', run: true, x, z } : { type: 'gather', x, z })
      attempts++
    }
    if (amount() - before < count) throw Error('Stopped after ' + attempts + ' attempts')
    return { item, gathered: amount() - before, attempts }
  }

  async craft(item: string, all: boolean, species?: string) {
    const b = this.b
    const recipe = catalog.recipes.find(r => r.output === item)
    if (!recipe) throw Error('Unknown recipe ' + item)
    if (b.state.skills[recipe.skill] < recipe.minimum) throw Error('Requires ' + recipe.minimum + ' ' + recipe.skill)
    let material: string | undefined
    for (const [input, cost] of Object.entries(recipe.inputs)) {
      if (['hide', 'leather', 'hardened_leather'].includes(input)) {
        const choices = (b.state.lots[input] ?? []).filter(l => l.count >= cost &&
          (!species || l.material?.species === species))
        if (choices.length > 1) throw Error('Choose a species from ' + choices.map(l => l.material?.species).join(', '))
        material = choices[0]?.key
        if (!material) throw Error('Requires ' + cost + ' ' + [species, input].filter(Boolean).join(' '))
      } else if ((b.state.inventory[input] ?? 0) < cost) throw Error('Requires ' + cost + ' ' + input)
    }
    let at: Tile | undefined
    if (recipe.station !== 'field') {
      const sources = recipe.sources ?? [recipe.station]
      const fire = this.find('campfire')[0]
      if (sources.includes('campfire') && fire && distance(b.me, fire) <= 1) at = fire
      else {
        const site = b.nearest(sources.flatMap(k => this.find(k)))[0]
        if (!site) throw Error('No station for ' + item)
        await this.travel(site.kind)
        at = site
      }
    }
    const [input, cost] = Object.entries(recipe.inputs)[0]
    const before = b.state.inventory[input]
    const made = await b.craft(item, at, material, all)
    const attempts = (before - (b.state.inventory[input] ?? 0)) / cost
    return { item, made, attempts, failed: attempts - made / recipe.count, material }
  }

  async trade(key: string, count: number, buy: boolean) {
    const b = this.b
    const item = base(key)
    const rate = market[item as keyof typeof market]
    if (!rate || !(buy ? 'buy' in rate || 'tanner' in rate : 'sell' in rate)) throw Error('No offer for ' + item)
    const tanner = buy ? 'tanner' in rate : b.actors().some(a => a.name.endsWith('the Tanner') && distance(b.me, a) <= 4)
    const nearby = () => b.actors('villager').find(a => a.name.endsWith(tanner ? 'the Tanner' : 'the Trader'))
    if (tanner) await this.travel('tannery')
    else if (!nearby()) await this.travel('trader')
    const merchant = nearby()
    if (!merchant) throw Error('Merchant out of sight')
    await b.act({ type: 'command', text: 'talk ' + merchant.id },
      (_, m) => m.type === 'line' && m.speaker === merchant.id && !!m.offers)
    const coins = b.state.coins
    if (buy && ['hide', 'leather', 'hardened_leather'].includes(key)) key += '#deer'
    await b.act({ type: 'trade', id: merchant.id, item: key, count, buy }, s => s.coins !== coins)
    return { item: key, count, coins: b.state.coins - coins, merchant: merchant.name }
  }

  async hunt(kind: string) {
    const b = this.b
    if (!animals.some(a => a === kind)) throw Error('Choose ' + animals.join(', '))
    if (b.state.grave) throw Error('Recover gear first')
    await this.outside()
    const weapon = [b.state.worn.weapon, ...Object.values(b.state.lots).flat()]
      .filter((l): l is Lot => !!l && base(l.key) in catalog.damage)
      .sort((a, b) => power(b) - power(a))[0]
    if (!weapon) throw Error('Bring a weapon')
    const blade = ['knife', 'axes', 'sword'].find(k => b.state.inventory[k] || base(b.state.worn.weapon?.key ?? '') === k)
    if (!blade) throw Error('Bring a blade for skinning')
    await this.equip(weapon.key)
    if (this.safe && kind === 'bear') this.checkFight(kind, 84)
    await b.wait(s => s.stamina >= Math.min(s.max_stamina, 64), 30000)
    if (!b.actors(kind).length) await this.travel(kind)
    const target = b.actors(kind)[0]
    if (!target?.vitals) throw Error('No ' + kind + ' in sight')
    if (this.safe) this.checkFight(kind, target.vitals.hp)
    this.prey = kind
    try {
      const corpse = await b.fight(target.id)
      await this.equip(blade)
      for (let n = 0; n < 6 && b.state.corpses.some(c => c.id === corpse.id); n++) {
        await b.work({ type: 'skin', id: corpse.id })
      }
      const skinned = !b.state.corpses.some(c => c.id === corpse.id)
      await this.equip(weapon.key)
      if (!skinned) throw Error('Killed ' + kind + ' but failed to skin it')
      return { killed: kind, id: target.id, skinned }
    } finally {
      this.prey = undefined
    }
  }

  checkFight(kind: string, hp: number) {
    const s = this.b.state
    const estimate = risk(s, kind, hp)
    if (estimate.damage >= s.vitals.hp || estimate.stamina > s.max_stamina || this.b.actors('bear').length > 1) {
      throw new Interrupted('Unsafe hunt at ' + s.vitals.hp + ' HP. Estimated ' + estimate.damage + ' damage and ' + estimate.stamina + ' stamina')
    }
  }
}
