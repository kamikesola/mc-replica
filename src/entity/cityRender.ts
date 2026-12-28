import * as THREE from 'three'
import type { ItemStack } from '../items/items'
import type Terrain from '../terrain'
import { TURN } from './faceTurn'
import type { ItemFrame } from './itemFrame'
import { SHULKER_BULLET } from './models'
import { lightColor, overlayMaterial, stackTexture, type MobRenderer } from './render'
import type { Rocket } from './rocket'
import type { ThrownItem } from './thrown'

/**
 * 画展示框、潜影贝的导弹、烟花火箭（v36）。
 */

const WOOD = [150, 112, 66]
const BACK = [168, 128, 88]

function frameTexture(glow: boolean): THREE.CanvasTexture {
  const c = Object.assign(document.createElement('canvas'), { width: 16, height: 16 })
  const g = c.getContext('2d')!
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const e = Math.min(x - 2, y - 2, 13 - x, 13 - y)
      if (e < 0) continue
      const k = 0.88 + (((x * 7 + y * 13) ^ (x * y)) % 5) * 0.05
      const [r, gg, b] = e === 0 ? WOOD : glow ? [196, 178, 120] : BACK
      g.fillStyle = `rgb(${r * k},${gg * k},${b * k})`
      g.fillRect(x, y, 1, 1)
    }
  const t = new THREE.CanvasTexture(c)
  t.magFilter = t.minFilter = THREE.NearestFilter
  t.colorSpace = THREE.NoColorSpace
  return t
}

interface Shown {
  root: THREE.Group
  item: THREE.Mesh | null
  key: string
  materials: THREE.MeshBasicMaterial[]
}

export class CityRenderer {
  private readonly group = new THREE.Group()
  private readonly frames = new Map<ItemFrame, Shown>()
  private readonly bullets = new Map<ThrownItem, THREE.Group>()
  private readonly rockets = new Map<Rocket, THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[]>()
  private readonly textures = new Map<string, THREE.Texture>()
  private readonly wood = [frameTexture(false), frameTexture(true)]
  private spark: { solid: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial } | null = null

  constructor(scene: THREE.Scene, private readonly terrain: Terrain, private readonly mobs: MobRenderer) {
    scene.add(this.group)
  }

  update(frames: readonly ItemFrame[], thrown: readonly ThrownItem[], rockets: readonly Rocket[], t: number, age: number, lightmap: Uint8Array): void {
    this.drawFrames(frames, lightmap)
    this.drawBullets(thrown, t, age)
    this.drawRockets(rockets, t)
  }

  // ---------------------------------------------------------------- 展示框

