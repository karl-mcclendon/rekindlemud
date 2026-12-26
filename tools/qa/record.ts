import { appendFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Bot } from './bot.ts'
import type { Message } from '../../web/protocol.ts'

export function snapshot(b: Bot) {
  const s = b.state
  return {
    position: [b.me.x, b.me.z], hp: s.vitals.hp, stamina: s.stamina, coins: s.coins,
    inventory: s.inventory, worn: s.worn, skills: s.skills, stats: s.stats, grave: s.grave,
  }
}

type Snapshot = ReturnType<typeof snapshot>

export function changes(before: Snapshot, after: Snapshot) {
  const result: Record<string, unknown> = {}
  for (const key of Object.keys(after) as (keyof Snapshot)[]) {
    const a = before[key], b = after[key]
    if (a === b || JSON.stringify(a) === JSON.stringify(b)) continue
    if (key === 'skills' || key === 'inventory') {
      const delta: Record<string, number> = {}
      for (const item of new Set([...Object.keys(before[key]), ...Object.keys(after[key])])) {
        const diff = (after[key][item] ?? 0) - (before[key][item] ?? 0)
        if (diff) delta[item] = Number(diff.toFixed(1))
      }
      result[key] = delta
    } else result[key] = [a, b]
  }
  return result
}

export class Recorder {
  damageTaken = 0
  readonly directory = fileURLToPath(new URL('../../.local/qa/' + new Date().toISOString().replaceAll(':', '-') + '/', import.meta.url))
  readonly path = this.directory + 'session.jsonl'
  private start = performance.now()
  private previous: Snapshot
  private bot: Bot

  constructor(bot: Bot) {
    this.bot = bot
    mkdirSync(this.directory, { recursive: true })
    this.previous = snapshot(bot)
    this.write('start', { ...this.previous, gains: bot.gains })
  }

  write(event: string, data: unknown) {
    const row = { ms: Math.round(performance.now() - this.start), tick: this.bot.state.tick, event, data }
    appendFileSync(this.path, JSON.stringify(row) + '\n', { mode: 0o600 })
  }

  frame(msg: Message) {
    if (msg.type === 'line' && !msg.speaker && ['system', 'error', 'gain'].includes(msg.kind)) {
      this.write(msg.kind, msg.text)
    }
    if (msg.type !== 'state' && msg.type !== 'delta') return
    const current = snapshot(this.bot)
    this.damageTaken += Math.max(0, this.previous.hp - current.hp)
    const delta = changes(this.previous, current)
    this.previous = current
    if (Object.keys(delta).length) this.write('change', delta)
  }
}
