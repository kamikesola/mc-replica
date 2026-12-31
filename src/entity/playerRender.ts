import * as THREE from 'three'
import { aboard, type Steering } from './vehicle'
import type { Person } from '../control/person'
import type { Realm } from '../control/realm'
import { blockOfItem, type ItemStack } from '../items/items'
import { BLOCKS } from '../terrain/blocks'
import { itemArt } from '../ui/itemArt'
import { iconKey } from '../ui/icons'
import { OFFHAND } from '../items/inventory'
import type Terrain from '../terrain'
import { ELYTRA_MODEL, PLAYER_MODEL } from './models'
import { gearInHand, hasGearModel, RiptideSwirl } from './gearRender'
import { bobArms, handMatrix, overlayMaterial, type MobRenderer } from './render'

/**
 * 玩家自己的样子（v33，原版 PlayerRenderer / PlayerModel）：第三人称看得见的那个，和背包里的人像。
 * 模型、贴图、手里的东西、盔甲都用 MobRenderer 的，这里只管搭起来和摆姿势。
 */

export interface PlayerPose {
  bodyYaw: number
  headYaw: number
  pitch: number
  walkPos: number
  walkSpeed: number
  /** 手挥到哪了 0..1 */
  attack: number
  crouching: boolean
  riding: boolean
  arms: 'empty' | 'item' | 'bow' | 'crossbow_charge' | 'crossbow_hold' | 'spear' | 'block'
  /** v38：副手拿着东西；是副手在用（举盾、举三叉戟、拉弓…） */
  off?: boolean
  offUsed?: boolean
  /** v38：激流转着 */
  spin?: boolean
  /** 上弦上到哪了 0..1 */
  charge: number
  age: number
  /** v36：翅膀的样子；趴平了多少 0..1 */
  wings?: readonly [number, number, number]
  glide?: number
}

/** 穿着什么、拿着什么 */
export interface Outfit {
  hand: ItemStack | null
  /** v38：副手 */
  off?: ItemStack | null
  armor: readonly (ItemStack | null)[]
}

export class PlayerModel {
  /** 放在脚底，转身子 */
  readonly root = new THREE.Group()
  private readonly flip = new THREE.Group()
  private parts = new Map<string, THREE.Object3D>()
  private materials: THREE.MeshBasicMaterial[] = []
  /** v36：背上的鞘翅 */
  private wings: Map<string, THREE.Object3D> | null = null
  private readonly overlay = new THREE.Vector4(1, 1, 1, 0)
  private key: string | null = null
  private hasMain = false
  /** 手里拿的方块（立体的），和它现在的亮度 */
  private held: { state: number; light: number; at: THREE.Group } | null = null

  /** v38：手里立体的东西：举起来、放下去换个摆法 */
  private raise: { right: ((up: boolean) => void) | null; left: ((up: boolean) => void) | null } = { right: null, left: null }
  private readonly swirl: RiptideSwirl

  constructor(private readonly mobs: MobRenderer) {
    this.swirl = new RiptideSwirl(mobs)
    this.root.rotation.order = 'YXZ'
    this.root.add(this.flip)
    // 原版 PlayerRenderer.scale：玩家缩到 0.9375
    this.flip.scale.set(-0.9375, -0.9375, 0.9375)
    this.flip.position.y = 1.501 * 0.9375
  }

