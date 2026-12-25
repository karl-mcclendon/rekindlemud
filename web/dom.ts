export function byId<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}

export function icon(name: string, sprite = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS(svg.namespaceURI, 'use')
  use.setAttribute('href', sprite + '#' + name)
  svg.setAttribute('aria-hidden', 'true')
  svg.append(use)
  return svg
}

export const guide = byId<HTMLDialogElement>('guide')
export const settings = byId<HTMLDialogElement>('settings')
export const notice = byId<HTMLDialogElement>('disconnected')

export function toggle(panel: HTMLDialogElement) {
  if (panel.open) panel.close()
  else panel.showModal()
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

function bindFullscreen() {
  if (!document.fullscreenEnabled) return
  const button = byId<HTMLButtonElement>('fullscreen')
  const error = byId('fullscreen-error')
  function update() {
    error.textContent = ''
    if (document.fullscreenElement) button.replaceChildren(icon('fullscreen-exit'), 'Exit fullscreen')
    else button.replaceChildren(icon('fullscreen-enter'), 'Enter fullscreen')
  }
  button.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      error.textContent = 'Could not change fullscreen mode.'
    }
  }
  document.addEventListener('fullscreenchange', update)
  settings.addEventListener('close', () => { error.textContent = '' })
  update()
  button.hidden = false
}

export function bindDialogs() {
  bindFullscreen()
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-guide]')) {
    button.onclick = () => toggle(guide)
  }
  for (const dialog of document.querySelectorAll('dialog')) {
    const close = dialog.querySelector<HTMLButtonElement>('.close')
    if (!close) continue
    close.onclick = () => dialog.close()
    dialog.oncontextmenu = event => {
      if (event.target instanceof HTMLInputElement || !window.getSelection()?.isCollapsed) return
      event.preventDefault()
      dialog.close()
    }
    dialog.onkeydown = event => {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
      if (event.key.toUpperCase() !== dialog.ariaKeyShortcuts) return
      event.preventDefault()
      dialog.close()
    }
    dialog.onclick = (event) => {
      if (event.target !== dialog) return
      const bounds = dialog.getBoundingClientRect()
      if (
        event.clientX < bounds.left ||
        event.clientY < bounds.top ||
        event.clientX > bounds.right ||
        event.clientY > bounds.bottom
      )
        dialog.close()
    }
  }
}
