import * as THREE from 'three'
import type Terrain from '../terrain'
import type { Person } from '../control/person'
import type { Realm } from '../control/realm'
import { knotOf, knotPos } from './leash'
import { Llama } from './llama'
import type { Mob } from './mob'
import { cubeFaces } from './models'
import { lightColor } from './render'

/** 拴绳、栅栏上的绳结怎么画（v51，原版 EntityRenderer.renderLeash、LeashKnotRenderer）：绳子 24 段，一截深一截浅，低的那头往下坠 */
const N = 24
const BROWN = [0.5, 0.4, 0.3]

export class RopeRenderer {
  private readonly mesh: THREE.Mesh
  private readonly knots = new Map<string, THREE.Mesh>()
  private room = 0

  constructor(
    private readonly scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    scene.add(this.mesh)
  }

  /** hand：这个人的手在哪；第一人称的自己是 null */
  update(realm: Realm, t: number, camera: THREE.Camera, lightmap: Uint8Array, hand: (p: Person) => THREE.Vector3 | null): void {
    const { mobs } = realm.entities
    const lp = (b: { prevPos: { x: number; y: number; z: number }; pos: { x: number; y: number; z: number } }) => new THREE.Vector3(b.prevPos.x + (b.pos.x - b.prevPos.x) * t, b.prevPos.y + (b.pos.y - b.prevPos.y) * t, b.prevPos.z + (b.pos.z - b.prevPos.z) * t)
    const ends: [THREE.Vector3, THREE.Vector3][] = []
    const seen = new Set<string>(realm.leads.knots.keys())
    for (const m of mobs) {
      if (!m.tie || m.removed) continue
      const at = knotOf(m.tie)
      let to: THREE.Vector3 | null = null
      if (at) {
        seen.add(m.tie)
        const p = knotPos(at)
        to = new THREE.Vector3(p.x, p.y + 0.2, p.z)
      } else if (m.tie[0] === 'p') {
        const p = realm.everyone.find((p) => p.id === m.tie!.slice(2) && p.realm === realm)
        if (p) to = hand(p) ?? new THREE.Vector3(0.39, -0.6, -0.3).applyQuaternion(camera.quaternion).add(camera.position)
      } else {
        const o = mobs.find((o) => o.tag === m.tie!.slice(2))
        if (o) to = lp(o.body).setY(o.body.prevPos.y + (o.body.pos.y - o.body.prevPos.y) * t + o.body.body.eye * 0.7)
      }
      if (to) ends.push([collar(m, lp(m.body), t), to])
    }
    this.ropes(ends, lightmap)
    for (const [key, k] of this.knots)
      if (!seen.has(key)) {
        this.scene.remove(k)
        k.geometry.dispose()
        ;(k.material as THREE.Material).dispose()
        this.knots.delete(key)
      }
    for (const key of seen) {
      const at = knotOf(key)!
      let k = this.knots.get(key)
      if (!k) {
        this.knots.set(key, (k = this.knot()))
        k.position.set(at[0] + 0.5, at[1] + 0.375, at[2] + 0.5)
        this.scene.add(k)
      }
      const l = this.terrain.lightAt(...at)
      ;(k.material as THREE.MeshBasicMaterial).color.setRGB(...lightColor(lightmap, l?.sky ?? 15, l?.block ?? 0))
    }
  }

  private ropes(ends: [THREE.Vector3, THREE.Vector3][], lightmap: Uint8Array): void {
    this.mesh.visible = ends.length > 0
    if (!ends.length) return
    const geo = this.mesh.geometry
    const verts = (N + 1) * 4
    if (ends.length > this.room) {
      this.room = ends.length * 2
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.room * verts * 3), 3))
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.room * verts * 3), 3))
      const index: number[] = []
      for (let r = 0; r < this.room; r++)
        for (const strip of [0, 1])
          for (let i = 0; i < N; i++) {
            const a = r * verts + strip * (N + 1) * 2 + i * 2
            index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
          }
      geo.setIndex(index)
    }
    const [pos, col] = [geo.attributes.position.array as Float32Array, geo.attributes.color.array as Float32Array]
    ends.forEach(([a, b], r) => {
      const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z]
      const k = 0.0125 / (Math.hypot(dx, dz) || 1)
      const lit = [a, b].map((p) => {
        const l = this.terrain.lightAt(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))
        return [l?.sky ?? 15, l?.block ?? 0]
      })
      for (const strip of [0, 1])
        for (let i = 0; i <= N; i++) {
          const f = i / N
          const y = dy > 0 ? dy * f * f : dy - dy * (1 - f) * (1 - f)
          const light = lightColor(lightmap, Math.round(lit[0][0] + (lit[1][0] - lit[0][0]) * f), Math.round(lit[0][1] + (lit[1][1] - lit[0][1]) * f))
          const shade = (i + strip) % 2 ? 0.7 : 1
          const [up, down] = strip ? [0, 0.025] : [0.025, 0]
          const o = (r * ((N + 1) * 4) + strip * (N + 1) * 2 + i * 2) * 3
          pos.set([a.x + dx * f - k * dz, a.y + y + up, a.z + dz * f + k * dx, a.x + dx * f + k * dz, a.y + y + down, a.z + dz * f - k * dx], o)
          for (const j of [0, 3]) col.set(BROWN.map((c, n) => c * shade * light[n]), o + j)
        }
    })
    geo.setDrawRange(0, ends.length * N * 12)
    geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true
  }

  private knot(): THREE.Mesh {
    const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
    const g = canvas.getContext('2d')!
    // 一圈一圈缠着的绳子
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        g.fillStyle = (x + y * 2) % 5 < 2 ? '#6e5a44' : (x * 3 + y) % 7 === 0 ? '#93795a' : '#806a50'
        g.fillRect(x, y, 1, 1)
      }
    const tex = new THREE.CanvasTexture(canvas)
    tex.magFilter = tex.minFilter = THREE.NearestFilter
    tex.colorSpace = THREE.NoColorSpace
    tex.flipY = false
    this.terrain.pack?.image('entity/lead_knot').then((img) => {
      if (!img) return
      g.clearRect(0, 0, 32, 32)
      g.drawImage(img, 0, 0, 32, 32)
      tex.needsUpdate = true
    })
    return new THREE.Mesh(knotGeometry(), new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.1 }))
  }
}

/** 绳子系在它身上哪（原版 getLeashOffset）：眼睛那么高、往前一点；羊驼系在脖子根 */
function collar(m: Mob, at: THREE.Vector3, t: number): THREE.Vector3 {
  const { eye, width } = m.body.body
  const [up, out] = m instanceof Llama ? [0.75 * eye, 0.5 * width] : [eye, 0.4 * width]
  const a = ((m.prevYaw + ((((m.yaw - m.prevYaw + 180) % 360) + 360) % 360 - 180) * t) * Math.PI) / 180
  return at.add(new THREE.Vector3(-Math.sin(a) * out, up, Math.cos(a) * out))
}

/** 6×8×6 的一小块，套在栅栏柱子外面 */
function knotGeometry(): THREE.BufferGeometry {
  const [pos, uv, col, index]: number[][] = [[], [], [], []]
  for (const f of cubeFaces([0, 0, -3, -8, -3, 6, 8, 6])) {
    const n = pos.length / 3
    f.verts.forEach(([x, y, z], i) => {
      pos.push(-x / 16, -y / 16, z / 16)
      uv.push(f.uvs[i][0] / 32, f.uvs[i][1] / 32)
      col.push(f.shade, f.shade, f.shade)
    })
    index.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(index)
  return g
}
