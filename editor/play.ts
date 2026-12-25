import '../web/style.css'
import template from '../web/index.html?raw'
import { soundControls } from '../web/audio'
import { gpuMessage, prepareGPU } from '../web/gpu'
import type { Tile } from '../web/protocol'
import type { WorldMap } from '../web/world'

const page = new DOMParser().parseFromString(template, 'text/html')
document.body.append(...page.querySelectorAll('body > .symbols, #game, #gm, #settings, #guide, #atlas, #market, #bank'))
const leave = document.querySelector<HTMLButtonElement>('#settings [data-logout]')!
leave.querySelector('span')!.textContent = 'Exit Game'
leave.onclick = () => exit()

function exit(error?: string) {
  parent.postMessage({ type: 'stop', error }, location.origin)
}

async function enter(session: { world: WorldMap; start?: Tile }) {
  await prepareGPU()
  const [{ start }, { bindDialogs, settings }, response] = await Promise.all([
    import('../web/game'),
    import('../web/dom'),
    fetch('/playtest', { method: 'POST' }).catch(() => null),
  ])
  if (!response) return exit('Cannot reach the editor. Check that it is running.')
  const address = await response.text()
  if (!response.ok) return exit(address)
  bindDialogs()
  soundControls()
  window.addEventListener('message', event => {
    if (event.source !== parent || event.origin !== location.origin || event.data?.type !== 'settings') return
    if (!document.querySelector('dialog[open], #game[inert]')) settings.showModal()
  })
  document.getElementById('world')!.addEventListener('gpulost', () => exit('WebGPU device lost. Reopen Game to try again.'))
  const connection = await start({
    gm: true,
    connect() {
      const socket = new WebSocket(address)
      socket.onopen = () => socket.send(JSON.stringify(session))
      return socket
    },
  }, {
    disconnected: code => exit(code === 1008 ? 'Check the map and starting tile.' : 'Game disconnected. Start a new session.'),
    ready: () => parent.postMessage({ type: 'ready' }, location.origin),
  })
  if (connection) window.addEventListener('pagehide', connection.dispose, { once: true })
}

window.addEventListener('message', function play(event) {
  if (event.source !== parent || event.origin !== location.origin || event.data?.type !== 'play') return
  window.removeEventListener('message', play)
  void enter(event.data.session).catch((error) => {
    console.error(error)
    exit(gpuMessage(error, 'Game failed to load. Check that the editor server is running.'))
  })
})
parent.postMessage({ type: 'request-map' }, location.origin)
