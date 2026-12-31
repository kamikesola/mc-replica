import * as THREE from 'three'
import type Control from '../control'
import { isEnchanted } from '../items/enchant'
import type { ItemStack } from '../items/items'
import type Terrain from '../terrain'
import type { Boat } from './boat'
import { boatModel, RIPTIDE_MODEL, SHIELD_MODEL, TRIDENT_MODEL, WATER_LID } from './gearModels'
import type { ModelDef } from './models'
import { lightColor, type MobRenderer } from './render'
import type { Trident } from './trident'
import { aboard, type Steering } from './vehicle'

const DEG = Math.PI / 180
const lerpDeg = (a: number, b: number, t: number) => a + ((((b - a + 180) % 360) + 360) % 360 - 180) * t

/** 按每个东西各建一份模型，没了就扔掉 */
abstract class Pool<T extends object, B extends { root: THREE.Object3D; mat: THREE.MeshBasicMaterial }> {
  protected readonly group = new THREE.Group()
  protected readonly built = new Map<T, B>()
  constructor(
    scene: THREE.Scene,
    protected readonly terrain: Terrain,
    protected readonly mobs: MobRenderer
  ) {
    scene.add(this.group)
  }
  protected abstract build(o: T): B
  protected abstract pose(o: T, b: B, t: number): THREE.Vector3
  update(list: readonly T[], t: number, lightmap: Uint8Array, mine: Steering | null = null): void {
    const alive = new Set(list)
    for (const [o, b] of this.built) {
      if (alive.has(o)) continue
      this.group.remove(b.root)
      b.root.traverse((m) => (m as THREE.Mesh).geometry?.dispose())
      b.mat.dispose()
      this.built.delete(o)
    }
    for (const o of list) {
      let b = this.built.get(o)
      if (!b) {
        b = this.build(o)
        this.group.add(b.root)
        this.built.set(o, b)
      }
      const own = aboard(mine, o)
      const at = this.pose(o, b, own ? mine.t : t)
      if (own) b.root.position.add(mine.shift as THREE.Vector3)
      const l = this.terrain.lightAt(Math.floor(at.x), Math.floor(at.y), Math.floor(at.z))
      b.mat.color.setRGB(...lightColor(lightmap, l?.sky ?? 15, l?.block ?? 0))
    }
  }
  protected material(def: ModelDef): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ map: this.mobs.texture(def), vertexColors: true, alphaTest: 0.1, side: THREE.DoubleSide })
  }
}

/** 只写深度、什么颜色都不画的材质：所有船共用 */
const LID = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })

/**
 * 船（v38，原版 AbstractBoatRenderer）：挨了打左右晃；桨跟着划。
 * 船舱里不能有水：水是最后画的，在它之前先把船口“盖上”（只写深度），水面就不会穿进船里
 */
export class BoatRenderer extends Pool<Boat, { root: THREE.Group; body: THREE.Group; parts: Map<string, THREE.Object3D>; mat: THREE.MeshBasicMaterial; lid: THREE.Object3D | null }> {
  protected build(b: Boat) {
    const def = boatModel(b.kind)
    const mat = this.material(def)
    const { root: model, parts } = this.mobs.buildModel(def, mat)
    const [root, body] = [new THREE.Group(), new THREE.Group()]
    body.add(model)
    let lid: THREE.Object3D | null = null
    if (!b.kind.endsWith('_raft')) {
      lid = this.mobs.buildModel(WATER_LID, LID).root
      lid.traverse((o) => (o.renderOrder = 1))
      body.add(lid)
    }
    body.scale.set(-1, -1, 1)
    root.add(body)
    return { root, body, parts, mat, lid }
  }
  protected pose(b: Boat, o: ReturnType<BoatRenderer['build']>, t: number): THREE.Vector3 {
    const lp = (a: number, d: number) => a + (d - a) * t
    const p = o.root.position.set(lp(b.prevPos.x, b.pos.x), lp(b.prevPos.y, b.pos.y) + 0.375, lp(b.prevPos.z, b.pos.z))
    // 原版：先转 180 − yaw，再绕船身晃，翻过来，再转 90
    o.root.rotation.order = 'YXZ'
    const hurt = b.hurtTime - t
    const wobble = hurt > 0 ? (Math.sin(hurt) * hurt * Math.max(b.damage - t, 0)) / 10 : 0
    o.root.rotation.set(wobble * b.hurtDir * DEG, (180 - lerpDeg(b.prevYaw, b.yaw, t)) * DEG, 0)
    o.body.rotation.y = Math.PI / 2
    if (o.lid) o.lid.visible = !b.under
    for (const i of [0, 1] as const) {
      const f = b.rowing[i] ? b.paddles[i] - (1 - t) * (Math.PI / 8) : 0
      const part = o.parts.get(i === 0 ? 'left_paddle' : 'right_paddle')!
      const mix = (a: number, c: number, k: number) => a + (c - a) * k
      const y = mix(-Math.PI / 4, Math.PI / 4, (Math.sin(-f + 1) + 1) / 2)
      part.rotation.x = mix(-Math.PI / 3, -Math.PI / 12, (Math.sin(-f) + 1) / 2)
      part.rotation.y = i === 1 ? Math.PI - y : y
    }
    return p
  }
}

