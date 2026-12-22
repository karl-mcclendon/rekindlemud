import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Raycaster, Vector3 } from 'three/webgpu'
import { drawCorners } from '../web/map-joins.ts'
import { terrainCorners, terrainSurface } from '../web/terrain.ts'
import { landscape } from '../web/town/land.ts'
import { terrainColors } from '../web/world.ts'

function strip(pattern, background, slope) {
  const rows = Array.from(pattern, (_, z) => {
    const x = slope > 0 ? z : pattern.length - 1 - z
    return background.repeat(x) + pattern[z] + background.repeat(pattern.length - 1 - x)
  })
  return terrainSurface(rows)
}

test('all terrain brushes maintain their width through every diagonal join', () => {
  for (const kind of Object.keys(terrainColors)) {
    for (const slope of [-1, 1]) {
      const background = kind === 'g' ? 'd' : 'g'
      const { at } = strip(kind.repeat(8), background, slope)
      const half = kind === 'p' ? 0.25 : Math.SQRT1_2 / 2
      for (let i = 0; i <= 80; i++) {
        const z = 1.5 + i / 16
        const x = slope > 0 ? z : 8 - z
        for (const offset of [-half + 0.01, 0, half - 0.01])
          assert.equal(at(x + offset, z - slope * offset), kind)
        for (const offset of [-half - 0.01, half + 0.01])
          assert.equal(at(x + offset, z - slope * offset), background)
      }
      for (let z = 1; z < 8; z++) assert.equal(at(slope > 0 ? z : 8 - z, z), kind)
    }
  }
})

test('a diagonal material change keeps the strip continuous', () => {
  for (const slope of [-1, 1]) {
    const { at } = strip('dddssswwwppp', 'g', slope)
    for (let i = 0; i <= 176; i++) {
      const z = 0.5 + i / 16
      const x = slope > 0 ? z : 12 - z
      for (const offset of [-0.2, 0, 0.2])
        assert.notEqual(at(x + offset, z - slope * offset), 'g')
    }
  }
})

test('a border turning between solid fields keeps its width at the bend and both ends', () => {
  for (const kind of ['d', 'p', 'w']) {
    const field = Array(3).fill('sss' + kind + 'gg').concat(kind.repeat(3) + 'ggg', 'gggggg', 'gggggg')
    const half = kind === 'p' ? 0.25 : Math.SQRT1_2 / 2
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const rows = field.map(row => sx > 0 ? row : [...row].reverse().join(''))
        if (sz < 0) rows.reverse()
        const mode = sx === sz ? 'ne-sw' : 'nw-se'
        for (const joins of [undefined, [{ x: 3, z: 3, mode }]]) {
          const { at } = terrainSurface(rows, undefined, joins)
          const sample = (t, d) => at(3 + sx * (d + t), 3 + sz * (d - t))
          for (let i = -12; i <= 12; i++) {
            assert.equal(sample(i / 20, half - 0.01), kind)
            assert.equal(sample(i / 20, half + 0.01), 'g')
          }
          assert.equal(sample(0, -half + 0.01), kind)
          assert.equal(sample(0, -half - 0.01), 's')
        }
      }
    }
  }
})

test('a separate diagonal strip alongside a path still has space at the join', () => {
  const rows = ['ggggsd', 'gggsdg', 'ggsdgg', 'gsdggg', 'sdgggg', 'dggggg']
  const { at } = terrainSurface(rows)
  assert.equal(at(2.8, 2.8), 's')
  assert.equal(at(2.9, 2.9), 'd')
  assert.equal(at(3.3, 3.3), 'd')
})

