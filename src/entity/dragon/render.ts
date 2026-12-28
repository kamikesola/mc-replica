import * as THREE from 'three'
import type { Vec3 } from '../../control/physics'
import type Terrain from '../../terrain'
import { LegacyRandomSource } from '../../terrain/worldgen/random/LegacyRandomSource'
import type { ModelDef, PartDef } from '../models'
import { type MobRenderer, overlayMaterial } from '../render'
import type { Crystal } from './crystal'
import type { Dragon } from './dragon'

/**
 * 画末影龙、末影水晶（v35，原版 EnderDragonRenderer / EnderDragonModel / EndCrystalRenderer，1.21.4）。
 *
 * 龙的脖子 5 节、尾巴 12 节是同一个小方块，每一节看的是龙几 tick 以前在多高、朝哪：脖子第 i 节看 5 − i tick 前，尾巴第 j 节
 * 看 12 + j tick 前。转弯的时候头先转过去，尾巴还在原来的方向上，就甩起来了；整条龙的朝向用的是 7 tick 前的。
 * 死的时候身体一点点碎掉（没有半透明，是按每个像素一个随机数，时间到了就不画），同时往外射白紫色的光。
 * 水晶到龙、水晶到复活点的光是一根八边形的管子，一头细一头粗，贴图沿着管子流。
 */

