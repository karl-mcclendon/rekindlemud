import assert from 'node:assert/strict'
import test from 'node:test'
import { direction, keyDirection } from '../web/directions.ts'

test('screen-relative input agrees across the eight oblique directions', () => {
  for (const [x, y, keys, dx, dz] of [
    [0, -10, 'w', -1, -1],
    [10, -10, 'wd', 0, -1],
    [10, 0, 'd', 1, -1],
    [10, 10, 'sd', 1, 0],
    [0, 10, 's', 1, 1],
    [-10, 10, 'sa', 0, 1],
    [-10, 0, 'a', -1, 1],
    [-10, -10, 'wa', -1, 0],
  ]) {
    assert.deepEqual(direction(x, y), { dx, dz })
    assert.deepEqual(keyDirection(new Set(keys)), { dx, dz })
  }
})

test('opposing inputs cancel and duplicate bindings count once', () => {
  assert.deepEqual(direction(0, 0), { dx: 0, dz: 0 })
  assert.deepEqual(keyDirection(new Set(['arrowup', 'w', 's'])), { dx: 0, dz: 0 })
  assert.deepEqual(keyDirection(new Set(['arrowleft', 'd', 'arrowdown'])), { dx: 1, dz: 1 })
})