  /** 换衣服；一样的就不动。只有盔甲、没有人（隐身的时候） */
  dress(o: Outfit, bare = false): void {
    const key = [o.hand, o.off ?? null, ...o.armor].map((s) => (s ? iconKey(s) : '')).join() + bare
    if (key === this.key) return
    this.key = key
    this.clear()
    this.hasMain = !!o.hand
    const skin = overlayMaterial(this.mobs.texture(PLAYER_MODEL), this.overlay)
    const { root, parts } = this.mobs.buildModel(PLAYER_MODEL, skin)
    this.flip.add(root)
    this.parts = parts
    this.materials.push(skin)
    skin.visible = !bare
    this.flip.add(this.swirl.root)
    this.raise = { right: null, left: null }
    if (o.off) this.hold(o.off, true)
    const state = o.hand && heldBlock(o.hand.item)
    if (o.hand && hasGearModel(o.hand.item)) this.hold(o.hand, false)
    else if (state) {
      const at = new THREE.Group()
      at.matrixAutoUpdate = false
      at.matrix.copy(handMatrix('block', false, false)).multiply(new THREE.Matrix4().makeTranslation(-0.5, -0.5, -0.5))
      parts.get('right_arm')!.add(at)
      this.held = { state, light: -1, at }
    } else if (o.hand) this.materials.push(this.mobs.inHand(parts.get('right_arm')!, o.hand, o.hand.item === 'minecraft:crossbow' ? 'crossbow' : HANDHELD.test(o.hand.item) ? 'handheld' : 'item', false))
    this.materials.push(...this.mobs.wear(parts, o.armor, this.overlay))
    // v36：鞘翅（原版 WingsLayer：在背后 2 像素）
    if (o.armor[2]?.item === 'minecraft:elytra') {
      const mat = overlayMaterial(this.mobs.texture(ELYTRA_MODEL), this.overlay)
      const w = this.mobs.buildModel(ELYTRA_MODEL, mat)
      w.root.position.z = 2 / 16
      parts.get('body')!.add(w.root)
      this.materials.push(mat)
      this.wings = w.parts
    }
  }

  /** 副手的东西、立体的东西（盾牌、三叉戟）；副手拿方块也画成一张图，和原版不一样 */
  private hold(st: ItemStack, left: boolean): void {
    const arm = this.parts.get(left ? 'left_arm' : 'right_arm')!
    if (!hasGearModel(st.item)) return void this.materials.push(this.mobs.inHand(arm, st, HANDHELD.test(st.item) ? 'handheld' : 'item', left))
    const g = gearInHand(this.mobs, arm, st, left)
    this.materials.push(g.mat)
    this.raise[left ? 'left' : 'right'] = g.raise
  }

  private clear(): void {
    this.swirl.root.removeFromParent()
    this.flip.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
    this.flip.clear()
    for (const m of this.materials) m.dispose()
    this.materials = []
    this.held = null
    this.wings = null
  }
  dispose(): void {
    this.clear()
    this.root.removeFromParent()
  }

  /** r、g、b：光照贴图里查出来的颜色；sky、block：手里的方块自己会查 */
  light(r: number, g: number, b: number, sky: number, block: number): void {
    for (const m of this.materials) m.color.setRGB(r, g, b)
    const h = this.held
    const key = sky * 16 + block
    if (!h || h.light === key) return
    h.light = key
    for (const o of h.at.children) (o as THREE.Mesh).geometry.dispose()
    h.at.clear()
    h.at.add(this.mobs.terrain.blockMesh(h.state, sky, block))
  }
  hurt(on: boolean): void {
    if (on) this.overlay.set(1, 0, 0, 0.3)
    else this.overlay.set(1, 1, 1, 0)
  }

  hand(): THREE.Vector3 {
    this.root.updateMatrixWorld(true)
    return this.parts.get('right_arm')!.localToWorld(new THREE.Vector3(-1 / 16, 10 / 16, 0))
  }

