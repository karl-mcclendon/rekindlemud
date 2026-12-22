import * as T from 'three/webgpu'
import data from '../../data/world.json'
import { validateMap } from '../../web/world.ts'
import { createPreviewTown } from '../../web/town/index.ts'
import { actorFigure } from '../../web/figures/actor.ts'
import { TILE, responsiveZoom } from '../../web/town/world.ts'
import { carpenter } from './square.js'

const canvas = document.querySelector('canvas')
const status = document.querySelector('#status')
const motion = document.querySelector('#motion')
const views = [...document.querySelectorAll('nav button')]

async function start() {
  const map = validateMap(data)
  map.axes = []
  const site = map.objects.find(o => o.kind === 'greathall')
  const town = await createPreviewTown(canvas, map)
  const floor = town.height(site.x,site.z)
  const spots = [
    {x:94.45, z:94.68, camera:{x:93.13,z:93.38}, facing:4},
    {x:105, z:75, camera:{x:105,z:75}, facing:3},
    {x:site.x-2, z:site.z, camera:{x:site.x-1.04,z:site.z-1.04}, facing:6}
  ]
  const center = {...spots[0].camera}
  function person(x, z, cloak, facing, name = '') {
    const model = {x,z,cloak,skin:1,style:0,hood:!name,id:name ? 'n'+cloak : 'player', name, kind:name ? 'villager' : undefined}
    const figure = actorFigure(model, false, town.height)
    figure.root.position.set(x, town.height(x,z), z)
    figure.root.rotation.y = facing * Math.PI / 4
    town.scene.add(figure.root)
    return figure
  }
  const hero = person(spots[0].x, spots[0].z, 0, spots[0].facing)
  const worker = person(93.76,100.35,7,2,'Bryn')
  const work = carpenter(town, worker)
  const people = [hero, worker, person(94,91.7,2,3,'Nell the Ranger'), person(95.39,102.2,16,1,'Ida the Mayor'),
    person(96.81,89.78,1,0,'Alma the Fisher'),person(95.93,88.05,12,2,'Ivor'),person(96.35,88.87,2,6,'Kit')]
  const guests = [person(80.88,95.93,7,2,'Steward'),person(83.35,101.21,2,4,'Guard'),
    person(88.61,93.11,12,5,'Server'),person(81.32,97.15,16,7,'Alderman')]
  for (const guest of guests) {
    guest.root.position.y=floor
    guest.root.visible=false
  }
  people.push(...guests)
  let paused = matchMedia('(prefers-reduced-motion: reduce)').matches
  let time = 1, previous = performance.now(), zoom = 1
  let frame = 0
  function invalidate() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function draw(now) {
    frame = 0
    const dt = paused ? 0 : T.MathUtils.clamp((now - previous) / 1000, 0, .065)
    previous = now
    time += dt
    for (const person of people) person.update(dt, time, false, false)
    work(time)
    if (zoom !== 1) town.zoomBy(zoom)
    zoom = 1
    town.snapCamera()
    town.render(dt, time, center, null, null)
    status.hidden = true
    if (!paused) invalidate()
  }
  function select(index) {
    const spot = spots[index]
    const inside = index === 2
    town.enter(0, inside ? site : spot, 0)
    for (const guest of guests) guest.root.visible=inside
    Object.assign(center, spot.camera)
    hero.root.position.set(spot.x, inside ? floor : town.height(spot.x, spot.z), spot.z)
    hero.root.rotation.y = spot.facing * Math.PI / 4
    views.forEach((b,i) => b.setAttribute('aria-pressed', i === index))
    zoom = (inside ? .665 : 1) * responsiveZoom(canvas.clientWidth, canvas.clientHeight) / town.zoom
    invalidate()
  }
  function pause(state) {
    paused = state
    motion.textContent = paused ? 'Resume' : 'Pause'
    invalidate()
  }
  motion.onclick = () => pause(!paused)
  views.forEach((b,i) => b.onclick = () => select(i))
  window.onkeydown = event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
    if (event.code === 'Space') {
      event.preventDefault()
      pause(!paused)
    }
    if (['1','2','3'].includes(event.key)) select(Number(event.key) - 1)
  }
  canvas.onwheel = event => {
    event.preventDefault()
    zoom *= Math.exp(-event.deltaY * .0016)
    invalidate()
  }
  let last
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId)
    last = e
  }
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId)) return
    const dx = e.clientX - last.clientX, dy = e.clientY - last.clientY
    const scale = TILE * town.zoom
    center.x = T.MathUtils.clamp(center.x - (dx + dy) / scale, 70, 130)
    center.z = T.MathUtils.clamp(center.z + (dx - dy) / scale, 64, 114)
    last = e
    invalidate()
  }
  new ResizeObserver(invalidate).observe(canvas)
  pause(paused)
}
start().catch(error => {
  status.textContent = error.message
  console.error(error)
})
