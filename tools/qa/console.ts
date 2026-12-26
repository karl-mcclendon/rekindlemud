import { start } from 'node:repl'
import { Bot } from './bot.ts'
import { hunt } from './hunt.ts'
import { look, recipes } from './readout.ts'

const bot = await Bot.connect(process.argv.includes('--create'))
const read = () => console.log(look(bot))
read()
console.log('look()   sites("tree")   recipes("Carpentry")   await hunt()   .exit')
const shell = start({ prompt: 'qa> ', ignoreUndefined: true })
Object.assign(shell.context, {
  b: bot, look: read, hunt: () => hunt(bot),
  sites: (kind: string) => bot.sites(kind).slice(0, 5),
  recipes: (search?: string) => console.log(recipes(bot.state, search)),
})
shell.on('exit', () => bot.close())