/** 扔出去的三叉戟（原版 ThrownTridentRenderer）：叉尖朝着飞的方向；附魔的发一点光 */
export class TridentRenderer extends Pool<Trident, { root: THREE.Group; mat: THREE.MeshBasicMaterial }> {
  protected build(o: Trident) {
    const mat = this.material(TRIDENT_MODEL)
    const root = new THREE.Group()
    root.add(this.mobs.buildModel(TRIDENT_MODEL, mat).root)
    if (isEnchanted(o.item)) root.add(glow(this.mobs, TRIDENT_MODEL))
    return { root, mat }
  }
  protected pose(o: Trident, b: { root: THREE.Group }, t: number): THREE.Vector3 {
    const lp = (a: number, d: number) => a + (d - a) * t
    b.root.rotation.order = 'YZX'
    b.root.rotation.set(0, (lerpDeg(o.prevYaw, o.yaw, t) - 90) * DEG, (lp(o.prevPitch, o.pitch) + 90) * DEG)
    return b.root.position.set(lp(o.prevPos.x, o.pos.x), lp(o.prevPos.y, o.pos.y), lp(o.prevPos.z, o.pos.z))
  }
}

/** 附魔的光：同一个模型再叠一层淡紫色 */
const SHINE = new THREE.MeshBasicMaterial({ color: 0x8a4fd0, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
const glow = (mobs: MobRenderer, def: ModelDef): THREE.Object3D => mobs.buildModel(def, SHINE).root

// ---------------------------------------------------------------- 拿在手里

type Display = { move: [number, number, number]; turn: [number, number, number]; size?: number }
/** 物品模型里的 display（1/16 格、度）：右手、左手；举着的时候另一套 */
const THIRD: Record<string, { right: Display; left: Display }> = {
  shield: { right: { move: [10, 6, -4], turn: [0, 90, 0] }, left: { move: [10, 6, 12], turn: [0, 90, 0] } },
  shield_up: { right: { move: [3.51, 11, -2], turn: [45, 135, 0] }, left: { move: [13.51, 3, 5], turn: [45, 135, 0] } },
  trident: { right: { move: [11, 17, -2], turn: [0, 60, 0] }, left: { move: [3, 17, 12], turn: [0, 60, 0] } },
  trident_up: { right: { move: [8, -17, 9], turn: [0, 90, 180] }, left: { move: [8, -17, -7], turn: [0, 90, 180] } }
}
const FIRST: Record<string, { right: Display; left: Display }> = {
  shield: { right: { move: [-10, 2, -10], turn: [0, 180, 5], size: 1.25 }, left: { move: [10, 0, -10], turn: [0, 180, 5], size: 1.25 } },
  shield_up: { right: { move: [-15, 5, -11], turn: [0, 180, -5], size: 1.25 }, left: { move: [5, 5, -11], turn: [0, 180, -5], size: 1.25 } }
}
const translate = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z)
function displayMatrix(d: Display, left: boolean): THREE.Matrix4 {
  const s = left ? -1 : 1
  const size = d.size ?? 1
  return translate((s * d.move[0]) / 16, d.move[1] / 16, d.move[2] / 16)
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(d.turn[0] * DEG, s * d.turn[1] * DEG, s * d.turn[2] * DEG, 'XYZ')))
    .multiply(new THREE.Matrix4().makeScale(size, size, size))
    .multiply(translate(-0.5, -0.5, -0.5))
    .multiply(new THREE.Matrix4().makeScale(1, -1, -1))
}

const MODEL_OF: Record<string, [string, ModelDef]> = { 'minecraft:shield': ['shield', SHIELD_MODEL], 'minecraft:trident': ['trident', TRIDENT_MODEL] }
export const hasGearModel = (item: string | undefined): boolean => !!item && item in MODEL_OF

