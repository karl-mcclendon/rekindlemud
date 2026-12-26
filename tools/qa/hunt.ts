import { Bot, distance } from './bot.ts'
import { look } from './readout.ts'

export async function hunt(b: Bot) {
  if (b.state.grave) throw Error('Recover your pack before hunting')
  if (!b.state.inventory.knife && b.me.gear.weapon !== 'knife') throw Error('Bring a skinning knife')
  if (b.me.gear.weapon !== 'spear') {
    for (let i = 0; i < 20 && !b.state.inventory.spear; i++) {
      if (b.state.inventory.logs) {
        await b.craft('spear')
      } else {
        if (!b.me.axe) await b.use('axes')
        const [tree] = b.sites('tree')
        if (!tree) throw Error('No standing trees on this map')
        await b.work({ type: 'chop', x: tree.x, z: tree.z, run: true })
      }
    }
    if (!b.state.inventory.spear) throw Error('No spear after 20 attempts')
    await b.use('spear')
  }

  const herds = b.sites('deer')
  for (const herd of herds.slice(0, 3)) {
    if (b.actors('deer').length) break
    await b.move(herd)
  }
  const [target] = b.actors('deer')
  if (!target) throw Error('No deer in sight after checking nearby herds')
  console.log('Hunting', target.id, 'at distance', distance(b.me, target))
  const corpse = await b.fight(target.id)
  await b.use('knife')
  const before = b.state.inventory.hide ?? 0
  for (let i = 0; i < 6 && b.state.corpses.some(c => c.id === corpse.id); i++) {
    await b.work({ type: 'skin', id: corpse.id })
  }
  await b.use('spear')
  if ((b.state.inventory.hide ?? 0) <= before) throw Error('No hide recovered')
}

if (import.meta.main) {
  const bot = await Bot.connect()
  try {
    console.log(look(bot))
    await hunt(bot)
  } finally {
    console.log(look(bot))
    bot.close()
  }
}
