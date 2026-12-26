import { createInterface } from 'node:readline'
import { Bot, options } from './bot.ts'
import { look } from './readout.ts'
import { help, Session } from './session.ts'

const { create, json, gains } = options(process.argv.slice(2))
const log = (message: string) => {
  if (!json) console.log(message)
}
const bot = await Bot.connect(create, log, gains)
if (gains > 1) console.error('Local QA progression ×' + gains)
const session = new Session(bot, log)
console.error('Recording ' + session.recorder.path)
log(look(bot))
log(help)
const input = createInterface({ input: process.stdin, terminal: !!process.stdin.isTTY })
let pending = Promise.resolve()
async function run(command: string) {
  const result = await session.run(command)
  if (json) console.log(JSON.stringify(result))
  else {
    console.log('#' + result.id, result.status, result.command, result.ms + 'ms', result.detail)
    if (result.changes.damageTaken) console.log('Damage taken', result.changes.damageTaken)
    if (result.changes.skills) console.log('Skill gains', result.changes.skills)
  }
}
bot.onDisconnect = error => {
  console.error(error.message)
  input.close()
}
input.on('line', line => {
  const command = line.trim().toLowerCase()
  if (!command) return
  if (command === 'quit') return input.close()
  if (process.stdin.isTTY) void run(command)
  else pending = pending.then(() => run(command)).then(() => session.retreat)
})
input.on('SIGINT', () => void run('stop'))
input.on('close', async () => {
  await pending
  await session.retreat
  bot.onDisconnect = undefined
  bot.close()
})