test('a filled pond has four continuous diagonal banks while a rectangular pool stays square', () => {
  const pond = ['ggggggg', 'gggwggg', 'ggwwwgg', 'gwwwwwg', 'ggwwwgg', 'gggwggg', 'ggggggg']
  const { at } = terrainSurface(pond)
  for (const dx of [-1, 1]) {
    for (const dz of [-1, 1]) {
      for (let i = 0; i < 50; i++) {
        const t = (i + 0.5) / 20
        const x = 3.5 + dx * t
        assert.equal(at(x, 3.5 + dz * (2.49 - t)), 'w')
        assert.equal(at(x, 3.5 + dz * (2.51 - t)), 'g')
      }
    }
  }
  for (const [z, row] of pond.entries())
    for (const [x, kind] of [...row].entries()) assert.equal(at(x + 0.5, z + 0.5), kind)
  assert.deepEqual(terrainCorners(['ggggg', 'gwwwg', 'gwwwg', 'ggggg']), [])
  assert.deepEqual(terrainCorners(['ggg', 'gwg', 'ggg']), [])
})

test('square and joined shoreline overrides take precedence at individual inward and outward steps', () => {
  const pond = ['ggggg', 'ggwgg', 'gwwwg', 'ggwgg', 'ggggg']
  const points = [[2, 2, 1.9, 1.9, 'w', 'g'], [2, 1, 2.1, 1.1, 'g', 'w']]
  for (const [x, z, u, v, smooth, square] of points) {
    assert.equal(terrainSurface(pond).at(u, v), smooth)
    const cut = terrainSurface(pond, undefined, [{ x, z, mode: 'square' }])
    assert.equal(cut.at(u, v), square)
    assert.equal(cut.at(5 - u, v), smooth)
    const joined = terrainSurface(pond, undefined, [{ x, z, mode: 'ne-sw' }])
    assert.equal(joined.at(u, v), smooth)
  }
  const pool = ['gggg', 'gwwg', 'gwwg', 'gggg']
  const clipped = terrainSurface(pool, undefined, [{ x: 1, z: 1, mode: 'ne-sw' }])
  assert.equal(clipped.at(1.1, 1.1), 'g')
  assert.equal(clipped.at(2.9, 1.1), 'w')
})

test('ties against water follow the server and square corners keep their footprint', () => {
  for (const kind of ['g', 'd', 's', 'p']) {
    const { at } = terrainSurface([kind + 'w', 'w' + kind])
    assert.equal(at(1, 1), kind === 'g' ? 'w' : kind)
  }
  assert.deepEqual(terrainCorners(['gggg', 'gppg', 'gppg', 'gggg']), [])
  assert.deepEqual(terrainCorners(['gggg', 'gddg', 'ggdg', 'gggg']), [])
})

test('diagonal walls cover the outside edge of paving on either side', () => {
  const indices = Array.from({ length: 8 }, (_, i) => i)
  for (const slope of [-1, 1]) {
    const axis = (z) => slope > 0 ? z : 7 - z
    const walls = indices.map(z => indices.map(x => x === axis(z)))
    for (const side of [-1, 0, 1]) {
      const rows = indices.map(z =>
        indices.map(x => x === axis(z) || Math.sign(x - axis(z)) === side ? 'p' : 'g').join('')
      )
      const { at } = terrainSurface(rows, walls)
      for (let i = 0; i <= 80; i++) {
        const z = 1.5 + i / 16
        const x = axis(z - 0.5) + 0.5
        for (const offset of [-0.2, 0.2]) {
          const expected = Math.sign(offset) === side ? 'p' : 'g'
          assert.equal(at(x + offset, z - slope * offset), expected)
        }
      }
    }
  }
})

function quadrants(at, x, z) {
  const result = []
  for (const dz of [-0.08, 0.08]) {
    for (const dx of [-0.08, 0.08]) result.push(at(x + dx, z + dz))
  }
  return result.join('')
}

test('manual joins select either matching diagonal or preserve four square corners', () => {
  const rows = ['dw', 'wd']
  for (const [mode, expected] of [['nw-se', 'dddd'], ['ne-sw', 'wwww'], ['square', 'dwwd']]) {
    const joins = [{ x: 1, z: 1, mode }]
    const { at } = terrainSurface(rows, undefined, joins)
    assert.equal(quadrants(at, 1, 1), expected)
    const corners = terrainCorners(rows, undefined, joins)
    assert.equal(corners.length, mode === 'square' ? 0 : 2)
    for (const corner of corners) assert.equal(corner.kind, expected[0])
  }
})