const DEG = Math.PI / 180
const wrap = (v: number) => {
  v %= 360
  return v >= 180 ? v - 360 : v < -180 ? v + 360 : v
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

const wing = (side: 1 | -1): PartDef[] => {
  const [name, m] = side > 0 ? ['left', true] : ['right', false]
  const x = side > 0 ? 0 : -56
  return [
    { name: `${name}_wing`, pivot: [12 * side, 5, 2], cubes: [[112, 88, x, -4, -4, 56, 8, 8, 0, m], [-56, 88, x, 0, 2, 56, 0, 56, 0, m]] },
    { name: `${name}_wing_tip`, parent: `${name}_wing`, pivot: [56 * side, 0, 0], cubes: [[112, 136, x, -2, -2, 56, 4, 4, 0, m], [-56, 144, x, 0, 2, 56, 0, 56, 0, m]] }
  ] as PartDef[]
}
const limbs = (side: 1 | -1): PartDef[] => {
  const n = side > 0 ? 'left' : 'right'
  return [
    { name: `${n}_front_leg`, pivot: [12 * side, 20, 2], cubes: [[112, 104, -4, -4, -4, 8, 24, 8]] },
    { name: `${n}_front_leg_tip`, parent: `${n}_front_leg`, pivot: [0, 20, -1], cubes: [[226, 138, -3, -1, -3, 6, 24, 6]] },
    { name: `${n}_front_foot`, parent: `${n}_front_leg_tip`, pivot: [0, 23, 0], cubes: [[144, 104, -4, 0, -12, 8, 4, 16]] },
    { name: `${n}_hind_leg`, pivot: [16 * side, 16, 42], cubes: [[0, 0, -8, -4, -8, 16, 32, 16]] },
    { name: `${n}_hind_leg_tip`, parent: `${n}_hind_leg`, pivot: [0, 32, -4], cubes: [[196, 0, -6, -2, 0, 12, 32, 12]] },
    { name: `${n}_hind_foot`, parent: `${n}_hind_leg_tip`, pivot: [0, 31, 4], cubes: [[112, 0, -9, 0, -20, 18, 6, 24]] }
  ]
}
const segment = (name: string, z: number, y: number): PartDef => ({ name, pivot: [0, y, z], cubes: [[192, 104, -5, -5, -5, 10, 10, 10], [48, 0, -1, -9, -3, 2, 4, 6]] })
const HEAD: PartDef[] = [
  { name: 'head', pivot: [0, 20, -62], cubes: [[176, 44, -6, -1, -24, 12, 5, 16], [112, 30, -8, -8, -10, 16, 16, 16], [0, 0, -5, -12, -4, 2, 4, 6, 0, true], [112, 0, -5, -3, -22, 2, 2, 4, 0, true], [0, 0, 3, -12, -4, 2, 4, 6], [112, 0, 3, -3, -22, 2, 2, 4]] },
  { name: 'jaw', parent: 'head', pivot: [0, 4, -8], cubes: [[176, 65, -6, 0, -16, 12, 4, 16]] }
]
export const DRAGON_MODEL: ModelDef = {
  texture: 'entity/enderdragon/dragon',
  size: [256, 256],
  parts: [
    ...HEAD,
    ...Array.from({ length: 5 }, (_, i) => segment(`neck${i}`, -12 - i * 10, 20)),
    ...Array.from({ length: 12 }, (_, i) => segment(`tail${i}`, 60 + i * 10, 10)),
    { name: 'body', pivot: [0, 4, 8], cubes: [[0, 0, -12, 0, -16, 24, 24, 64], [220, 53, -1, -6, -10, 2, 6, 12], [220, 53, -1, -6, 10, 2, 6, 12], [220, 53, -1, -6, 30, 2, 6, 12]] },
    ...wing(1),
    ...wing(-1),
    ...limbs(1),
    ...limbs(-1)
  ]
}
export const DRAGON_EYES: ModelDef = { ...DRAGON_MODEL, texture: 'entity/enderdragon/dragon_eyes', parts: HEAD }

const CRYSTAL: ModelDef = {
  texture: 'entity/end_crystal/end_crystal',
  size: [64, 32],
  parts: [
    { name: 'outer', pivot: [0, 24, 0], cubes: [[0, 0, -4, -4, -4, 8, 8, 8]] },
    { name: 'inner', parent: 'outer', pivot: [0, 0, 0], cubes: [[0, 0, -4, -4, -4, 8, 8, 8]] },
    { name: 'core', parent: 'inner', pivot: [0, 0, 0], cubes: [[32, 0, -4, -4, -4, 8, 8, 8]] },
    { name: 'base', pivot: [0, 0, 0], cubes: [[0, 16, -6, 0, -6, 12, 4, 12]] }
  ]
}

/** 水晶上下浮（原版 EndCrystalRenderer.getY），单位格 */
export const bobY = (age: number): number => {
  const f = Math.sin(age * 0.2) / 2 + 0.5
  return (f * f + f) * 0.4 - 1.4
}

interface Shown {
  root: THREE.Group
  parts: Map<string, THREE.Object3D>
  materials: THREE.MeshBasicMaterial[]
  overlay: THREE.Vector4
  /** 碎了多少 0..1 */
  gone: { value: number }
  rays: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
}

/** 八边形的光 */
class Beams {
  private readonly geo = new THREE.BufferGeometry()
  private readonly mesh: THREE.Mesh
  private pos: number[] = []
  private uv: number[] = []
  private color: number[] = []
  constructor(scene: THREE.Object3D, map: THREE.Texture) {
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ map, vertexColors: true, side: THREE.DoubleSide }))
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }
  start(): void {
    this.pos = []
    this.uv = []
    this.color = []
  }
  /** from 那头细、黑，to 那头粗、亮 */
  add(from: Vec3, to: Vec3, age: number): void {
    const d = new THREE.Vector3(to.x - from.x, to.y - from.y, to.z - from.z)
    const len = d.length()
    if (len < 1e-3) return
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.divideScalar(len))
    const v0 = -age * 0.01
    const v1 = len / 32 - age * 0.01
    const at = (i: number, near: boolean) => {
      const a = (i / 8) * Math.PI * 2
      const r = near ? 0.15 : 0.75
      const p = new THREE.Vector3(Math.sin(a) * r, Math.cos(a) * r, near ? 0 : len).applyQuaternion(q)
      this.pos.push(from.x + p.x, from.y + p.y, from.z + p.z)
      this.uv.push(i / 8, near ? v0 : v1)
      const c = near ? 0 : 1
      this.color.push(c, c, c)
    }
    for (let i = 0; i < 8; i++) for (const [j, near] of [[i, true], [i, false], [i + 1, false], [i, true], [i + 1, false], [i + 1, true]] as [number, boolean][]) at(j, near)
  }
  finish(): void {
    this.mesh.visible = this.pos.length > 0
    if (!this.mesh.visible) return
    for (const [n, a, k] of [['position', this.pos, 3], ['uv', this.uv, 2], ['color', this.color, 3]] as [string, number[], number][]) this.geo.setAttribute(n, new THREE.Float32BufferAttribute(a, k))
  }
}

