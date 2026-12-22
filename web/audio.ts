let audio: AudioContext | undefined
let master: GainNode | undefined
let next = 0
let nextBar = 0
let bar = 0

function tone(hz: number, duration: number, gain: number, delay = 0, attack = duration * 0.08) {
  if (audio?.state !== 'running' || !master) return
  const oscillator = audio.createOscillator()
  const level = audio.createGain()
  const time = audio.currentTime + delay
  oscillator.frequency.value = hz
  level.gain.setValueAtTime(0, time)
  level.gain.linearRampToValueAtTime(gain, time + Math.min(0.6, attack))
  level.gain.exponentialRampToValueAtTime(0.0001, time + duration)
  oscillator.connect(level).connect(master)
  oscillator.start(time)
  oscillator.stop(time + duration + 0.01)
}

export function chime() {
  tone(659.26, 1.1, 0.033)
  tone(987.77, 1.5, 0.017, 0.09)
}

export function impact(distance: number, heavy: boolean) {
  if (distance > 9 || document.hidden) return
  const gain = 1 / (1 + 0.12 * distance ** 2)
  tone(heavy ? 70 : 134, 0.21, 0.21 * gain, 0.09, 0.002)
  tone(heavy ? 104 : 386, 0.075, 0.12 * gain, 0.09, 0.001)
  tone(53, 0.32, 0.12 * gain, 0.1, 0.004)
}

export function latch(opening: boolean) {
  const delay = opening ? 0 : 0.19
  tone(415, 0.07, 0.035, delay, 0.002)
  tone(185, 0.09, 0.042, delay + 0.025, 0.001)
  tone(82, 0.18, 0.06, delay + 0.03, 0.002)
}

export function pickstrike(distance: number) {
  if (audio?.state !== 'running' || !master || distance > 10 || document.hidden) return
  const gain = 1 / (1 + 0.14 * distance ** 2)
  tone(137, 0.12, 0.145 * gain, 0, 0.001)
  tone(1204, 0.25, 0.067 * gain, 0, 0.001)
  tone(1971, 0.19, 0.029 * gain, 0, 0.001)
}

export function woodstrike(hit: number, distance: number) {
  if (audio?.state !== 'running' || !master || distance > 10 || document.hidden) return
  const gain = 1 / (1 + 0.14 * distance ** 2)
  const pitch = [0, 192, 181, 158][hit]
  tone(pitch, 0.18, 0.16 * gain, 0, 0.002)
  tone(pitch * 2.7, 0.095, 0.064 * gain, 0, 0.001)
  if (hit === 3) tone(78, 0.44, 0.16 * gain, 0.07, 0.014)
  const buffer = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.16), audio.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) {
    const t = i / audio.sampleRate
    const crack = hit === 3 && t > 0.07 ? 0.42 * Math.exp((0.07 - t) * 50) : 0
    samples[i] = (Math.random() - 0.5) * gain * (Math.exp(-t * 65) + crack)
  }
  const source = audio.createBufferSource()
  const filter = audio.createBiquadFilter()
  filter.frequency.value = 2450
  source.buffer = buffer
  source.connect(filter).connect(master)
  source.start()
}

const theme = [
  [146.83, 220, 440, 587.33],
  [130.81, 196, 392, 523.25],
  [98, 146.83, 293.66, 349.23],
  [110, 164.81, 329.63, 440],
]

function play() {
  if (audio?.state !== 'running' || document.hidden) return
  if (nextBar > audio.currentTime) {
    next = window.setTimeout(play, (nextBar - audio.currentTime) * 1000)
    return
  }
  const [bass, fifth, treble, high] = theme[bar++ % theme.length]
  tone(bass, 11, 0.048)
  tone(fifth, 10, 0.026, 0.1)
  tone(treble, 5.1, 0.022, 0.7)
  tone(high, 4.6, 0.014, 2.2)
  if (bar % 3 === 0) tone(treble, 3.6, 0.01, 4.1)
  nextBar = audio.currentTime + 6.4
  next = window.setTimeout(play, 6400)
}

export function soundControls() {
  const controls = document.querySelectorAll<HTMLButtonElement>('[data-sound]')
  const slider = document.querySelector<HTMLInputElement>('#volume')!
  const value = document.querySelector<HTMLOutputElement>('#volume-value')!
  let volume = 0
  let previous = 100

  async function playback() {
    if (!audio) return
    clearTimeout(next)
    next = 0
    if (volume && !document.hidden) {
      await audio.resume()
      if (volume && !next) play()
    } else {
      await audio.suspend()
    }
  }

  function setVolume(percent: number) {
    const enabled = percent > 0
    const changed = enabled !== (volume > 0)
    if (enabled) {
      previous = percent
      if (!audio) {
        audio = new AudioContext()
        master = audio.createGain()
        master.connect(audio.destination)
      }
    }
    volume = percent
    if (audio && master) {
      if (changed) master.gain.setValueAtTime(volume / 100, audio.currentTime)
      else master.gain.setTargetAtTime(volume / 100, audio.currentTime, 0.012)
    }
    slider.valueAsNumber = volume
    value.value = volume + '%'
    slider.setAttribute('aria-valuetext', value.value)
    for (const button of controls) {
      button.ariaLabel = button.title = enabled ? 'Mute sound' : 'Enable sound'
      button.querySelector('use')!.setAttribute('href', enabled ? '#sound-on' : '#sound-off')
    }
    if (changed) void playback()
  }

  setVolume(0)
  slider.oninput = () => setVolume(slider.valueAsNumber)
  for (const button of controls) button.onclick = () => setVolume(volume ? 0 : previous)
  document.addEventListener('visibilitychange', playback)
  document.addEventListener('click', (event) => {
    if ((event.target as Element)?.closest('button:not([data-sound])')) tone(440, 0.13, 0.021)
  })
}
