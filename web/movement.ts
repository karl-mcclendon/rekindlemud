import type { Actor, NextStep, Position } from './protocol.ts'

const maxLead = 0.16
const correctionTime = 0.12

type Step = {
  from: Position
  to: NextStep & { dx: number; dz: number }
  start: number
  duration: number
  ramp: number
  end: number
  correcting?: boolean
}

function sameTile(a: Position, b: Position) {
  return a.x === b.x && a.z === b.z && (a.floor ?? 0) === (b.floor ?? 0)
}

export function movement(actor: Actor, buffer = 0.08) {
  let step: Step
  let previous: Step | undefined
  let preview: Step | undefined
  const pose = { x: actor.x, z: actor.z, floor: actor.floor ?? 0, angle: 0, moving: false, running: false }
  reset(actor)

  function reset(current: Actor) {
    previous = preview = undefined
    step = { from: current, to: current, start: 0, duration: 0, ramp: 0, end: 0 }
  }

  function stop(now: number) {
    if (preview && now <= preview.start) preview = undefined
  }

  function cancelPreview(now: number) {
    if (preview && now > preview.start) {
      const { x, z, floor } = sample(now)
      previous = undefined
      step = {
        from: { x, z, floor }, to: step.to, start: now, duration: correctionTime,
        ramp: 0, end: now + correctionTime, correcting: true,
      }
    }
    preview = undefined
  }

  function plan(next: NextStep | null, now: number) {
    if (next && preview && sameTile(next, preview.to)) {
      preview = retime(preview, { ...preview.to, ...next }, now)
      return
    }
    cancelPreview(now)
    if (!next) return
    const from = step.to
    const to = { ...next, dx: next.x - from.x, dz: next.z - from.z }
    const start = Math.max(step.end, now)
    const duration = next.step_ms * 0.001
    preview = { from, to, start, duration, ramp: 0, end: start + duration }
  }

  function retime(active: Step, to: Step['to'], now: number): Step {
    if (now >= active.end || to.step_ms === active.to.step_ms) return { ...active, to }
    const duration = to.step_ms * 0.001
    const progress = Math.max(0, now - active.start) / active.duration
    const start = Math.max(now, active.start) - progress * duration
    return { ...active, to, start, duration, end: start + duration }
  }

  function arrive(next: Actor, now: number) {
    const from = step.to
    if (sameTile(next, from)) {
      step.to = next
      return false
    }
    const distance = Math.max(Math.abs(next.x - from.x), Math.abs(next.z - from.z))
    let duration = distance > 2 ? 0 : next.step_ms * 0.001
    if (duration && preview && now >= preview.start && sameTile(next, preview.to)) {
      previous = step
      step = retime(preview, next, now)
      preview = undefined
      return true
    }
    cancelPreview(now)
    const lead = step.end - now
    const continuing = duration > 0 && lead > 0
    let origin: Position = from
    if (continuing && lead > maxLead) {
      const { x, z, floor } = sample(now)
      origin = { x, z, floor }
      duration += buffer
    }
    previous = continuing && lead <= maxLead ? step : undefined
    const start = previous?.end ?? now
    const ramp = continuing ? 0 : Math.min(2 * buffer, duration)
    step = { from: origin, to: next, start, duration, ramp, end: start + duration + ramp / 2 }
    return true
  }

  function sample(time: number) {
    const active = preview && time >= preview.start ? preview : previous && time < step.start ? previous : step
    const { from, to, start, duration, ramp, end } = active
    const elapsed = Math.max(0, time - start)
    const travel = elapsed < ramp ? elapsed * elapsed / (2 * ramp) : elapsed - ramp / 2
    let progress = duration && time < end ? travel / duration : 1
    if (active.correcting) progress = progress * progress * (3 - 2 * progress)
    pose.x = from.x + (to.x - from.x) * progress
    pose.z = from.z + (to.z - from.z) * progress
    pose.floor = (progress < 0.5 ? from.floor : to.floor) ?? 0
    pose.angle = Math.atan2(to.dx, to.dz)
    pose.moving = progress < 1
    pose.running = to.running
    return pose
  }

  return { arrive, sample, plan, stop, reset }
}
