import * as THREE from 'three'
import type Terrain from '../terrain'
import type { Mob } from './mob'
import { cubeFaces, MODELS, SHEEP_FUR, woolColor, type ModelDef } from './models'
import { paintTexture } from './textures'

/**
 * 画动物（v11）：每只一个 THREE.Group，部件按原版 ModelPart 的层次摆好，每帧更新姿势。
 *
 * 变换照原版 LivingEntityRenderer：
 *   绕 y 轴转 180° - 身体朝向 → 缩放 (-1, -1, 1)（模型空间 y 朝下、x 反过来）→ 往上抬 1.501 格
 *   死了：绕 z 轴倒下，角度 = min(√((deathTime + t - 1) / 20 × 1.6), 1) × 90°
 *   受伤 / 死了：整体发红（原版的 OverlayTexture）
 * 动作照原版各模型的 setupAnim：
 *   四条腿：cos(走路相位 × 0.6662 (+π)) × 1.4 × 走路幅度，对角的两条腿一起摆
 *   头：抬头低头、左右转（相对身体）
 *   羊吃草：头往下低 9/16 格、往前点头
 *   鸡：翅膀扑（(sin(flap) + 1) × flapSpeed）
 * 亮度：生物所在那一格的天空光、方块光查光照贴图（和地上的物品一样）。
 */

interface Built {
  root: THREE.Group
  parts: Map<string, THREE.Object3D>
  fur: Map<string, THREE.Object3D> | null
  materials: THREE.MeshBasicMaterial[]
  furMaterial: THREE.MeshBasicMaterial | null
}

export class MobRenderer {
  private readonly group = new THREE.Group()
  private readonly built = new Map<Mob, Built>()
  private readonly textures = new Map<string, THREE.Texture>()