  private drawFrames(list: readonly ItemFrame[], lightmap: Uint8Array): void {
    const alive = new Set(list)
    for (const [f, s] of this.frames) if (!alive.has(f)) this.dropFrame(f, s)
    for (const f of list) {
      const key = f.item ? JSON.stringify([f.item.item, f.item.potion, f.item.trim, !!f.item.ench]) : ''
      let s = this.frames.get(f)
      if (s && s.key !== key) {
        this.dropFrame(f, s)
        s = undefined
      }
      if (!s) this.frames.set(f, (s = this.buildFrame(f, key)))
      if (s.item) s.item.rotation.z = (-f.turn * Math.PI) / 4
      const l = this.terrain.lightAt(f.x, f.y, f.z)
      const c = lightColor(lightmap, f.glow ? 15 : (l?.sky ?? 15), f.glow ? 15 : (l?.block ?? 0))
      // 边上那一圈没有贴图，颜色也得乘上亮度
      for (const m of s.materials) m.map ? m.color.setRGB(...c) : m.color.setRGB((c[0] * WOOD[0]) / 255, (c[1] * WOOD[1]) / 255, (c[2] * WOOD[2]) / 255)
    }
  }
  private buildFrame(f: ItemFrame, key: string): Shown {
    const root = new THREE.Group()
    // 原来朝上（+y）的一面转到朝外；平面本来朝 +z，先躺平
    const q = TURN[f.face]
    root.position.set(f.x + 0.5, f.y + 0.5, f.z + 0.5)
    const inner = new THREE.Group()
    if (f.face < 2) {
      inner.quaternion.copy(q)
      inner.rotateX(-Math.PI / 2)
    } else inner.rotation.y = [Math.PI, 0, -Math.PI / 2, Math.PI / 2][f.face - 2]
    root.add(inner)
    const mat = new THREE.MeshBasicMaterial({ map: this.wood[f.glow ? 1 : 0], transparent: true, alphaTest: 0.1 })
    const front = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0, -0.5 + 1 / 16), mat)
    const side = new THREE.MeshBasicMaterial()
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 1 / 16 - 0.002).translate(0, 0, -0.5 + 1 / 32), side)
    inner.add(box, front)
    const materials = [mat, side]
    let item: THREE.Mesh | null = null
    if (f.item) {
      const m = new THREE.MeshBasicMaterial({ map: stackTexture(this.textures, f.item as ItemStack, this.terrain), transparent: true, alphaTest: 0.1 })
      item = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5).translate(0, 0, -0.5 + 1.4 / 16), m)
      inner.add(item)
      materials.push(m)
    }
    this.group.add(root)
    return { root, item, key, materials }
  }
  private dropFrame(f: ItemFrame, s: Shown): void {
    s.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
    for (const m of s.materials) m.dispose()
    s.root.removeFromParent()
    this.frames.delete(f)
  }

  // ---------------------------------------------------------------- 导弹（原版 ShulkerBulletRenderer）

  private drawBullets(list: readonly ThrownItem[], t: number, age: number): void {
    const now = list.filter((o) => o.kind === 'shulker_bullet')
    const alive = new Set(now)
    for (const [o, g] of this.bullets) {
      if (alive.has(o)) continue
      g.traverse((m) => (m as THREE.Mesh).geometry?.dispose())
      g.removeFromParent()
      this.bullets.delete(o)
    }
    for (const o of now) {
      let g = this.bullets.get(o)
      if (!g) {
        const map = this.mobs.texture(SHULKER_BULLET)
        this.spark ??= { solid: overlayMaterial(map, new THREE.Vector4(1, 1, 1, 0)), glow: new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide }) }
        g = new THREE.Group()
        const core = this.mobs.buildModel(SHULKER_BULLET, this.spark.solid).root
        const halo = this.mobs.buildModel(SHULKER_BULLET, this.spark.glow).root
        halo.scale.setScalar(1.5)
        g.add(core, halo)
        g.scale.set(-0.5, -0.5, 0.5)
        this.bullets.set(o, g)
        this.group.add(g)
      }
      const lp = (a: number, b: number) => a + (b - a) * t
      g.position.set(lp(o.prevPos.x, o.pos.x), lp(o.prevPos.y, o.pos.y) + 0.15, lp(o.prevPos.z, o.pos.z))
      const f = age + t
      g.rotation.set(Math.cos(f * 0.1) * Math.PI, Math.sin(f * 0.1) * Math.PI, Math.sin(f * 0.15) * 2 * Math.PI, 'YXZ')
    }
  }

  // ---------------------------------------------------------------- 烟花：两张十字交叉的图，头朝着飞的方向

  private drawRockets(list: readonly Rocket[], t: number): void {
    const alive = new Set(list)
    for (const [r, meshes] of this.rockets) {
      if (alive.has(r)) continue
      for (const m of meshes) {
        m.geometry.dispose()
        m.material.dispose()
        m.removeFromParent()
      }
      this.rockets.delete(r)
    }
    for (const r of list) {
      let meshes = this.rockets.get(r)
      if (!meshes) {
        const map = stackTexture(this.textures, { item: 'minecraft:firework_rocket', count: 1 }, this.terrain)
        meshes = [0, Math.PI / 2].map((a) => {
          const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5).rotateZ(Math.PI / 4).rotateY(a), new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.1, side: THREE.DoubleSide }))
          this.group.add(m)
          return m
        })
        this.rockets.set(r, meshes)
      }
      const lp = (a: number, b: number) => a + (b - a) * t
      const v = r.velocity
      const dir = new THREE.Vector3(v.x, v.y, v.z).normalize()
      for (const m of meshes) {
        m.position.set(lp(r.prevPos.x, r.pos.x), lp(r.prevPos.y, r.pos.y) + 0.125, lp(r.prevPos.z, r.pos.z))
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
      }
    }
  }
}
