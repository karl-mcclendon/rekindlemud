import type { Species, WorldMap } from './world'

export type Tile = { x: number; z: number }
export type Position = Tile & { floor?: number }
export type NextStep = Position & { running: boolean; step_ms: number }
export type Goal = Position | { target: Position | string; working: boolean }

export type Clothes = { cloak?: number; shirt?: number; pants?: number; boots?: number }

export type Appearance = Clothes & {
  cloak: number
  skin: number
  style: number
  figure?: number
  hair?: number
  facialHair?: number
  glasses?: number
  hood?: boolean
}

export type Character = Appearance & { name: string }
export type Inventory = { axes: number; logs: number } & Record<string, number>
export type Material = { species: 'deer' | 'bear'; original: number; units: number; quality_thirds: number; hardened: boolean }
export type Lot = { key: string; count: number; condition?: { current: number; max: number }; material?: Material; preview?: [units: number, qualityThirds: number][] }
type Lots = Record<string, Lot[]>
type Worn = { weapon: Lot | null; shield: Lot | null; armor: Record<string, Lot> }
export type Drop = Tile & { item: string; count: number; lot: Lot }
export type Gear = { weapon?: 'shears' | 'knife' | 'pickaxe' | 'spear' | 'sword'; shield: boolean; armor: Partial<Record<string, string>>; clothes: Clothes }
type Vitals = { hp: number; max_hp: number; shorn?: boolean }
type Activity = { label: string; start: number; end: number; batch?: [number, number] }
export type Swing = Tile & { hit: number; skinning?: boolean }
export type Corpse = Tile & { id: number; animal: string; kind: 'deer' | 'bear' | 'sheep'; shorn?: boolean; dx: number; dz: number }

export type RosterCharacter = Character & { id: number; gear: Gear; axe: boolean }
export type Session = {
  accountId: string | null
  role: 'player' | 'gm' | 'admin' | null
  email: string | null
  characters: (RosterCharacter | null)[]
  world: string | null
  online: number
}

export type Actor = Position &
  Character & {
    id: string
    kind?: Species
    dx: number
    dz: number
    running: boolean
    step_ms: number
    axe?: boolean
    swing?: Swing
    vitals?: Vitals
    gear: Gear
    strike?: number
  }

export type TrainingMode = 'raise' | 'lower' | 'lock'
type Training = Partial<Record<string, TrainingMode>>
export type Stats = { str: number; int: number; dex: number }

type Snapshot = {
  type: 'state'
  tick: number
  me: string
  actors: Actor[]
  training: Training
  stats: Stats
  skills: Record<string, number>
  area: string
  goal: Goal | null
  next_step: NextStep | null
  inventory: Inventory
  lots: Lots
  worn: Worn
  coins: number
  vitals: Vitals
  stamina: number
  max_stamina: number
  grave: Tile | null
  corpses: Corpse[]
  drops: Drop[]
  campfires: Tile[]
  depleted: Tile[]
  activity: Activity | null
  hunting: boolean
  axes: Tile[]
  stumps: Tile[]
  doors?: Tile[]
}

type TileChanges<T extends Tile = Tile> = { put?: T[]; remove?: Tile[] }

export type Delta = {
  type: 'delta'
  tick: number
  base: number
  added?: Actor[]
  removed?: string[]
  slain?: string[]
  moves?: [id: string, x: number, z: number, floor: number, dx: number, dz: number, step_ms: number, running: boolean][]
  hands?: [id: string, axe: boolean, swing: Swing | null][]
  effects?: [id: string, gear: Gear, vitals: Vitals | null, strike: number][]
  training?: Training
  stats?: Stats
  skills?: Record<string, number>
  vitals?: Vitals
  stamina?: number
  max_stamina?: number
  grave?: Tile | null
  corpses?: Corpse[]
  drops?: TileChanges<Drop>
  campfires?: TileChanges
  depleted?: TileChanges
  activity?: Activity | null
  hunting?: boolean
  inventory?: Inventory
  lots?: Lots
  worn?: Worn
  coins?: number
  axes?: TileChanges
  stumps?: TileChanges
  goal?: Goal | null
  next_step?: NextStep | null
  doors?: TileChanges
}

export type State = Omit<Snapshot, 'actors'> & { actors: Map<string, Actor> }

function updateTiles<T extends Tile>(current: T[], changes: TileChanges<T>) {
  const key = (tile: Tile) => tile.x + ',' + tile.z
  const tiles = new Map(current.map(tile => [key(tile), tile]))
  for (const tile of changes.remove ?? []) tiles.delete(key(tile))
  for (const tile of changes.put ?? []) tiles.set(key(tile), tile)
  return [...tiles.values()]
}