  /** 摆姿势（原版 HumanoidModel.setupAnim） */
  pose(p: PlayerPose): void {
    const parts = this.parts
    for (const part of parts.values()) {
      const r = part.userData.rest as number[]
      part.position.set(r[0], r[1], r[2])
      part.rotation.set(r[3], r[4], r[5])
    }
    this.root.rotation.y = ((180 - p.bodyYaw) * Math.PI) / 180
    // v36：滑翔的时候身子趴平，跟着看的方向抬起、低下（原版 PlayerRenderer.setupRotations：转 −90° − 低头的角度）
    const flat = p.glide ?? 0
    this.root.rotation.x = (flat * (-90 - p.pitch) * Math.PI) / 180
    const get = (n: string) => parts.get(n)!
    const [head, body, ra, la, rl, ll] = ['head', 'body', 'right_arm', 'left_arm', 'right_leg', 'left_leg'].map(get)
    head.rotation.set((p.pitch * Math.PI) / 180, ((p.headYaw - p.bodyYaw) * Math.PI) / 180, 0)
    if (flat > 0) head.rotation.x = -Math.PI / 4
    // v38：激流：趴平，绕着身子转（原版每 tick 75°）
    this.flip.rotation.y = p.spin ? (p.age * -75 * Math.PI) / 180 : 0
    this.swirl.update(!!p.spin, p.age)
    if (this.wings) {
      const [x, y, z] = p.wings ?? [Math.PI / 12, 0, -Math.PI / 12]
      const [l, r] = [this.wings.get('left_wing')!, this.wings.get('right_wing')!]
      l.rotation.set(x, y, z)
      r.rotation.set(x, -y, -z)
      l.position.y = r.position.y = p.crouching ? 3 / 16 : 0
    }
    const phase = p.walkPos * 0.6662
    ra.rotation.x = Math.cos(phase + Math.PI) * p.walkSpeed
    la.rotation.x = Math.cos(phase) * p.walkSpeed
    rl.rotation.set(Math.cos(phase) * 1.4 * p.walkSpeed, 0.005, 0.005)
    ll.rotation.set(Math.cos(phase + Math.PI) * 1.4 * p.walkSpeed, -0.005, -0.005)
    if (p.riding) {
      ra.rotation.x -= Math.PI / 5
      la.rotation.x -= Math.PI / 5
      rl.rotation.set(-1.4137167, Math.PI / 10, 0.07853982)
      ll.rotation.set(-1.4137167, -Math.PI / 10, -0.07853982)
    }
    if (p.arms === 'item') ra.rotation.x = ra.rotation.x * 0.5 - Math.PI / 10
    else if (p.arms === 'bow') {
      ra.rotation.set(-Math.PI / 2 + head.rotation.x, -0.1 + head.rotation.y, 0)
      la.rotation.set(-Math.PI / 2 + head.rotation.x, 0.5 + head.rotation.y, 0)
    } else if (p.arms === 'crossbow_hold') {
      ra.rotation.set(-Math.PI / 2 + head.rotation.x + 0.1, -0.3 + head.rotation.y, 0)
      la.rotation.set(-1.5 + head.rotation.x, 0.6 + head.rotation.y, 0)
    } else if (p.arms === 'spear' || p.arms === 'block') {
      // v38：举三叉戟、举盾（原版 HumanoidModel 的 THROW_SPEAR、BLOCK）：用哪只手就抬哪只
      const arm = p.offUsed ? la : ra
      if (p.arms === 'spear') arm.rotation.set(arm.rotation.x * 0.5 - Math.PI, 0, 0)
      else {
        const s = p.offUsed ? 1 : -1
        arm.rotation.x = arm.rotation.x * 0.5 - 0.9424779 + Math.min(Math.max(head.rotation.x, -1.3962634), 0.43633232)
        arm.rotation.y = s * (Math.PI / 6) + Math.min(Math.max(head.rotation.y, -Math.PI / 6), Math.PI / 6)
      }
    } else if (p.arms === 'crossbow_charge') {
      ra.rotation.set(-0.97079635, -0.8, 0)
      la.rotation.set(-0.97079635 + (-Math.PI / 2 + 0.97079635) * p.charge, 0.4 + 0.45 * p.charge, 0)
    }
    // 副手拿着东西，那只手也稍微抬一点
    if (p.off && !(p.offUsed && (p.arms === 'spear' || p.arms === 'block')) && (p.arms === 'item' || p.arms === 'empty' || p.arms === 'spear' || p.arms === 'block')) la.rotation.x = la.rotation.x * 0.5 - Math.PI / 10
    if (p.offUsed && p.arms !== 'empty' && this.hasMain) ra.rotation.x = ra.rotation.x * 0.5 - Math.PI / 10
    const up = p.arms === 'spear' || p.arms === 'block'
    this.raise.right?.(up && !p.offUsed)
    this.raise.left?.(up && !!p.offUsed)
    if (p.attack > 0) {
      // 挥手（原版 setupAttackAnimation）：身子跟着拧一下
      const twist = Math.sin(Math.sqrt(p.attack) * Math.PI * 2) * 0.2
      body.rotation.y = twist
      const px = 5 / 16
      ra.position.z = Math.sin(twist) * px
      ra.position.x = -Math.cos(twist) * px
      la.position.z = -Math.sin(twist) * px
      la.position.x = Math.cos(twist) * px
      ra.rotation.y += twist
      la.rotation.y += twist
      la.rotation.x += twist
      const f = Math.sin((1 - (1 - p.attack) ** 4) * Math.PI)
      const f1 = Math.sin(p.attack * Math.PI) * -(head.rotation.x - 0.7) * 0.75
      ra.rotation.x -= f * 1.2 + f1
      ra.rotation.y += twist * 2
      ra.rotation.z += Math.sin(p.attack * Math.PI) * -0.4
    }
    if (p.crouching) {
      body.rotation.x = 0.5
      ra.rotation.x += 0.4
      la.rotation.x += 0.4
      rl.position.z += 4 / 16
      ll.position.z += 4 / 16
      head.position.y += 4.2 / 16
      for (const o of [body, ra, la]) o.position.y += 3.2 / 16
    }
    if (p.arms === 'empty' || p.arms === 'item') bobArms(ra, la, p.age)
  }
}

