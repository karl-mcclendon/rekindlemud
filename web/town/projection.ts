import { Box3, Matrix4, OrthographicCamera, Ray, Vector3, WebGPUCoordinateSystem, type Object3D, type Vector2 } from 'three/webgpu'
import type { Tile } from '../protocol.ts'
import { heightAt, maxHeight, minHeight } from '../elevation.ts'
import { doorway, footprint, hasFront, inside, localTile, objectCells, open, threshold, type MapObject, type WorldMap } from '../world.ts'
import { floorHeight, furnished, ground, hasStairs, hitsStairs, landing, onStairs } from '../stairs.ts'
import { cameraZoom, clamp, responsiveZoom, SCALE, TILE } from './world.ts'
import { blocksInterior, house } from './houses.ts'

const gateBounds = new Box3(new Vector3(-0.06, 0.25, -0.11), new Vector3(1.66, 3.56, 0.21))
const shift = new Vector3(50, 50 * Math.SQRT2, 50)
const doorBounds = new Box3(new Vector3(-0.06, 0.25, -0.11), new Vector3(1.05, 2.46, 0.11))
type Hit = { tile: Tile; building?: MapObject; stairs?: 'Upstairs' | 'Downstairs' }

export class Projection {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 220)
  private anchor = new Vector3()
  private bufferOrigin = new Vector3()
  readonly bufferShift = new Vector3()
  private tracking = new Vector3()
  private player = { x: 0, z: 0 }
  readonly center = new Vector3()
  private point = new Vector3()
  private ray = new Ray()
  private inverse = new Matrix4()
  private width = 1
  private height = 1
  private zoom = 1
  private zoomFactor = 1
  private baseZoom = 1
  private readonly mode: 'game' | 'preview'
  private first = true
  readonly map: WorldMap
  private buildings: MapObject[]
  private occupied: Map<number, MapObject>

  constructor(map: WorldMap, mode: 'game' | 'preview' = 'game') {
    this.map = map
    this.mode = mode
    this.occupied = objectCells(map)
    this.buildings = map.objects.filter(({ kind }) => hasFront(kind))
      .sort((a, b) => b.x + b.z - (a.x + a.z))
    this.camera.coordinateSystem = WebGPUCoordinateSystem
  }

  snapCamera() {
    this.first = true
  }

  zoomBy(factor: number) {
    this.zoomFactor = clamp((this.zoom * factor) / this.baseZoom, 0.62, 2.3)
  }

  get defaultGroundDiagonal() {
    return Math.hypot(this.width, this.height) / (SCALE * this.baseZoom)
  }

  follow(player: Tile, dt: number, width: number, height: number, pixelsWide = width, pixelsHigh = height, lift = 0, confirmed = player) {
    this.player.x = Math.round(confirmed.x)
    this.player.z = Math.round(confirmed.z)
    const previousZoom = this.zoom
    const target = this.point.set(player.x, heightAt(this.map, player.x, player.z) + 1 + lift, player.z)
    if (this.mode === 'preview') {
      this.baseZoom = responsiveZoom(width, height)
      this.zoom = clamp(this.baseZoom * this.zoomFactor, 0.55, 3.4)
    } else {
      this.baseZoom = cameraZoom(width, height)
      this.zoom = this.baseZoom
    }
    const blend = this.first || this.tracking.distanceToSquared(target) > 24 ? 1 : 1 - Math.exp(-dt * 10)
    this.tracking.lerp(target, blend)
    this.first = false
    if (this.zoom !== previousZoom || this.width !== width || this.height !== height) {
      this.anchor.copy(this.tracking)
    }
    this.width = width
    this.height = height
    this.center.copy(this.tracking)
    if (this.mode === 'preview') {
      const x = this.tracking.x - this.anchor.x
      const z = this.tracking.z - this.anchor.z
      const scaleX = (TILE * this.zoom * pixelsWide) / width
      const scaleY = (TILE * this.zoom * pixelsHigh) / height
      const across = (x - z) * 0.5
      const down = (x + z) * 0.5 - (this.tracking.y - this.anchor.y) / Math.SQRT2
      const dx = Math.round(across * scaleX) / scaleX - across
      const dy = Math.round(down * scaleY) / scaleY - down
      this.center.x += dy + dx
      this.center.z += dy - dx
    }
    const { camera } = this
    camera.right = width / (2 * SCALE)
    camera.left = -camera.right
    camera.top = height / (2 * TILE)
    camera.bottom = -camera.top
    camera.zoom = this.zoom
    camera.position.copy(this.center).add(shift)
    camera.lookAt(this.center)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  alignToBuffer(width: number, height: number, offset: Vector2) {
    const origin = this.point.copy(this.anchor).project(this.camera)
    const x = origin.x * width * 0.5
    const y = origin.y * height * 0.5
    const column = Math.round(x)
    const row = -Math.round(y)
    const dx = x - column
    const dy = y + row
    this.bufferShift.copy(this.bufferOrigin)
    this.bufferOrigin.set(column, row, origin.z)
    this.bufferShift.sub(this.bufferOrigin)
    this.camera.setViewOffset(width, height, dx, -dy, width, height)
    offset.set(-dx / width, dy / height)
  }

  project(x: number, y: number, z: number) {
    this.point.set(x, y, z).project(this.camera)
    return { x: ((1 + this.point.x) * this.width) / 2, y: ((1 - this.point.y) * this.height) / 2 }
  }

  occluded(px: number, py: number, height: number) {
    return !!this.map.heights && this.groundAt(px, py).y > height + 1e-6
  }

  groundAt(px: number, py: number) {
    const dx = (px - this.width / 2) / (TILE * this.zoom)
    const dy = (py - this.height / 2) / (TILE * this.zoom) - this.center.y / Math.SQRT2
    const x = this.center.x + dx + dy
    const z = this.center.z - dx + dy
    if (!this.map.heights) return { x, y: 0, z }
    const far = Math.max(minHeight * Math.SQRT1_2, -1.5 - x, -1.5 - z)
    let t = Math.min(maxHeight * Math.SQRT1_2, this.map.terrain[0].length + 0.5 - x, this.map.terrain.length + 0.5 - z)
    let gap = t - heightAt(this.map, x + t, z + t) * Math.SQRT1_2
    while (t > far) {
      const edgeX = Math.floor(x + t + 0.5 - 1e-9) - 0.5 - x
      const edgeZ = Math.floor(z + t + 0.5 - 1e-9) - 0.5 - z
      const diagonal = (Math.floor(x + z + 2 * t - 1e-9) - x - z) / 2
      const next = Math.max(edgeX, edgeZ, diagonal, far)
      const nextGap = next - heightAt(this.map, x + next, z + next) * Math.SQRT1_2
      if (gap >= 0 && nextGap <= 0) {
        if (gap > 0) t += ((next - t) * gap) / (gap - nextGap)
        return { x: x + t, y: t / Math.SQRT1_2, z: z + t }
      }
      t = next
      gap = nextGap
    }
    return { x: x + minHeight * Math.SQRT1_2, y: minHeight, z: z + minHeight * Math.SQRT1_2, outside: true }
  }

  hit(px: number, py: number, interior?: { building: MapObject; panels: Object3D[]; floor: number }): Hit | null {
    if (this.first) return null
    const floor = this.groundAt(px, py)
    const room = interior?.building
    const roomY = room ? heightAt(this.map, room.x, room.z) : 0
    if (room && interior) {
      const floorX = floor.x + (roomY - floor.y) * Math.SQRT1_2
      const floorZ = floor.z + (roomY - floor.y) * Math.SQRT1_2
      const rise = (ground + interior.floor * floorHeight) / Math.SQRT2
      const tile = { x: Math.round(floorX + rise), z: Math.round(floorZ + rise) }
      if (hasStairs(room)) {
        const upper = interior.floor === 1
        if (upper ? onStairs(room, tile) : hitsStairs(room, floorX, floorZ))
          return { tile: landing(room, upper), stairs: upper ? 'Downstairs' : 'Upstairs' }
        if (inside(room, tile) && furnished(room, tile, interior.floor)) return null
        if (upper) return inside(room, tile) ? { tile } : null
      }
      const door = threshold(room)
      const hitDoor = interior.panels.some((panel, i) => {
        this.ray.origin.set(floorX, roomY, floorZ)
        this.ray.direction.set(0.5, Math.SQRT1_2, 0.5)
        this.ray.applyMatrix4(this.inverse.copy(panel.matrixWorld).invert())
        if (i) {
          this.ray.origin.x *= -1
          this.ray.direction.x *= -1
        }
        return this.ray.intersectsBox(room.kind === 'greathall' ? gateBounds : doorBounds)
      })
      if ((tile.x === door.x && tile.z === door.z) || hitDoor) {
        const outside = doorway(room)
        const entering = outside.x === this.player.x && outside.z === this.player.z
        return { tile: entering ? localTile(room, 0, (footprint(room.kind) - 3) / 2) : outside, building: room }
      }
      if (inside(room, tile)) return { tile }
    }
    const tile = { x: Math.round(floor.x), z: Math.round(floor.z) }
    let front: MapObject | undefined
    let distance = -Infinity
    for (const building of this.buildings) {
      if (building === room) continue
      const radius = footprint(building.kind) / 2
      const shape = house(building.kind)
      const x = building.x - floor.x
      const z = building.z - floor.z
      const elevation = heightAt(this.map, building.x, building.z)
      const base = elevation - floor.y
      const near = Math.max(0, base * Math.SQRT1_2, x - radius, z - radius)
      let far = Math.min(x + radius, z + radius)
      if (near > far) continue
      if (shape) {
        const offset = (building.facing ?? 0) % 2 ? z : x
        const pitch = shape.rise / radius
        const peak = base + shape.height + shape.rise
        far =
          room && blocksInterior(building, room, elevation - roomY)
            ? Math.min(far, (base + 0.63) / Math.SQRT2)
            : Math.min(
                far,
                (peak + pitch * offset) / (Math.SQRT2 + pitch),
                (peak - pitch * offset) / (Math.SQRT2 - pitch)
              )
        const outside = Math.max(Math.abs(tile.x - building.x), Math.abs(tile.z - building.z)) > radius
        const adjacent = Math.max(Math.abs(tile.x - this.player.x), Math.abs(tile.z - this.player.z)) <= 1
        if (outside && adjacent) continue
      } else far = Math.min(far, (base + 2.5) / Math.SQRT2)
      if (near <= far + 1e-6 && far > distance) {
        front = building
        distance = far
      }
    }
    if (front) {
      const entrance = doorway(front)
      return open(this.map, entrance.x, entrance.z, this.occupied) ? { tile: entrance, building: front } : null
    }
    return !floor.outside && open(this.map, tile.x, tile.z, this.occupied) ? { tile } : null
  }
}
