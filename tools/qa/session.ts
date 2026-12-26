import type { Message } from '../../web/protocol.ts'
import { Bot, distance, Interrupted, TimedOut } from './bot.ts'
import { location, Play } from './play.ts'
import { inventory, look, recipes } from './readout.ts'
import { changes, Recorder, snapshot } from './record.ts'
import { screenshot } from './screenshot.ts'

export const help = [
  'observe | inspect <inventory|skills|travel> | find <site> | recipes [filter] | journal',
  'equip <item> [species] | use <item> | heal',
  'travel <site> | move <x> <z> | recall | recover',
  'hunt <animal> | gather <logs|wheat|ore> [count] | craft <item> [all] [species]',
  'buy <item> [count] | sell <item> [count] | safety <on|off> | retreat | stop',
  'screenshot [inventory|map] | quit',
].join('\n')

function quantity(value = '1') {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 1 || n > 100) throw Error('Count must be 1–100')
  return n
}

type Status = 'success' | 'failure' | 'interrupted' | 'timeout'
export type Result = {
  id: number; command: string; status: Status; ms: number; detail: unknown
  changes: Record<string, unknown>
}

export class Session {
  readonly play: Play
  readonly recorder: Recorder
  retreat?: Promise<void>
  private bot: Bot
  private sequence = 0
  private active?: { controller: AbortController; verb: string }
  private healAt = 0
  private notify: (text: string) => void

  constructor(bot: Bot, notify: (text: string) => void = console.log) {
    this.bot = bot
    this.play = new Play(bot)
    this.notify = notify
    this.recorder = new Recorder(bot)
    bot.defend = false
    bot.onAction = action => {
      if (action.type !== 'command' || action.text === 'recall' || action.text.startsWith('talk ')) {
        this.recorder.write('action', action)
      }
      if (action.type === 'use' && ['bandage', 'cooked', 'bread'].includes(action.item)) this.healAt = performance.now() + 4200
    }
    bot.onFrame = msg => {
      this.recorder.frame(msg)
      this.protect(msg)
    }
  }

  private medicine() {
    const pack = this.bot.state.inventory
    return pack.bandage ? 'bandage' : pack.cooked ? 'cooked' : undefined
  }

  private protect(msg: Message) {
    const b = this.bot
    const s = b.state
    if (!this.play.safe || s.grave || this.active?.verb === 'retreat') return
    const bear = msg.type === 'line' && msg.kind === 'system' && msg.text === 'A bear growls and turns toward you.'
    const fighting = s.hunting || bear
    if (!fighting) return
    const hp = s.vitals.hp
    const medicine = this.medicine()
    if (medicine && hp <= s.vitals.max_hp * .6 && performance.now() >= this.healAt) {
      this.notify('Healing with ' + medicine)
      b.send({ type: 'use', item: medicine })
    }
    const danger = bear && this.play.prey !== 'bear'
    if (danger || hp <= 30 || s.stamina < 8) {
      const reason = danger ? 'Unexpected bear' : 'Low health or stamina'
      this.notify(reason + ', retreating to spawn')
      this.recorder.write('retreat', reason)
      this.active?.controller.abort(new Interrupted(reason))
      this.retreat = this.run('retreat').then(result => {
        this.notify(b.state.grave ? 'Defeated' : result.status === 'success' ? 'Back at spawn' : 'Retreat ' + result.status)
      })
    }
  }

