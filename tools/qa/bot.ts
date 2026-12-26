import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { applyFrame, type Action, type BankBox, type BankTransfer, type Line, type Message, type Session, type State, type Tile } from '../../web/protocol.ts'
import { huntingGrounds, indoorStations, isTree, localTile, type WorldMap } from '../../web/world.ts'
import { cameraBounds } from '../../web/visibility.ts'

const viewport = { width: 1440, height: 900 }
const origin = 'http://127.0.0.1:4000'
const profile = new URL('../../.local/qa-bot.json', import.meta.url)

async function login(create: boolean) {
  if (create && !existsSync(profile)) {
    const password = randomBytes(24).toString('hex')
    await mkdir(new URL('.', profile), { recursive: true })
    await writeFile(profile, JSON.stringify({ email: 'qabot@example.test', password }), { mode: 0o600, flag: 'wx' })
  }
  if (!existsSync(profile)) throw Error('Create the QA player first with npm run qa:bot -- --create')
  const credentials = await readFile(profile, 'utf8')
  let cookie = ''
  async function post(route: string, body: string): Promise<Session> {
    const response = await fetch(origin + '/api/' + route, {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    })
    if (!response.ok) throw Error(route + ' ' + response.status + ' ' + await response.text())
    const issued = response.headers.get('set-cookie')
    if (issued) cookie = issued.split(';')[0]
    return response.json()
  }
  const session = await post(create ? 'register' : 'login', credentials)
  if (session.role !== 'player') throw Error('QA requires a player account')
  const character = session.characters[0] ?? (await post('character', JSON.stringify({
    slot: 0, name: 'Qabot', cloak: 3, skin: 2, style: 1,
  }))).characters[0]
  if (!character) throw Error('No QA character')
  const Socket = WebSocket as typeof WebSocket & {
    new (url: URL, options: { headers: Record<string, string> }): WebSocket
  }
  const url = new URL('/ws?character=' + character.id, origin)
  url.protocol = 'ws:'
  return new Socket(url, { headers: { Origin: origin, Cookie: cookie } })
}

export function distance(a: Tile, b: Tile) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))
}

export class Bot {
  state!: State
  world!: WorldMap
  journal: Line[] = []
  bank: BankBox | null = null
  defend = true
  private socket: WebSocket
  private failure?: Error
  private watchers = new Set<(message?: Message) => void>()

  constructor(socket: WebSocket, log: (line: string) => void = console.log) {
    this.socket = socket
    const fail = (reason: string) => {
      this.failure ??= Error(reason)
      for (const check of this.watchers) check()
      socket.close()
    }
    socket.onerror = () => fail('WebSocket error')
    socket.onclose = e => fail('Disconnected ' + e.code + ' ' + e.reason)
    socket.onmessage = event => {
      const msg: Message = JSON.parse(event.data)
      if (msg.type === 'world' && 'world' in msg) this.world = msg.world
      if (msg.type === 'delta' || msg.type === 'state') {
        const update = applyFrame(this.state, msg)
        if (!update) return fail('Out of sync at tick ' + msg.tick)
        this.state = update.state
      }
      if (msg.type === 'line' && (!msg.speaker || this.state?.actors.get(msg.speaker)?.kind === 'villager')) {
        this.journal.push(msg)
        if (this.journal.length > 100) this.journal.shift()
        log(msg.kind + ' ' + msg.text)
        if (this.defend && this.state && !this.state.grave && msg.kind === 'system'
            && msg.text === 'A bear growls and turns toward you.') {
          log('Defending against bear')
          this.send({ type: 'attack', id: 'bear' })
        }
      }
      if (msg.type === 'station') log('Station ' + msg.at.x + ',' + msg.at.z)
      if (msg.type === 'bank') {
        this.bank = msg.box
        log(msg.error ?? (msg.box ? 'Bank  ' + msg.box.coins + ' coins  ' + msg.box.slots.flatMap((lot, i) =>
          lot ? [i + ' ' + lot.count + '× ' + lot.key] : []).join(', ') : 'Bank closed'))
      }
      for (const check of this.watchers) check(msg)
    }
  }

  static async connect(create = false, log?: (line: string) => void) {
    const bot = new Bot(await login(create), log)
    try {
      await bot.wait(() => Boolean(bot.world))
      bot.send({ type: 'viewport', ...viewport })
      return bot
    } catch (error) {
      bot.close()
      throw error
    }
  }

  get me() { return this.state.actors.get(this.state.me)! }

  nearest<T extends Tile>(items: T[]) {
    return [...items].sort((a, b) => distance(this.me, a) - distance(this.me, b))
  }