export class DragonRenderer {
  private readonly group = new THREE.Group()
  private readonly dragons = new Map<Dragon, Shown>()
  private readonly crystals = new Map<Crystal, { root: THREE.Group; parts: Map<string, THREE.Object3D> }>()
  private readonly beams: Beams
  private readonly glass: THREE.MeshBasicMaterial

  constructor(
    scene: THREE.Scene,
    private readonly terrain: Terrain,
    private readonly mobs: MobRenderer
  ) {
    scene.add(this.group)
    this.glass = new THREE.MeshBasicMaterial({ map: mobs.texture(CRYSTAL), vertexColors: true, alphaTest: 0.1, side: THREE.DoubleSide })
    const map = mobs.texture({ texture: 'entity/end_crystal/end_crystal_beam', size: [16, 256], parts: [] })
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    this.beams = new Beams(this.group, map)
  }

  private build(): Shown {
    const overlay = new THREE.Vector4(1, 0, 0, 0)
    const gone = { value: 0 }
    const eyes = new THREE.MeshBasicMaterial({ map: this.mobs.texture(DRAGON_EYES), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
    const skin = overlayMaterial(this.mobs.texture(DRAGON_MODEL), overlay)
    const base = skin.onBeforeCompile
    skin.onBeforeCompile = (shader, r) => {
      base.call(skin, shader, r)
      shader.uniforms.uGone = gone
      shader.fragmentShader =
        'uniform float uGone;\n' +
        shader.fragmentShader.replace(
          '#include <alphatest_fragment>',
          `#include <alphatest_fragment>
  if (uGone > 0.0) {
    vec2 cell = floor(vMapUv * 256.0);
    if (fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453) < uGone) discard;
  }`
        )
    }
    skin.customProgramCacheKey = () => 'dragon'
    const root = new THREE.Group()
    root.rotation.order = 'YXZ'
    const flip = new THREE.Group()
    flip.scale.set(-1, -1, 1)
    flip.position.set(0, 1.501, 1)
    const { root: body, parts } = this.mobs.buildModel(DRAGON_MODEL, skin)
    body.name = 'all'
    const glow = this.mobs.buildModel(DRAGON_EYES, eyes)
    parts.get('head')!.add(...glow.parts.get('head')!.children.filter((o) => o instanceof THREE.Mesh))
    flip.add(body)
    parts.set('all', body)
    const rays = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }))
    rays.frustumCulled = false
    rays.visible = false
    rays.position.set(0, -1, -2)
    flip.add(rays)
    root.add(flip)
    root.traverse((o) => (o.frustumCulled = false))
    this.group.add(root)
    return { root, parts, materials: [skin], overlay, gone, rays }
  }

  update(dragons: readonly Dragon[], crystals: readonly Crystal[], t: number, lightmap: Uint8Array, podium: () => Vec3): void {
    this.beams.start()
    for (const [d, s] of this.dragons) {
      if (dragons.includes(d)) continue
      this.group.remove(s.root)
      s.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
      for (const m of s.materials) m.dispose()
      this.dragons.delete(d)
    }
    for (const d of dragons) {
      let s = this.dragons.get(d)
      if (!s) this.dragons.set(d, (s = this.build()))
      this.pose(d, s, t, podium)
      const l = this.terrain.lightAt(Math.floor(d.pos.x), Math.floor(d.eyeY), Math.floor(d.pos.z))
      const i = ((l?.sky ?? 0) * 16 + (l?.block ?? 0)) * 3
      s.materials[0].color.setRGB(lightmap[i] / 255, lightmap[i + 1] / 255, lightmap[i + 2] / 255)
      const c = d.healer as Crystal | null
      if (c && !c.removed && !d.dead) this.beams.add({ ...s.root.position, y: s.root.position.y + 2 }, { x: c.pos.x, y: c.pos.y + 2 + bobY(c.age + t), z: c.pos.z }, d.age + t)
    }
    this.showCrystals(crystals, t)
    this.beams.finish()
  }

  private pose(d: Dragon, s: Shown, t: number, podium: () => Vec3): void {
    const past = (ago: number) => {
      const [a, b] = [d.history.at(ago), d.history.at(ago + 1)]
      return { y: lerp(b.y, a.y, t), yaw: b.yaw + wrap(a.yaw - b.yaw) * t }
    }
    const part = (n: string) => s.parts.get(n)!
    s.root.position.set(lerp(d.prevPos.x, d.pos.x, t), lerp(d.prevPos.y, d.pos.y, t), lerp(d.prevPos.z, d.pos.z, t))
    s.root.rotation.set((past(5).y - past(10).y) * 10 * DEG, -past(7).yaw * DEG, 0)

    const f = lerp(d.prevFlap, d.flap, t) * Math.PI * 2
    part('jaw').rotation.x = (Math.sin(f) + 1) * 0.2
    let b = Math.sin(f - 1) + 1
    b = (b * b + b * 2) * 0.05
    part('all').position.set(0, b - 2, -3)
    part('all').rotation.x = b * 2 * DEG

    const phase = d.phase.name
    const near = phase === 'landing' || phase === 'takeoff'
    const door = near ? podium() : null
    const gap = door && Math.max(Math.hypot(door.x + 0.5 - d.pos.x, door.y + 0.5 - d.pos.y, door.z + 0.5 - d.pos.z) / 4, 1)
    /** 第 i 节要低多少：落下来、飞起来看离门多远，坐着越往前越低，别的时候看高低差 */
    const sink = (i: number, from: number, to: number) => (gap ? i / gap : d.phase.sitting ? i : i === 6 ? 0 : to - from)

    const six = past(6)
    const lean = wrap(past(5).yaw - past(10).yaw)
    const mid = wrap(past(5).yaw + lean / 2)
    const at = { x: 0, y: 20, z: -12 }
    const chain = (o: THREE.Object3D) => {
      o.position.set(at.x / 16, at.y / 16, at.z / 16)
      const { x, y } = o.rotation
      at.y += Math.sin(x) * 10
      at.z -= Math.cos(y) * Math.cos(x) * 10
      at.x -= Math.sin(y) * Math.cos(x) * 10
    }
    for (let i = 0; i < 5; i++) {
      const h = past(5 - i)
      const o = part(`neck${i}`)
      o.rotation.set(Math.cos(i * 0.45 + f) * 0.15 + sink(i, six.y, h.y) * DEG * 7.5, wrap(h.yaw - six.yaw) * DEG * 1.5, -wrap(h.yaw - mid) * DEG * 1.5)
      chain(o)
    }
    const now = past(0)
    const head = part('head')
    head.position.set(at.x / 16, at.y / 16, at.z / 16)
    head.rotation.set(wrap(sink(6, six.y, now.y)) * DEG * 7.5, wrap(now.yaw - six.yaw) * DEG, -wrap(now.yaw - mid) * DEG)
    part('body').rotation.z = -lean * 1.5 * DEG

    for (const [n, k] of [['left', 1], ['right', -1]] as const) {
      part(`${n}_wing`).rotation.set(0.125 - Math.cos(f) * 0.2, -0.25 * k, -(Math.sin(f) + 0.125) * 0.8 * k)
      part(`${n}_wing_tip`).rotation.z = (Math.sin(f + 2) + 0.5) * 0.75 * k
      const g = b * 0.1
      part(`${n}_front_leg`).rotation.x = 1.3 + g
      part(`${n}_front_leg_tip`).rotation.x = -0.5 - g
      part(`${n}_front_foot`).rotation.x = 0.75 + g
      part(`${n}_hind_leg`).rotation.x = 1 + g
      part(`${n}_hind_leg_tip`).rotation.x = 0.5 + g
      part(`${n}_hind_foot`).rotation.x = 0.75 + g
    }

    const eleven = past(11)
    Object.assign(at, { x: 0, y: 10, z: 60 })
    let sway = 0
    for (let j = 0; j < 12; j++) {
      const h = past(12 + j)
      sway += Math.sin(j * 0.45 + f) * 0.05
      const o = part(`tail${j}`)
      o.rotation.set(sway + (h.y - eleven.y) * DEG * 7.5, (wrap(h.yaw - eleven.yaw) * 1.5 + 180) * DEG, wrap(h.yaw - mid) * DEG * 1.5)
      chain(o)
    }

    s.overlay.set(1, 0, 0, d.vitals.hurtTime > 0 && d.deathTime === 0 ? 0.3 : 0)
    const dying = d.deathTime > 0 ? Math.min((d.deathTime + t) / 200, 1) : 0
    s.gone.value = dying
    s.rays.visible = dying > 0
    if (dying > 0) this.shine(s.rays, dying)
  }

  /** 死的时候射出来的光（原版 EnderDragonRenderer.renderRays） */
  private shine(mesh: Shown['rays'], k: number): void {
    const f = Math.min(k > 0.8 ? (k - 0.8) / 0.2 : 0, 1)
    const r = new LegacyRandomSource(432n)
    const pos: number[] = []
    const col: number[] = []
    const q = new THREE.Quaternion()
    const e = () => new THREE.Quaternion().setFromEuler(new THREE.Euler(r.nextFloat() * Math.PI * 2, r.nextFloat() * Math.PI * 2, r.nextFloat() * Math.PI * 2, 'XYZ'))
    const n = Math.floor(((k + k * k) / 2) * 60)
    for (let i = 0; i < n; i++) {
      q.multiply(e()).multiply(e()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), k * Math.PI * 0.5))
      const len = r.nextFloat() * 20 + 5 + f * 10
      const w = r.nextFloat() * 2 + 1 + f * 2
      const s3 = Math.sqrt(3) / 2
      const [a, b, c] = [[-s3 * w, len, -0.5 * w], [s3 * w, len, -0.5 * w], [0, len, w]].map(([x, y, z]) => new THREE.Vector3(x, y, z).applyQuaternion(q))
      // 从里到外：白的、不透明 → 紫的、透明。加法混合没有透明度，所以把颜色乘上去，分三段才看得出中间是紫的
      for (const [u, v] of [[a, b], [b, c], [c, a]])
        for (let k0 = 0; k0 < 3; k0++) {
          const at = (e: THREE.Vector3, m: number) => {
            const g = (1 - m) * (1 - f)
            pos.push(e.x * m, e.y * m, e.z * m)
            col.push(g, g * (1 - m), g)
          }
          const [m0, m1] = [k0 / 3, (k0 + 1) / 3]
          at(u, m0), at(u, m1), at(v, m1)
          if (k0) at(u, m0), at(v, m1), at(v, m0)
        }
    }
    mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  }

  private showCrystals(list: readonly Crystal[], t: number): void {
    for (const [c, s] of this.crystals) {
      if (!c.removed && list.includes(c)) continue
      this.group.remove(s.root)
      s.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
      this.crystals.delete(c)
    }
    const tilt = new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2)
    const lean = new THREE.Quaternion().setFromAxisAngle(tilt, Math.PI / 3)
    for (const c of list) {
      if (c.removed) continue
      let s = this.crystals.get(c)
      if (!s) {
        const { root, parts } = this.mobs.buildModel(CRYSTAL, this.glass)
        const g = new THREE.Group()
        g.add(root)
        g.scale.setScalar(2)
        parts.get('inner')!.scale.setScalar(0.875)
        parts.get('core')!.scale.setScalar(0.765625)
        this.group.add(g)
        this.crystals.set(c, (s = { root: g, parts }))
      }
      const age = c.age + t
      s.root.position.set(c.pos.x, c.pos.y - 1, c.pos.z)
      s.parts.get('base')!.visible = c.bottom
      const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), age * 3 * DEG)
      const outer = s.parts.get('outer')!
      outer.position.y = 1.5 + bobY(age) / 2
      outer.quaternion.copy(spin).multiply(lean)
      s.parts.get('inner')!.quaternion.copy(lean).multiply(spin)
      s.parts.get('core')!.quaternion.copy(lean).multiply(spin)
      if (c.beam) {
        const b = c.beam
        this.beams.add({ x: Math.floor(b.x) + 0.5, y: Math.floor(b.y) + 2.5, z: Math.floor(b.z) + 0.5 }, { x: c.pos.x, y: c.pos.y + 2 + bobY(age), z: c.pos.z }, age)
      }
    }
  }
}
