import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Group, Matrix4, Vector3 } from 'three/webgpu'
import { bridges } from '../web/town/bridges.ts'

const stream = [
  'ggwwwwggg',
  'gppppppgg',
  'gppppppgg',
  'gppppppgg',
  'ggwwwwggg',
]

test('timber spans cover only the submerged road and leave all three lanes open in both directions', () => {
  const rotated = [...stream[0]].map((_, i) => stream.map(row => row[i]).join(''))
  for (const terrain of [stream, rotated]) {
    const scene = new Group()
    const tiles = bridges(scene, { terrain })
    const expected = new Set()
    for (let x = 2; x <= 5; x++) {
      for (let z = 1; z <= 3; z++) expected.add(terrain === stream ? z * 9 + x : x * 5 + z)
    }
    assert.deepEqual(tiles, expected)
    const lane = new Box3(new Vector3(1.5, 0.04, 0.5), new Vector3(5.5, 2, 3.5))
    if (terrain === rotated) {
      lane.min.set(0.5, 0.04, 1.5)
      lane.max.set(3.5, 2, 5.5)
    }
    const matrix = new Matrix4()
    const covered = new Set()
    for (const mesh of scene.children) {
      if (!mesh.geometry.isInstancedBufferGeometry) continue
      mesh.geometry.computeBoundingBox()
      for (let i = 0; i < mesh.geometry.instanceCount; i++) {
        mesh.getMatrixAt(i, matrix)
        const box = mesh.geometry.boundingBox.clone().applyMatrix4(matrix)
        assert.ok(!box.intersectsBox(lane))
        for (const tile of tiles) {
          const point = new Vector3(tile % terrain[0].length, 0.02, Math.floor(tile / terrain[0].length))
          if (box.containsPoint(point)) covered.add(tile)
        }
      }
    }
    assert.deepEqual(covered, expected)
  }
})

test('a waterfront road or missing approach does not produce a bridge', () => {
  for (const terrain of [
    ['ggggggggg', ...stream.slice(1)],
    stream.map(row => row.replace('pppppp', 'gppppp')),
    stream.map(row => row.replace('pppppp', 'pppppg')),
  ]) {
    const scene = new Group()
    assert.equal(bridges(scene, { terrain }).size, 0)
    assert.equal(scene.children.length, 0)
  }
})
