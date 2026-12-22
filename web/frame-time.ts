export function animationClock() {
  let previous = 0
  let interval = 0
  let sample = 0

  return (time: number, active: boolean) => {
    const elapsed = time - previous
    if (elapsed < (active ? 13 : 62)) return
    previous = time

    const last = sample
    const predicted = sample + interval
    const error = time - predicted
    if (Math.abs(error) > 10) {
      interval = elapsed
      sample = time
    } else {
      interval += error / 256
      sample = predicted + error / 8
    }
    return { dt: Math.min(0.1, (sample - last) / 1000), time: sample / 1000 }
  }
}
