import { base, details, packed } from './items'
import prices from '../data/market.json'
import { quality } from './quality.js'
import { distance, goods, illustration, lotName } from './crafting'
import { byId, element } from './dom'
import type { Action, Actor, Line, Lot, State } from './protocol'
import { hasDoor, inside, type WorldMap } from './world'
import './market.css'

const rates: Record<string, { buy?: number; tanner?: number; sell?: number }> = prices
const order = Object.keys(rates)
const currency = (amount: number) => amount + (amount === 1 ? ' coin' : ' coins')

export function market(send: (action: Action) => void, signal: AbortSignal, world: WorldMap) {
  const rooms = world.objects.filter(obj => hasDoor(obj.kind))
  const room = (actor: Actor) => rooms.find(building => inside(building, actor))
  let stockKeys: string[]
  let stock: NonNullable<Line['offers']>
  const panel = byId<HTMLDialogElement>('market')
  const title = byId('merchant')
  const buy = byId('market-buy')
  const sell = byId('market-sell')
  const balance = byId('balance')
  const offers = byId('offers')
  const feedback = byId('receipt')
  let trader: Actor
  let buying = true
  let state: State
  let hero: Actor
  let signature = ''
  let rows: ReturnType<typeof offerRow>[] = []

  function offerRow(lot: Lot, price: number) {
    const { key } = lot
    const item = base(key)
    const name = lotName(lot)
    const row = element('div')
    const label = element('span', name)
    const info = element('small')
    label.append(info)
    const button = element('button', currency(price))
    button.dataset.offer = key
    button.ariaLabel = (buying ? 'Buy ' : 'Sell ') + name + ' for ' + currency(price)
    button.onclick = () => send({ type: 'trade', id: trader.id, buy: buying, item: key, count: 1 })
    row.append(illustration(item), label, button)
    return { key, row, name, info, button }
  }

  function draw() {
    const npc = state.actors.get(trader.id)
    const close = npc && !hero.floor && distance(npc, hero) <= 4 && room(npc) === room(hero)
    const next = JSON.stringify([buying, state.lots, state.inventory, state.coins, !!close])
    if (next === signature) return
    signature = next
    balance.textContent = currency(state.coins)
    buy.ariaPressed = String(buying)
    sell.ariaPressed = String(!buying)
    if (!close) {
      rows = []
      const visit = element('button', 'Return to trader')
      visit.className = 'primary'
      visit.onclick = () => {
        panel.close()
        send({ type: 'command', text: 'talk ' + trader.id })
      }
      offers.replaceChildren(element('p', 'Move within four tiles of ' + trader.name + '.'), visit)
      return
    }
    const choices: Lot[] = buying ? stockKeys.map(key => ({
      key, material: stock[key].material,
      count: stock[key].material
        ? state.lots[base(key)]?.find(stack => stack.key === key)?.count ?? 0
        : state.inventory[key] ?? 0,
    })) : packed(state, order)
    const nextRows: typeof rows = []
    for (const lot of choices) {
      const { key, count } = lot
      const item = base(key)
      const price = buying ? stock[key].price : rates[item].sell
      if (!price || (!buying && !count)) continue
      const prior = rows[nextRows.length]
      const entry = prior?.key === key ? prior : offerRow(lot, price)
      nextRows.push(entry)
      const { row, name, info, button } = entry
      const detail = details(lot)
      const stockCount = count + ' in backpack'
      info.textContent = buying && lot.material ? quality(lot.material) + '% quality · ' + stockCount : detail || stockCount
      row.title = lot.material ? [name, detail].filter(Boolean).join(' · ') : detail || goods[item].description
      button.ariaDescription = row.title
      button.disabled = buying && state.coins < price
    }
    if (!nextRows.length) {
      offers.replaceChildren(element('p', 'No goods to sell. Bring timber, wool or crafted goods.'))
    } else if (rows.length !== nextRows.length || nextRows.some((entry, i) => entry !== rows[i])) {
      const scroll = offers.scrollTop
      offers.replaceChildren(...nextRows.map(entry => entry.row))
      offers.scrollTop = scroll
    }
    rows = nextRows
  }

  function select(value: boolean) {
    if (buying !== value) rows = []
    buying = value
    feedback.textContent = buying ? 'Prices are per item.' : 'Select a price to sell one item.'
    offers.scrollTop = 0
    draw()
  }

  buy.onclick = () => select(true)
  sell.onclick = () => select(false)
  signal.addEventListener('abort', () => panel.close(), { once: true })
  return {
    open(actor: Actor, offers: NonNullable<Line['offers']>) {
      stock = offers
      stockKeys = Object.keys(stock).sort((a, b) =>
        order.indexOf(base(a)) - order.indexOf(base(b)) ||
        (stock[a].material?.quality_thirds ?? 0) - (stock[b].material?.quality_thirds ?? 0))
      trader = actor
      title.textContent = actor.name
      signature = ''
      rows = []
      select(state.coins > 0 || !order.some(id => rates[id].sell && state.inventory[id]))
      panel.showModal()
    },
    receipt(line: Line) {
      if (!panel.open) return
      if (line.sound === 'recall') return panel.close()
      if (line.kind === 'error' || /^(Sold|Bought) /.test(line.text)) feedback.textContent = line.text
    },
    update(next: State, me: Actor) {
      state = next
      hero = me
      if (panel.open) draw()
    },
  }
}
