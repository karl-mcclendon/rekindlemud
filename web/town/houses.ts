import { footprint, type Kind, type MapObject } from '../world.ts'

export const houses = {
  cabin: { wall: 0x59483a, roof: 0x3d4041, paint: 0x465040, height: 3.36, rise: 2.18 },
  lodge: { wall: 0x6e5142, roof: 0x403436, paint: 0x723e35, height: 5.97, rise: 2.62 },
  forge: { wall: 0x443939, roof: 0x33363e, paint: 0x803929, height: 4.28, rise: 2.57 },
  store: { wall: 0x695241, roof: 0x3d4146, paint: 0x325049, height: 5.4, rise: 2.23 },
  weavery: { wall: 0x908072, roof: 0x3e464a, paint: 0x38575a, height: 4.16, rise: 2.86 },
  joinery: { wall: 0x704b34, roof: 0x463b38, paint: 0x735032, height: 4.54, rise: 2.54 },
  tanyard: { wall: 0x51473d, roof: 0x33363e, paint: 0x6d382d, height: 3.83, rise: 2.41 },
  clinic: { wall: 0x9f9381, roof: 0x374141, paint: 0x39534a, height: 4.12, rise: 2.57 },
  hall: { wall: 0x352f2c, roof: 0x303237, paint: 0x4d382b, height: 4.29, rise: 2.66 },
  greathall: { wall: 0x352f2c, roof: 0x303237, paint: 0x4d382b, height: 6.35, rise: 4.32 },
  bank: { wall: 0x74726c, roof: 0x39424c, paint: 0x303844, height: 4.74, rise: 1.74 },
  bakery: { wall: 0x87654d, roof: 0x574039, paint: 0x754632, height: 3.77, rise: 2.26 },
}
export type House = keyof typeof houses

const chimneys = {
  cabin: { x: -1.27, y: 5.88, z: -1.23 },
  lodge: { x: 0, y: 9.38, z: -4.26 },
  forge: { x: 2, y: 8.32, z: 4.05 },
  store: { x: 1.47, y: 7.91, z: -1.16 },
  clinic: { x: -1.06, y: 6.95, z: 0.4 },
  hall: { x: -1.44, y: 7.8, z: 1.07 },
  bakery: { x: -1.23, y: 6.63, z: -0.98 },
}

export function chimney(kind: House) {
  return Object.hasOwn(chimneys, kind) ? chimneys[kind as keyof typeof chimneys] : undefined
}

export function house(kind: Kind) {
  return Object.hasOwn(houses, kind) ? houses[kind as House] : undefined
}

export function blocksInterior(front: MapObject, back: MapObject, elevation = 0) {
  const roof = house(front.kind)
  if (!roof) return false
  const span = (footprint(front.kind) + footprint(back.kind)) / 2 - 1
  const dx = front.x - back.x
  const dz = front.z - back.z
  const near = Math.max(0, elevation * Math.SQRT1_2, dx - span, dz - span)
  const far = Math.min(dx + span, dz + span, (elevation + roof.height + roof.rise * 0.6) * Math.SQRT1_2)
  return near < far
}