/** 盾牌、三叉戟是立体的：装到手臂上，返回材质（跟着受光照）和“举起来 / 放下”的开关 */
export function gearInHand(mobs: MobRenderer, arm: THREE.Object3D, st: ItemStack, left: boolean): { mat: THREE.MeshBasicMaterial; raise(up: boolean): void } {
  const [name, def] = MODEL_OF[st.item]
  const mat = new THREE.MeshBasicMaterial({ map: mobs.texture(def), vertexColors: true, alphaTest: 0.1, side: THREE.DoubleSide })
  const side = left ? 'left' : 'right'
  // 手的位置和 render.ts 的 handMatrix 一样
  const hand = new THREE.Matrix4().makeRotationX(-90 * DEG).multiply(new THREE.Matrix4().makeRotationY(180 * DEG)).multiply(translate((left ? -1 : 1) / 16, 0.125, -0.625))
  const at = new THREE.Group()
  at.matrixAutoUpdate = false
  at.add(mobs.buildModel(def, mat).root)
  if (isEnchanted(st)) at.add(glow(mobs, def))
  const raise = (up: boolean) => {
    at.matrix.copy(hand).multiply(displayMatrix(THIRD[up ? `${name}_up` : name][side], left))
    at.matrixWorldNeedsUpdate = true
  }
  raise(false)
  arm.add(at)
  return { mat, raise }
}

/** 激流：身子外面一圈转着的水 */
export class RiptideSwirl {
  readonly root = new THREE.Group()
  private readonly mat: THREE.MeshBasicMaterial
  constructor(mobs: MobRenderer) {
    this.mat = new THREE.MeshBasicMaterial({ map: mobs.texture(RIPTIDE_MODEL), transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, depthWrite: false })
    for (let i = 0; i < 2; i++) this.root.add(mobs.buildModel(RIPTIDE_MODEL, this.mat).root)
    this.root.visible = false
  }
  update(on: boolean, age: number): void {
    this.root.visible = on
    if (!on) return
    this.root.children.forEach((o, i) => {
      o.rotation.y = age * -(45 + i * 5) * DEG
      const s = 0.75 * (i + 1)
      o.scale.set(s, s, s)
      o.position.y = (-0.2 + 0.6 * i) * s
    })
  }
}

/**
 * 第一人称看得见的盾牌（原版 ItemInHandRenderer）：别的东西第一人称还没有画，盾牌例外——
 * 举没举起来看不出来的话没法用。放在镜头前面，放下、举起中间滑过去
 */
export class FirstPersonShield {
  private readonly root = new THREE.Group()
  private readonly model = new THREE.Group()
  private readonly mat: THREE.MeshBasicMaterial
  private up = 0

  constructor(
    scene: THREE.Scene,
    private readonly terrain: Terrain,
    mobs: MobRenderer
  ) {
    this.mat = new THREE.MeshBasicMaterial({ map: mobs.texture(SHIELD_MODEL), vertexColors: true, alphaTest: 0.1, side: THREE.DoubleSide, depthTest: true })
    this.model.add(mobs.buildModel(SHIELD_MODEL, this.mat).root)
    this.model.matrixAutoUpdate = false
    this.root.matrixAutoUpdate = false
    this.root.add(this.model)
    // 总在最前面（原版画手之前先清掉深度）：深度压到最近的一小段，墙、贴脸的怪物都盖不住它，自己前后还是对的
    this.root.traverse((o) => {
      o.renderOrder = 10
      o.onBeforeRender = (r) => r.getContext().depthRange(0, 0.01)
      o.onAfterRender = (r) => r.getContext().depthRange(0, 1)
    })
    scene.add(this.root)
  }

  update(c: Control, camera: THREE.PerspectiveCamera, dt: number, lightmap: Uint8Array): void {
    const main = c.held?.item === 'minecraft:shield'
    const off = !main && c.inventory.offhand?.item === 'minecraft:shield'
    this.root.visible = c.spawned && c.perspective === 0 && !c.me.bed.sleeping && !c.vitals.dead && (main || off)
    if (!this.root.visible) return
    const raised = c.using?.kind === 'block'
    this.up += Math.sign(+raised - this.up) * Math.min(Math.abs(+raised - this.up), dt * 10)
    const side = off ? 'left' : 'right'
    const at = (d: Display) => {
      const m = translate((off ? -1 : 1) * 0.56, -0.52, -0.72).multiply(displayMatrix(d, off))
      const [p, q, s] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()]
      // 模型是上下翻过来的，分解会丢掉翻转，所以只插平移
      m.decompose(p, q, s)
      return { m, p }
    }
    const [a, b] = [at(FIRST.shield[side]), at(FIRST.shield_up[side])]
    this.model.matrix.copy(this.up > 0.5 ? b.m : a.m).setPosition(a.p.lerp(b.p, this.up))
    this.model.matrixWorldNeedsUpdate = true
    this.root.matrix.compose(camera.position, camera.quaternion, new THREE.Vector3(1, 1, 1))
    this.root.matrixWorldNeedsUpdate = true
    const e = camera.position
    const l = this.terrain.lightAt(Math.floor(e.x), Math.floor(e.y), Math.floor(e.z))
    this.mat.color.setRGB(...lightColor(lightmap, l?.sky ?? 15, l?.block ?? 0))
  }
}