  private async execute(command: string, id: number) {
    const [verb, arg, extra, last, ...rest] = command.split(/\s+/)
    const b = this.bot
    if (rest.length || (last && verb !== 'craft') ||
        (extra && !['craft', 'equip', 'move', 'gather', 'buy', 'sell'].includes(verb)) ||
        (arg && ['help', 'observe', 'journal', 'stop', 'retreat', 'recover', 'recall', 'heal'].includes(verb))) {
      throw Error('Unexpected arguments')
    }
    switch (verb) {
      case 'help': return help
      case 'observe': return look(b)
      case 'inspect':
        if (arg === 'inventory' || arg === 'equipment') return inventory(b.state)
        if (arg === 'skills') return b.state.skills
        if (arg === 'travel') return location(b)
        throw Error('Inspect inventory, equipment, skills or travel')
      case 'journal': return b.journal.slice(-10).map(l => l.text).join('\n')
      case 'recipes': return recipes(b.state, arg)
      case 'find': {
        const sites = this.play.find(arg)
        if (!sites.length) throw Error('Unknown or unavailable site ' + arg)
        return sites.slice(0, 5).map(({ kind, x, z }) => ({ kind, x, z, distance: distance(b.me, { x, z }) }))
      }
      case 'screenshot': return screenshot(b, this.recorder.directory + id + '.png', arg)
      case 'stop':
        this.active?.controller.abort(new Interrupted('Stopped by operator'))
        b.send({ type: 'stop' })
        return 'Stop requested'
      case 'safety':
        if (!['on', 'off'].includes(arg)) throw Error('Use safety on or safety off')
        this.play.safe = arg === 'on'
        return { safety: this.play.safe }
      case 'retreat':
        await b.move(b.world.spawn)
        return location(b)
      case 'move': {
        const x = Number(arg), z = Number(extra)
        if (!Number.isInteger(x) || !Number.isInteger(z) || !b.world.terrain[z]?.[x]) throw Error('Coordinates outside map')
        await b.move({ x, z })
        return location(b)
      }
      case 'travel': return this.play.travel(arg)
      case 'recover': await b.recover(); return inventory(b.state)
      case 'recall':
        await b.act({ type: 'command', text: 'recall' }, (_, m) => m.type === 'line' && m.sound === 'recall')
        return location(b)
      case 'heal': {
        const medicine = this.medicine()
        if (!medicine) throw Error('No bandage or cooked meat')
        if (performance.now() < this.healAt) throw Error('Supplies on cooldown')
        await b.use(medicine)
        return b.state.vitals
      }
      case 'equip': await this.play.equip(arg, extra); return inventory(b.state)
      case 'use':
        if (!arg || arg === 'campfire') throw Error('Choose a consumable or equipment')
        await b.use(arg)
        return inventory(b.state)
      case 'hunt': return this.play.hunt(arg)
      case 'gather': return this.play.gather(arg, quantity(extra))
      case 'craft': {
        const args = [extra, last].filter(Boolean)
        return this.play.craft(arg, args.includes('all'), args.find(k => k !== 'all'))
      }
      case 'buy':
      case 'sell': return this.play.trade(arg, quantity(extra), verb === 'buy')
      default: throw Error('Unknown command. Type help')
    }
  }

  async run(command: string): Promise<Result> {
    const id = ++this.sequence
    const start = performance.now()
    command = command.trim().toLowerCase()
    const b = this.bot
    let before: ReturnType<typeof snapshot> | undefined
    const damage = this.recorder.damageTaken
    const controller = new AbortController()
    const verb = command.split(/\s+/)[0]
    const read = ['observe', 'inspect', 'help', 'find', 'recipes', 'journal', 'screenshot', 'stop'].includes(verb)
    this.recorder.write('command', { id, command })
    let status: Status = 'success'
    let detail: unknown
    try {
      if (!read) {
        if (this.active && command !== 'retreat') throw Error('Busy. Use observe or stop')
        this.active?.controller.abort(new Interrupted('Operator requested retreat'))
        this.active = { controller, verb }
        before = snapshot(b)
      }
      const outcome = await b.operation.run(controller.signal, () => this.execute(command, id))
      controller.signal.throwIfAborted()
      detail = outcome
      if (outcome && typeof outcome === 'object' && 'made' in outcome && !outcome.made) {
        status = 'failure'
        detail = { ...outcome, reason: 'Craft failed, materials consumed' }
      }
    } catch (error) {
      status = error instanceof Interrupted ? 'interrupted' : error instanceof TimedOut ? 'timeout' : 'failure'
      detail = { reason: error instanceof Error ? error.message : String(error), ...location(b) }
      if (status === 'timeout' && this.active?.controller === controller) b.send({ type: 'stop' })
    } finally {
      if (this.active?.controller === controller) this.active = undefined
    }
    const result = { id, command, status, ms: Math.round(performance.now() - start), detail,
      changes: before ? changes(before, snapshot(b)) : {} }
    if (before && this.recorder.damageTaken > damage) result.changes.damageTaken = this.recorder.damageTaken - damage
    this.recorder.write('result', result)
    return result
  }
}
