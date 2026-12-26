import { Bot, options } from './bot.ts'
import { look } from './readout.ts'
import { Session } from './session.ts'

export async function hunt(bot: Bot) {
  const session = new Session(bot)
  console.log('Recording', session.recorder.path)
  for (let i = 0; i < 20 && !bot.state.inventory.spear && bot.me.gear.weapon !== 'spear'; i++) {
    if (bot.state.grave) throw Error('Recover your pack before hunting')
    const command = bot.state.inventory.logs ? 'craft spear' : 'gather logs'
    const result = await session.run(command)
    console.log(result)
    await session.retreat
    if (result.status === 'failure' && command === 'craft spear' && result.changes.inventory) continue
    if (result.status !== 'success') throw Error('Stopped preparing spear')
  }
  if (!bot.state.inventory.spear && bot.me.gear.weapon !== 'spear') throw Error('No spear after 20 attempts')
  const result = await session.run('hunt deer')
  console.log(result)
  await session.retreat
  if (result.status !== 'success') throw Error('Deer hunt ' + result.status)
}

if (import.meta.main) {
  const { create, gains } = options(process.argv.slice(2))
  const bot = await Bot.connect(create, console.log, gains)
  try {
    console.log(look(bot))
    await hunt(bot)
  } finally {
    console.log(look(bot))
    bot.close()
  }
}
