import { chromium } from 'playwright-core'
import { type Bot, origin, viewport } from './bot.ts'

export async function screenshot(bot: Bot, path: string, panel?: string) {
  if (panel && panel !== 'inventory' && panel !== 'map') throw Error('Choose inventory or map')
  const { state, me, world } = bot
  const snapshot = JSON.stringify({ ...state, actors: [...state.actors.values()] })
  const journal = bot.journal.filter(l => !l.speaker && (l.kind === 'system' || l.kind === 'error')).slice(-5).map(line => JSON.stringify(line))
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage({ viewport })
    page.setDefaultTimeout(20000)
    await page.route(origin + '/api/session', route => route.fulfill({ json: {
      accountId: 'qa', email: 'qabot@example.test', role: 'player', world: null, online: 1,
      characters: [{ ...me, id: 1 }, null, null, null],
    } }))
    await page.routeWebSocket('**/ws?*', socket => {
      socket.send(JSON.stringify({ type: 'world', world }))
      socket.send(snapshot)
      for (const line of journal) socket.send(line)
    })
    await page.goto(origin)
    await page.getByRole('button', { name: 'Enter world as ' + me.name }).click()
    await page.locator('#alpha button').click()
    await page.locator('#game:not([inert]) #world').waitFor()
    if (panel) await page.keyboard.press(panel === 'inventory' ? 'i' : 'm')
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
    })
    await page.screenshot({ path })
    return path
  } finally {
    await browser.close()
  }
}