  constructor(
    scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {
    scene.add(this.group)
  }

  /** 贴图：资源包里有原版的就用，没有就按同样的 UV 画一张（textures.ts） */
  private texture(def: ModelDef): THREE.Texture {
    let t = this.textures.get(def.texture)
    if (!t) {
      const canvas = paintTexture(def)
      const tex = new THREE.CanvasTexture(canvas)
      tex.magFilter = THREE.NearestFilter
      tex.minFilter = THREE.NearestFilter
      tex.colorSpace = THREE.SRGBColorSpace
      tex.flipY = false
      this.textures.set(def.texture, (t = tex))
      this.terrain.pack?.image(def.texture).then((img) => {
        if (!img) return
        const g = canvas.getContext('2d')!
        g.clearRect(0, 0, canvas.width, canvas.height)
        g.drawImage(img, 0, 0, canvas.width, canvas.height)
        tex.needsUpdate = true
      })
    }
    return t
  }

  private buildModel(def: ModelDef, material: THREE.MeshBasicMaterial): { root: THREE.Group; parts: Map<string, THREE.Object3D> } {
    const root = new THREE.Group()
    const parts = new Map<string, THREE.Object3D>()
    const [tw, th] = def.size
    for (const p of def.parts) {
      const pos: number[] = []
      const uv: number[] = []
      const col: number[] = []
      const idx: number[] = []
      for (const c of p.cubes)
        for (const f of cubeFaces(c)) {
          const base = pos.length / 3
          for (let i = 0; i < 4; i++) {
            pos.push(f.verts[i][0] / 16, f.verts[i][1] / 16, f.verts[i][2] / 16)
            uv.push(f.uvs[i][0] / tw, f.uvs[i][1] / th)
            col.push(f.shade, f.shade, f.shade)
          }
          idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
        }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
      geo.setIndex(idx)
      const pivot = new THREE.Group()
      pivot.position.set(p.pivot[0] / 16, p.pivot[1] / 16, p.pivot[2] / 16)
      pivot.rotation.order = 'ZYX'
      if (p.rot) pivot.rotation.set(p.rot[0], p.rot[1], p.rot[2])
      pivot.userData.rest = [p.pivot[0] / 16, p.pivot[1] / 16, p.pivot[2] / 16, ...(p.rot ?? [0, 0, 0])]
      pivot.add(new THREE.Mesh(geo, material))
      root.add(pivot)
      parts.set(p.name, pivot)
    }
    return { root, parts }
  }

  private build(m: Mob): Built {
    const def = MODELS[m.kind]
    const mat = new THREE.MeshBasicMaterial({ map: this.texture(def), vertexColors: true, alphaTest: 0.1, side: THREE.DoubleSide })
    const outer = new THREE.Group()
    const flip = new THREE.Group()
    flip.scale.set(-1, -1, 1)
    flip.position.y = 1.501
    const body = this.buildModel(def, mat)
    flip.add(body.root)
    let fur: Map<string, THREE.Object3D> | null = null
    let furMaterial: THREE.MeshBasicMaterial | null = null
    if (m.kind === 'sheep') {
      furMaterial = new THREE.MeshBasicMaterial({ map: this.texture(SHEEP_FUR), vertexColors: true, alphaTest: 0.1, side: THREE.DoubleSide })
      const f = this.buildModel(SHEEP_FUR, furMaterial)
      flip.add(f.root)
      fur = f.parts
    }
    outer.add(flip)
    this.group.add(outer)
    return { root: outer, parts: body.parts, fur, materials: [mat], furMaterial }
  }

  /** 每帧：加新的、删没了的、摆姿势。t 是两个 tick 之间的位置（0..1） */
  update(mobs: Mob[], t: number, lightmap: Uint8Array): void {
    const alive = new Set(mobs)
    for (const [m, b] of this.built) {
      if (alive.has(m)) continue
      this.group.remove(b.root)
      b.root.traverse((o: THREE.Object3D) => (o as THREE.Mesh).geometry?.dispose())
      for (const mat of [...b.materials, b.furMaterial]) mat?.dispose()
      this.built.delete(m)
    }
    for (const m of mobs) {
      let b = this.built.get(m)
      if (!b) this.built.set(m, (b = this.build(m)))
      this.pose(m, b, t, lightmap)
    }
  }

  private pose(m: Mob, b: Built, t: number, lightmap: Uint8Array): void {
    const lerp = (a: number, c: number) => a + (c - a) * t
    const lerpDeg = (a: number, c: number) => a + ((((c - a + 180) % 360) + 360) % 360 - 180) * t
    const p = m.body
    const x = lerp(p.prevPos.x, p.pos.x)
    const y = lerp(p.prevPos.y, p.pos.y)
    const z = lerp(p.prevPos.z, p.pos.z)
    b.root.position.set(x, y, z)
    const yaw = lerpDeg(m.prevYaw, m.yaw)
    b.root.rotation.set(0, 0, 0)
    b.root.rotateY(((180 - yaw) * Math.PI) / 180)
    if (m.dead) {
      const f = Math.min(Math.sqrt(((m.deathTime + t - 1) / 20) * 1.6), 1)
      b.root.rotateZ((f * 90 * Math.PI) / 180)
    }
    b.root.scale.setScalar(m.scale)

    // 走路
    const speed = Math.min(lerp(m.prevWalkSpeed, m.walkSpeed), 1)
    const pos = m.walkPos - m.walkSpeed * (1 - t)
    const headYaw = ((lerpDeg(m.prevHeadYaw, m.headYaw) - yaw) * Math.PI) / 180
    const pitch = (lerp(m.prevPitch, m.pitch) * Math.PI) / 180
    for (const parts of [b.parts, b.fur]) {
      if (!parts) continue
      for (const part of parts.values()) {
        const r = part.userData.rest as number[]
        part.position.set(r[0], r[1], r[2])
        part.rotation.set(r[3], r[4], r[5])
      }
      const swing = (phase: number) => Math.cos(pos * 0.6662 + phase) * 1.4 * speed
      if (m.kind === 'chicken') {
        parts.get('right_leg')!.rotation.x = swing(0)
        parts.get('left_leg')!.rotation.x = swing(Math.PI)
        const flap = (Math.sin(lerp(m.prevFlap, m.flap)) + 1) * lerp(m.prevFlapSpeed, m.flapSpeed)
        parts.get('right_wing')!.rotation.z = flap
        parts.get('left_wing')!.rotation.z = -flap
        for (const n of ['head', 'beak', 'red_thing']) {
          const h = parts.get(n)!
          h.rotation.x = pitch
          h.rotation.y = headYaw
        }
      } else {
        parts.get('right_hind_leg')!.rotation.x = swing(0)
        parts.get('left_hind_leg')!.rotation.x = swing(Math.PI)
        parts.get('right_front_leg')!.rotation.x = swing(Math.PI)
        parts.get('left_front_leg')!.rotation.x = swing(0)
        const head = parts.get('head')!
        head.rotation.y = headYaw
        head.rotation.x = pitch
        // 羊吃草（原版 Sheep.getHeadEatPositionScale / getHeadEatAngleScale）
        if (m.kind === 'sheep' && m.eatTick > 0) {
          const e = m.eatTick
          const posScale = e >= 4 && e <= 36 ? 1 : e < 4 ? (e - t) / 4 : -(e - 40 - t) / 4
          head.position.y += (9 / 16) * posScale
          head.rotation.x = e > 4 && e <= 36 ? Math.PI / 5 + 0.21991149 * Math.sin(((e - 4 - t) / 32) * 28.7) : Math.PI / 5
        }
      }
      // 幼崽的头大一点（原版的幼崽模型：头不跟着身体缩小一半）
      const head = parts.get('head')
      if (head) head.scale.setScalar(m.isBaby ? 1.5 : 1)
    }
    if (b.fur) b.fur.get('head')!.parent!.visible = !m.sheared

    // 亮度 + 受伤变红
    const l = this.terrain.lightAt(Math.floor(x), Math.floor(y + p.body.eye), Math.floor(z))
    const i = ((l?.sky ?? 15) * 16 + (l?.block ?? 0)) * 3
    const red = m.vitals.hurtTime > 0 || m.dead
    const rgb = [lightmap[i] / 255, (lightmap[i + 1] / 255) * (red ? 0.45 : 1), (lightmap[i + 2] / 255) * (red ? 0.45 : 1)]
    for (const mat of b.materials) mat.color.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace)
    if (b.furMaterial) {
      const w = woolColor(m.color)
      b.furMaterial.color.setRGB(rgb[0] * w[0], rgb[1] * w[1], rgb[2] * w[2], THREE.SRGBColorSpace)
    }
  }
}
