import type { Actor, Character, Gear, Tile } from '../protocol.ts'
import type { Swing } from './gear.ts'
import { createFigure, gearIds } from './index.ts'
import type { Height } from './model.ts'
import { wildlife } from './wildlife.ts'

const outfits = new Map([
  ['healer', 'Keeper'],
  ['banker', 'Scribe'],
  ['baker', 'Weaver'],
  ['smith', 'Porter'],
  ['blacksmith', 'Porter'],
  ['mayor', 'Tutor'],
  ['ranger', 'Gatewarden'],
])

export type Model = Tile & Character & Pick<Actor, 'id' | 'kind'>

export function actorFigure(actor: Model, self: boolean, height?: Height) {
  const { kind, name, id } = actor
  const index = kind ? Number(id.slice(1)) || 0 : 0
  const role = kind === 'villager' ? outfits.get(name.toLowerCase().split(/\s+/).pop()!) ?? 'Villager' : null
  const figure = kind === 'deer' || kind === 'bear' || kind === 'sheep'
    ? wildlife(kind, index, height)
    : createFigure(actor, role, self, height)
  const phase = (index * 3.8197) % 10
  return {
    root: figure.root,
    animal: 'model' in figure ? figure.model : undefined,
    dispose: figure.dispose,
    setShorn: 'setShorn' in figure ? figure.setShorn : undefined,
    appear: 'appear' in figure ? figure.appear : undefined,
    setEquipment(axe: boolean, gear: Gear) {
      if ('setGear' in figure) figure.setGear(gearIds(axe, gear), gear.clothes)
    },
    update(dt: number, time: number, moving: boolean, running: boolean, swing?: Swing, attack?: number, fall = 0) {
      if ('setGear' in figure) figure.update(dt, time + phase, moving, running, false, swing, attack)
      else figure.update(dt, time + phase, moving, attack, fall)
    },
  }
}