test('forced matching terrain wins over a continuing mixed strip in both directions', () => {
  const pattern = ['gggs', 'ggsg', 'gdgg', 'dggg']
  for (const mode of ['nw-se', 'ne-sw']) {
    const rows = mode === 'nw-se' ? pattern : pattern.map(row => [...row].reverse().join(''))
    const joins = [{ x: 2, z: 2, mode }]
    assert.equal(quadrants(terrainSurface(rows).at, 2, 2), mode === 'nw-se' ? 'ssds' : 'sssd')
    assert.equal(quadrants(terrainSurface(rows, undefined, joins).at, 2, 2), 'gggg')
    const stale = [{ x: 2, z: 2, mode: mode === 'nw-se' ? 'ne-sw' : 'nw-se' }]
    assert.deepEqual(terrainCorners(rows, undefined, stale), terrainCorners(rows))
  }
})

test('a neighboring automatic crossing retains its center without covering a forced paving wedge', () => {
  const rows = ['sgggg', 'gsdpg', 'gdpsg', 'gggpg']
  const joins = [{ x: 3, z: 2, mode: 'ne-sw' }]
  assert.equal(terrainSurface(rows).at(2.6, 1.97), 's')
  const { at } = terrainSurface(rows, undefined, joins)
  assert.equal(at(2.6, 1.97), 'p')
  assert.equal(at(2.4, 1.97), 's')
})

test('wall trim leaves explicit material and square corners intact', () => {
  const rows = ['pd', 'dp']
  const walls = [[true, false], [false, true]]
  for (const [mode, expected] of [['ne-sw', 'dddd'], ['square', 'pddp']]) {
    const { at } = terrainSurface(rows, walls, [{ x: 1, z: 1, mode }])
    assert.equal(quadrants(at, 1, 1), expected)
    assert.equal(at(0.8, 0.4), 'p')
  }
  const { at } = terrainSurface(rows, walls, [{ x: 1, z: 1, mode: 'nw-se' }])
  assert.equal(at(1.1, 0.9), 'p')
  assert.equal(at(0.8, 0.4), 'd')
})

test('2D sprite and atlas fills agree with the physical paving at an overridden intersection', () => {
  const terrain = ['pd', 'dp']
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
  for (const [mode, expected] of [['nw-se', 'pppp'], ['ne-sw', 'dddd'], ['square', 'pddp']]) {
    const joins = [{ x: 1, z: 1, mode }]
    const fills = []
    const sprites = []
    const ctx = {
      beginPath() {}, moveTo() {}, lineTo() {}, save() {}, clip() {}, restore() {},
      fill() { fills.push(this.fillStyle) },
    }
    drawCorners(ctx, terrain, 1, undefined, joins)
    drawCorners(ctx, terrain, 16, (kind, x, z) => sprites.push([kind, x, z]), joins)
    const corners = terrainCorners(terrain, undefined, joins)
    assert.deepEqual(fills, corners.map(c => terrainColors[c.kind]))
    assert.deepEqual(sprites, corners.map(c => [c.kind, c.dx < 0 ? 0 : 1, c.dz < 0 ? 0 : 1]))
    const group = landscape({ terrain, objects: [], joins })
    group.updateMatrixWorld()
    const pavers = group.children.filter(mesh => mesh.material.isMeshStandardNodeMaterial)
    const actual = quadrants((x, z) => {
      ray.ray.origin.set(x - 0.5, 2, z - 0.5)
      return ray.intersectObjects(pavers).length ? 'p' : 'd'
    }, 1, 1)
    assert.equal(actual, expected)
    for (const mesh of group.children) {
      mesh.material.map?.dispose()
      if (mesh.isInstancedMesh) mesh.dispose()
      else mesh.geometry.dispose()
    }
  }
})