  actors(kind?: string) {
    const visible = cameraBounds(this.world, this.me, viewport.width, viewport.height)
    return this.nearest([...this.state.actors.values()].filter(a =>
      a !== this.me && (!kind || a.kind === kind) && visible(a) && (a.floor ?? 0) === (this.me.floor ?? 0)))
  }

  sites(kind: string) {
    if (kind === 'bear' || kind === 'sheep' || kind === 'deer') {
      return this.nearest(huntingGrounds(this.world, kind).map(t => ({ ...t, kind })))
    }
    const objects = this.world.objects
    if (kind === 'teller') {
      return this.nearest(objects.filter(o => o.kind === 'bank').map(o => ({ ...localTile(o, 0, -1), kind })))
    }
    const sites = [...objects, ...objects.flatMap(indoorStations)]
    return this.nearest(sites.filter(o => kind === 'tree' ? isTree(o.kind) : o.kind === kind)
      .filter(o => ![...this.state.stumps, ...this.state.depleted].some(t => !distance(t, o))))
  }

  async move({ x, z }: Tile, run = true) {
    if (!distance(this.me, { x, z }) && !this.state.goal) return
    let moving = false
    await this.act({ type: 'move', x, z, run }, s => {
      if (s.goal) moving = true
      return !s.goal && (moving || !distance(this.me, { x, z }))
    }, 90000)
    if (distance(this.me, { x, z })) throw Error('Stopped at ' + this.me.x + ',' + this.me.z)
  }

  async door({ x, z }: Tile, open = true) {
    const matches = (s: State) => Boolean(s.doors?.some(d => !distance(d, { x, z }))) === open
    if (!matches(this.state)) await this.act({ type: 'door', x, z, open, run: true }, matches, 90000)
  }

  async station({ x, z }: Tile) {
    await this.act({ type: 'station', x, z, run: true }, (_, msg) =>
      (msg.type === 'station' && !distance(msg.at, { x, z })) || (msg.type === 'bank' && !!msg.box), 90000)
    return { x, z }
  }

  async transfer(action: BankTransfer) {
    if (!this.bank) throw Error('Open the bank first')
    const revision = this.bank.revision
    await this.act({ type: 'bank', revision, action }, (_, msg) => {
      if (msg.type !== 'bank') return false
      if (msg.error || !msg.box) throw Error(msg.error ?? 'Bank closed')
      return msg.box.revision > revision
    })
  }

  async use(item: string) {
    const inventory = this.state.inventory
    await this.act({ type: 'use', item }, s => s.inventory !== inventory)
  }

  async recover() {
    if (!this.state.grave) throw Error('No cairn to recover')
    await this.act({ type: 'recover' }, s => !s.grave, 120000)
  }

  async work(action: Action & { type: 'craft' | 'skin' | 'chop' | 'gather' | 'shear' }) {
    let started = false
    let receipt = false
    await this.act(action, (s, msg) => {
      if (s.activity) started = true
      if (started && msg.type === 'line' && msg.kind === 'system' && msg.text.includes(' × ')) receipt = true
      return started && !s.activity && (action.type !== 'craft' || receipt)
    }, 90000)
  }

  async craft(item: string, at?: Tile, material?: string, all = false) {
    const count = () => this.state.inventory[item] ?? 0
    const before = count()
    await this.work({ type: 'craft', item, at: at && { x: at.x, z: at.z }, material, all })
    return count() - before
  }

  async fight(id: string) {
    const body = () => this.state.corpses.find(c => c.animal === id)
    let engaged = false
    await this.act({ type: 'attack', id }, s => {
      if (s.hunting) engaged = true
      return !!body() || (engaged && !s.hunting)
    }, 45000)
    const corpse = body()
    if (!corpse) throw Error('Lost target ' + id)
    return corpse
  }

  send(action: Action) {
    if (this.failure) throw this.failure
    this.socket.send(JSON.stringify(action))
  }

  wait(ready: (s: State, message?: Message) => boolean, timeout = 15000) {
    return new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        clearTimeout(timer)
        this.watchers.delete(check)
        if (error) reject(error)
        else resolve()
      }
      const check = (msg?: Message) => {
        if (this.failure) return finish(this.failure)
        try {
          if (this.state && ready(this.state, msg)) finish()
        } catch (err) {
          finish(err as Error)
        }
      }
      const timer = setTimeout(() => finish(Error('Timed out after ' + timeout + ' ms')), timeout)
      this.watchers.add(check)
      check()
    })
  }

  async act(action: Action, done: (s: State, msg: Message) => boolean, timeout?: number) {
    this.send(action)
    await this.wait((s, msg) => {
      if (!msg) return false
      if (msg.type === 'line' && msg.kind === 'error') throw Error(msg.text)
      return done(s, msg)
    }, timeout)
  }

  close() { this.socket.close() }
}