/** 竖着拿的（原版 item/handheld 模型）：工具、武器、棍子 */
const HANDHELD = /_(sword|pickaxe|axe|shovel|hoe)$|:(stick|blaze_rod|bone|bamboo|fishing_rod|mace)$/

/** 拿在手里是立体的方块；火把、门、栏杆、花这些和原版一样是一张图（返回 0） */
const FLAT = /(lantern|torch|chain|_bars|pane|hopper|brewing_stand|cauldron|lever|redstone_wire|repeater|comparator|cake|_door|sign|petals|lily_pad|candle|campfire|bell|_egg|frogspawn)$/
function heldBlock(item: string): number {
  const b = blockOfItem(item)
  if (!b || FLAT.test(item) || !['cube', 'slab', 'boxes'].includes(BLOCKS[b]?.shape) || (!item.endsWith('_carpet') && itemArt(item.replace('minecraft:', '')))) return 0
  return b // 方块编号就是它默认状态的编号
}

/** 拿着东西时手怎么放 */
export function armsOf(c: Pick<Person, 'using' | 'inventory' | 'held'>): Pick<PlayerPose, 'arms' | 'charge' | 'off' | 'offUsed'> {
  const u = c.using
  if (u?.kind === 'block' || u?.kind === 'trident') return { arms: u.kind === 'block' ? 'block' : 'spear', charge: 0, off: !!c.inventory.offhand, offUsed: u.slot === OFFHAND }
  if (u?.kind === 'bow') return { arms: 'bow', charge: 0 }
  if (u?.kind === 'crossbow') return { arms: 'crossbow_charge', charge: Math.min(1, (u.ticks ?? 0) / u.total) }
  if (c.held?.charged) return { arms: 'crossbow_hold', charge: 1 }
  return { arms: c.held ? 'item' : 'empty', charge: 0, off: !!c.inventory.offhand }
}

/** 名牌离头顶多高、多远以外不画（原版 EntityRenderer.renderNameTag：0.5 格、64 格） */
const [TAG_ABOVE, TAG_FAR] = [0.5, 64]
/** 名牌一个像素多大（格） */
const TAG_PIXEL = 0.025 / 2

/** 头顶上的名字（v42）：一直正对着镜头 */
class NameTag {
  readonly sprite: THREE.Sprite
  private readonly texture: THREE.CanvasTexture

