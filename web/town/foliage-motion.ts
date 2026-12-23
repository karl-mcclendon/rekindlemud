import * as T from 'three/webgpu'
import { add, cameraViewMatrix, cameraWorldMatrix, Fn, mrt, positionLocal, sub, uniform, varying, vec4 } from 'three/tsl'

export type FoliageMotion = ReturnType<typeof foliageMotion>

const samples = [[-1, 2], [1, -2], [2, 1], [-2, -1]]

export function foliageMotion() {
  const clock = uniform(0)
  const previous = uniform(0)
  const scale = uniform(1)
  const jitter = uniform(new T.Vector2())
  const offset = cameraWorldMatrix.mul(vec4(jitter, 0, 0)).xyz
  let phase = 0

  function bind(material: T.MeshStandardNodeMaterial, current: T.Node, last: T.Node) {
    material.positionNode = Fn(builder => builder.renderer.getMRT()?.has('wind') ? add(current, offset) : current)()
    const displacement = sub(last, positionLocal).add(offset)
    const motion = varying(cameraViewMatrix.mul(vec4(displacement, 0)).xyz)
    material.mrtNode = mrt({ wind: vec4(motion.mul(scale).add(128 / 255), 0) })
  }

  function begin(pitch: T.Vector2, valid: boolean) {
    const dt = clock.value - previous.value
    if (!valid || !previous.value || dt <= 0 || dt >= .1) {
      phase = 0
      jitter.value.setScalar(0)
      return 0
    }
    scale.value = .5 / dt
    const [x, y] = samples[phase]
    jitter.value.set(x, y).multiply(pitch).multiplyScalar(1 / 16)
    phase = (phase + 1) % samples.length
    return Math.exp(-dt * 14)
  }

  function end() {
    previous.value = clock.value
  }

  return { bind, clock, previous, scale, jitter, begin, end }
}