export function applyFrame(state: State | undefined, frame: Snapshot | Delta) {
  if (frame.type === 'state') {
    const actors = new Map(frame.actors.map(actor => [actor.id, actor]))
    const removed = state ? [...state.actors.keys()].filter(id => !actors.has(id)) : []
    return { state: { ...frame, actors }, changed: frame.actors, removed }
  }
  if (!state || frame.base !== state.tick || frame.tick <= frame.base) return
  const changed = [...(frame.added ?? [])]
  for (const [id, x, z, floor, dx, dz, step_ms, running] of frame.moves ?? []) {
    const actor = state.actors.get(id)
    if (!actor) return
    changed.push({ ...actor, x, z, floor, dx, dz, step_ms, running })
  }
  for (const [id, axe, swing] of frame.hands ?? []) {
    let actor = changed.find(a => a.id === id)
    if (!actor) {
      const previous = state.actors.get(id)
      if (!previous) return
      actor = { ...previous }
      changed.push(actor)
    }
    actor.axe = axe
    actor.swing = swing ?? undefined
  }
  for (const [id, gear, vitals, strike] of frame.effects ?? []) {
    let actor = changed.find(a => a.id === id)
    if (!actor) {
      const previous = state.actors.get(id)
      if (!previous) return
      actor = { ...previous }
      changed.push(actor)
    }
    actor.gear = gear
    actor.vitals = vitals ?? undefined
    actor.strike = strike
  }
  const removed = frame.removed ?? []
  for (const id of removed) state.actors.delete(id)
  for (const actor of changed) state.actors.set(actor.id, actor)
  state.tick = frame.tick
  if (frame.goal !== undefined) state.goal = frame.goal
  if (frame.next_step !== undefined) state.next_step = frame.next_step
  if (frame.doors) state.doors = updateTiles(state.doors ?? [], frame.doors)
  if (frame.inventory) state.inventory = frame.inventory
  if (frame.lots) state.lots = frame.lots
  if (frame.worn) state.worn = frame.worn
  if (frame.coins !== undefined) state.coins = frame.coins
  if (frame.axes) state.axes = updateTiles(state.axes, frame.axes)
  if (frame.stumps) state.stumps = updateTiles(state.stumps, frame.stumps)
  if (frame.training) state.training = frame.training
  if (frame.skills) state.skills = frame.skills
  if (frame.stats) state.stats = frame.stats
  if (frame.vitals) state.vitals = frame.vitals
  if (frame.stamina !== undefined) state.stamina = frame.stamina
  if (frame.max_stamina !== undefined) state.max_stamina = frame.max_stamina
  if (frame.grave !== undefined) state.grave = frame.grave
  if (frame.depleted) state.depleted = updateTiles(state.depleted, frame.depleted)
  if (frame.corpses) state.corpses = frame.corpses
  if (frame.drops) state.drops = updateTiles(state.drops, frame.drops)
  if (frame.campfires) state.campfires = updateTiles(state.campfires, frame.campfires)
  if (frame.activity !== undefined) state.activity = frame.activity
  if (frame.hunting !== undefined) state.hunting = frame.hunting
  return { state, changed, removed }
}

export type Line = {
  type: 'line'
  kind: 'system' | 'global' | 'say' | 'emote' | 'gain' | 'error' | 'look'
  text: string
  title?: string
  speaker?: string
  speakerName?: string
  offers?: Record<string, { price: number; material?: Material }>
  destination?: Tile & { label: string }
  sound?: 'recall'
}

export type Target = { id: number; name: string }
export type BankBox = { slots: (Lot | null)[]; coins: number; revision: number }
export type BankTransfer =
  | { op: 'deposit'; item: string; count: number; to?: number }
  | { op: 'withdraw'; from: number; count: number }
  | { op: 'move'; from: number; to: number; count: number }
  | { op: 'coins'; deposit: boolean; count: number }
export type Message = { type: 'targets'; targets: Target[] } | { type: 'station'; at: Tile }
  | { type: 'tellers'; visible: Tile[] }
  | { type: 'bank'; box: BankBox | null; error?: string }
  | { type: 'world'; world: WorldMap } | { type: 'world'; cached: true } | Snapshot | Delta | Line

export type Action =
  | { type: 'training'; field: string; mode: TrainingMode }
  | { type: 'bank'; revision: number; action: BankTransfer }
  | { type: 'closebank' }
  | { type: 'targets' }
  | { type: 'addcoins'; target: number; amount: number }
  | { type: 'set'; target: number; field: string; value: number }
  | { type: 'viewport'; width: number; height: number }
  | { type: 'trade'; id: string; item: string; buy: boolean; count: number }
  | { type: 'craft'; item: string; at?: Tile; materials?: Record<string, number>; all?: boolean }
  | { type: 'use'; item: string }
  | { type: 'place'; item: 'campfire'; x: number; z: number }
  | { type: 'gather' | 'take' | 'teleport'; x: number; z: number }
  | { type: 'drop'; item: string; count: number }
  | { type: 'give'; to: string; item: string; count: number }
  | { type: 'skin'; id: number }
  | { type: 'attack' | 'shear'; id: string }
  | { type: 'recover' }
  | { type: 'find'; x: number; z: number; run: boolean }
  | { type: 'pickup'; x: number; z: number; run: boolean; equip: boolean }
  | { type: 'equip'; equipped: boolean }
  | { type: 'chop' | 'station'; x: number; z: number; run: boolean }
  | { type: 'stairs'; run: boolean }
  | { type: 'door'; x: number; z: number; open: boolean; run: boolean }
  | { type: 'move'; x: number; z: number; run: boolean }
  | { type: 'step'; dx: number; dz: number; run: boolean }
  | { type: 'stop' }
  | { type: 'command'; text: string }