  constructor(text: string) {
    const canvas = document.createElement('canvas')
    const c = canvas.getContext('2d')!
    const font = '18px sans-serif'
    c.font = font
    canvas.width = Math.ceil(c.measureText(text).width) + 8
    canvas.height = 24
    c.font = font
    c.fillStyle = 'rgba(0, 0, 0, 0.35)'
    c.fillRect(0, 0, canvas.width, canvas.height)
    c.fillStyle = '#fff'
    c.textBaseline = 'middle'
    c.fillText(text, 4, 13)
    this.texture = new THREE.CanvasTexture(canvas)
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false }))
    this.sprite.scale.set(canvas.width * TAG_PIXEL, canvas.height * TAG_PIXEL, 1)
  }
  dispose(): void {
    this.texture.dispose()
    this.sprite.material.dispose()
  }
}

/** 世界里的每一个人（v42，以前只画自己）：自己在第一人称里不画，也没有名牌 */
export class PeopleRenderer {
  private readonly shown = new Map<Person, { model: PlayerModel; tag: NameTag }>()
  constructor(
    private readonly scene: THREE.Scene,
    private readonly terrain: Terrain,
    private readonly mobs: MobRenderer
  ) {}

  /** 右手在哪（鱼线从这里出去）；第一人称的自己是 null */
  hand(p: Person): THREE.Vector3 | null {
    const m = this.shown.get(p)?.model
    return m?.root.visible ? m.hand() : null
  }

  /** self：看得见自己（第三人称） */
  /** own：自己走到两刻之间的哪了（做客的时候和别的东西不一样，v46） */
  update(realm: Realm, self: boolean, camera: THREE.Camera, t: number, lightmap: Uint8Array, own = t, steering: Steering | null = null): void {
    const { people, leader } = realm
    for (const [p, { model, tag }] of this.shown) {
      if (people.includes(p)) continue
      this.scene.remove(model.root, tag.sprite)
      model.dispose()
      tag.dispose()
      this.shown.delete(p)
    }
    for (const p of people) {
      const mine = p === leader
      let s = this.shown.get(p)
      if (!s) {
        s = { model: new PlayerModel(this.mobs), tag: new NameTag(p.name) }
        this.scene.add(s.model.root, s.tag.sprite)
        this.shown.set(p, s)
      }
      const { model, tag } = s
      model.root.visible = p.spawned && (!mine || (self && !p.bed.sleeping))
      tag.sprite.visible = false
      if (!model.root.visible) continue
      const on = aboard(steering, p.vehicles)
      this.draw(p, model, mine || on ? own : t, lightmap)
      if (on) model.root.position.add(steering.shift as THREE.Vector3)
      if (mine || p.vitals.dead || p.sneaking || p.vitals.effects.has('invisibility')) continue
      const { x, y, z } = model.root.position
      tag.sprite.position.set(x, y + (p.bed.sleeping ? 0.4 : p.player.body.height) + TAG_ABOVE, z)
      tag.sprite.visible = tag.sprite.position.distanceTo(camera.position) < TAG_FAR
    }
  }

