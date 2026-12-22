import type { Actor, Position } from './protocol.ts'

const accelerationTime = 0.08
const maxLead = 0.1

type Step = {
  from: Position
  to: Actor
  start: number
  duration: number
  ramp: number
  end: number
}

export function movement(actor: Actor) {
  let step: Step = { from: actor, to: actor, start: 0, duration: 0, ramp: 0, end: 0 }
  let previous: Step | undefined
  const pose = { x: actor.x, z: actor.z, floor: actor.floor ?? 0, angle: 0, moving: false, running: false }

  function arrive(next: Actor, now: number) {
    let from: Position = step.to
    const distance = Math.max(Math.abs(next.x - from.x), Math.abs(next.z - from.z))
    if (!distance && (next.floor ?? 0) === (from.floor ?? 0)) {
      step.to = next
      return false
    }
    let duration = distance > 2 ? 0 : next.step_ms * 0.001
    const lead = step.end - now
    const continuing = duration > 0 && lead > 0
    if (continuing && lead > maxLead) {
      const { x, z, floor } = sample(now)
      from = { x, z, floor }
      duration += accelerationTime / 2
    }
    previous = continuing && lead <= maxLead ? step : undefined
    const start = previous?.end ?? now
    const ramp = continuing ? 0 : Math.min(accelerationTime, duration)
    step = { from, to: next, start, duration, ramp, end: start + duration + ramp / 2 }
    return true
  }

  function sample(time: number) {
    const { from, to, start, duration, ramp, end } = previous && time < step.start ? previous : step
    const elapsed = Math.max(0, time - start)
    const travel = elapsed < ramp ? elapsed * elapsed / (2 * ramp) : elapsed - ramp / 2
    const progress = duration && time < end ? travel / duration : 1
    pose.x = from.x + (to.x - from.x) * progress
    pose.z = from.z + (to.z - from.z) * progress
    pose.floor = (progress < 0.5 ? from.floor : to.floor) ?? 0
    pose.angle = Math.atan2(to.dx, to.dz)
    pose.moving = progress < 1
    pose.running = to.running
    return pose
  }

  return { arrive, sample }
}
