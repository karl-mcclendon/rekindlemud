import prices from '../data/market.json'
import { distance, goods, illustration } from './crafting'
import { byId, element } from './dom'
import type { Action, Actor, Line, State } from './protocol'
import './market.css'

const rates: Record<string, { buy?: number; sell?: number }> = prices
const currency = (amount: number) => amount + (amount === 1 ? ' coin' : ' coins')

export function market(send: (action: Action) => void, signal: AbortSignal) {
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

  function draw() {
    const npc = state.actors.get(trader.id)
    const close = npc && !hero.floor && distance(npc, hero) <= 4
    const next = JSON.stringify([buying, state.inventory, state.coins, !!close])
    if (next === signature) return
    signature = next
    balance.textContent = currency(state.coins)
    buy.ariaPressed = String(buying)
    sell.ariaPressed = String(!buying)
    const focused = document.activeElement instanceof HTMLElement && document.activeElement.dataset.offer
    const scroll = offers.scrollTop
    offers.replaceChildren()
    if (!close) {
      const visit = element('button', 'Return to trader')
      visit.className = 'primary'
      visit.onclick = () => {
        panel.close()
        send({ type: 'command', text: 'talk ' + trader.id })
      }
      offers.append(element('p', 'Move within four tiles of ' + trader.name + '.'), visit)
      return
    }
    for (const [item, rate] of Object.entries(rates)) {
      const price = buying ? rate.buy : rate.sell
      const count = state.inventory[item] ?? 0
      if (!price || (!buying && !count)) continue
      const row = element('div')
      const label = element('span', goods[item].name)
      label.append(element('small', count + ' in backpack'))
      row.title = goods[item].description
      const button = element('button', currency(price))
      button.dataset.offer = item
      button.ariaLabel = (buying ? 'Buy ' : 'Sell ') + goods[item].name + ' for ' + currency(price)
      button.disabled = buying && state.coins < price
      button.onclick = () => send({ type: 'trade', id: trader.id, buy: buying, item, count: 1 })
      row.append(illustration(item), label, button)
      offers.append(row)
    }
    if (!offers.childElementCount) offers.append(element('p', 'No goods to sell. Bring timber, wool or crafted goods.'))
    offers.scrollTop = scroll
    if (focused) offers.querySelector<HTMLElement>('[data-offer="' + focused + '"]')?.focus({ preventScroll: true })
  }

  function select(value: boolean) {
    buying = value
    feedback.textContent = buying ? 'Prices are per item.' : 'Select a price to sell one item.'
    offers.scrollTop = 0
    draw()
  }

  buy.onclick = () => select(true)
  sell.onclick = () => select(false)
  signal.addEventListener('abort', () => panel.close(), { once: true })
  return {
    open(actor: Actor) {
      trader = actor
      title.textContent = actor.name
      signature = ''
      select(state.coins > 0 || !Object.keys(rates).some(id => rates[id].sell && state.inventory[id]))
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