  private draw(c: Person, m: PlayerModel, t: number, lightmap: Uint8Array): void {
    const f = c.figure
    const p = c.player
    const lerp = (a: number, b: number) => a + (b - a) * t
    m.dress({ hand: c.held, off: c.inventory.offhand, armor: c.inventory.armor }, c.vitals.effects.has('invisibility'))
    const [x, y, z] = [lerp(p.prevPos.x, p.pos.x), lerp(p.prevPos.y, p.pos.y), lerp(p.prevPos.z, p.pos.z)]
    const crouching = p.pose === 'crouching'
    m.root.position.set(x, y - (crouching ? 0.125 * 0.9375 : 0), z) // 原版 getRenderOffset
    m.pose({
      bodyYaw: lerp(f.prevBodyYaw, f.bodyYaw),
      headYaw: lerp(f.prevHeadYaw, f.headYaw),
      pitch: lerp(f.prevPitch, f.pitch),
      walkPos: f.walkPos - f.walkSpeed * (1 - t),
      // v36：滑翔的时候越快手脚越不动（原版 HumanoidRenderState.speedValue）
      walkSpeed: Math.min(1, lerp(f.prevWalkSpeed, f.walkSpeed)) / (f.glide > 4 ? Math.max(1, ((p.velocity.x ** 2 + p.velocity.y ** 2 + p.velocity.z ** 2) / 0.2) ** 3) : 1),
      attack: lerp(f.prevAttack, f.attack < f.prevAttack ? 1 : f.attack) % 1,
      crouching,
      riding: p.riding,
      age: f.ticks + t,
      wings: [0, 1, 2].map((i) => lerp(f.prevWings[i], f.wings[i])) as [number, number, number],
      glide: p.spinTicks > 0 ? 1 : f.glide ? Math.min(1, (f.glide + t) ** 2 / 100) : 0,
      spin: p.spinTicks > 0,
      ...armsOf(c)
    })
    // 死了往边上倒；睡着了平躺在床上，头朝床头（自己睡觉的时候看不见自己）
    m.root.rotation.z = c.vitals.dead ? Math.PI / 2 : 0
    m.root.rotation.x = 0
    if (c.bed.sleeping) {
      const [dx, dz] = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }[c.bed.sleeping.facing]
      m.root.rotation.set(Math.PI / 2, Math.atan2(-dx, -dz) + Math.PI, 0)
      m.root.position.set(x - dx * LYING, y + 0.1, z - dz * LYING)
    }
    m.hurt(c.vitals.hurtTime > 0 || c.vitals.dead)
    const l = this.terrain.lightAt(Math.floor(x), Math.floor(y + p.body.eye), Math.floor(z))
    const [sky, block] = [l?.sky ?? 15, l?.block ?? 0]
    const i = (sky * 16 + block) * 3
    m.light(lightmap[i] / 255, lightmap[i + 1] / 255, lightmap[i + 2] / 255, sky, block)
  }
}
/** 躺着的时候脚离床头那一格的中间多远（身高 1.8 × 0.9375，头枕在床头） */
const LYING = 1.3

/**
 * 背包、锻造台里的人像（原版 InventoryScreen.renderEntityInInventoryFollowsMouse）：看着鼠标。
 * 有自己的一小块画布和渲染器，打开界面才画。浏览器不给第二个 WebGL 的话就没有人像，别的照常
 */
export class Doll {
  readonly canvas = document.createElement('canvas')
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera: THREE.OrthographicCamera
  private readonly model: PlayerModel
  private age = 0
  mouse = { x: 0, y: 0 }

  constructor(mobs: MobRenderer, readonly width = 104, readonly height = 148) {
    this.canvas.className = 'doll'
    this.mouse = { x: innerWidth / 2, y: innerHeight / 2 }
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: false })
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    this.renderer.setSize(width, height)
    const h = 2.3
    this.camera = new THREE.OrthographicCamera((-h * width) / height / 2, (h * width) / height / 2, h / 2, -h / 2, -5, 5)
    this.camera.position.set(0, 0.98, 0)
    this.model = new PlayerModel(mobs)
    this.scene.add(this.model.root)
  }

  draw(o: Outfit, dt: number): void {
    this.age += dt * 20
    const r = this.canvas.getBoundingClientRect()
    const f = Math.atan((r.left + r.width / 2 - this.mouse.x) / 80)
    const g = Math.atan((r.top + r.height * 0.25 - this.mouse.y) / 80)
    this.model.dress(o)
    this.model.pose({ bodyYaw: f * 20, headYaw: f * 40, pitch: -g * 20, walkPos: 0, walkSpeed: 0, attack: 0, crouching: false, riding: false, arms: o.hand ? 'item' : 'empty', off: !!o.off, charge: 0, age: this.age })
    this.model.light(1, 1, 1, 15, 15)
    this.renderer.render(this.scene, this.camera)
  }
}
