import { sound, within } from '../sound/bus'
import type { Steering } from '../entity/vehicle'
import * as THREE from 'three'
import { clipBlocks } from '../entity/clip'
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js'
import Player, { PHYSICS } from '../player'
import type Terrain from '../terrain'
import { HOTBAR } from '../terrain/blocks'
import { itemOfBlock } from '../items/items'
import { bowFov } from '../items/bow'
import type { Sight } from '../sky'
import type { Facing } from '../player/bed'
import { Realm } from './realm'
import type { Worlds } from './worlds'
import { Person, type Intent } from './person'
import { PLAYER_ID } from './me'
import { outline } from './aim'

/** 原版默认视野 70°（竖直方向） */
const BASE_FOV = 70

/**
 * Control：键盘鼠标输入 → 玩家移动、挖方块、放方块（对应原项目的 Control 类）。
 *
 * 按键：
 *   WASD 移动 · 空格 跳 / 游泳上浮 / 飞行上升 · Shift 潜行 / 飞行下降
 *   双击 W 或按住 R 疾跑 · 双击空格切换飞行 · F 主手副手对换（v38）
 *   左键 挖 · 右键 放 · 数字键 / 滚轮 选方块
 *
 * v2：物理改成和原版一样的固定步长——每秒 20 个 tick，每个 tick 跑一遍 movement.ts。
 * 屏幕每秒刷新 60 次甚至更多，两个 tick 之间的画面用插值补出来：
 *
 *   帧时间累加到 acc 里，满 0.05 秒就跑一个 tick
 *   画面位置 = lerp(上一个 tick 的位置, 这个 tick 的位置, acc / 0.05)
 *
 * 这样物理结果和帧率无关（30 帧和 144 帧跳得一样高），画面也不会一顿一顿的。
 *
 * 位置约定：player.pos 是脚底中心，相机在脚底 + 眼高。
 *
 * v42：这里只剩下键盘、鼠标、相机。世界在 realm.ts，人在 person.ts，每样东西自己的规则在自己的文件里。
 * 界面和画面照旧写 control.vitals、control.entities：FROM_ME、FROM_REALM 里列着的名字会转到现在操作的人、世界身上
 */
class Control {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  control: PointerLockControls
  /** v33：F5：0 第一人称，1 从背后看，2 从前面看 */
  perspective: 0 | 1 | 2 = 0
  /** 视角摇晃（原版“视角摇晃”选项，默认开） */
  bobbing = true

  /** 还没跑掉的时间（秒），满 1 tick 就跑一次 */
  private acc = 0
  /** 两个 tick 之间走到哪儿了（0..1），画面插值用（v6：时间也按它插值，太阳动得平滑） */
  get partialTick(): number {
    return this.realm.visit?.late ? 1 : this.selfPartial
  }
  /** 自己走到哪儿了：做客的时候主人的话没到，别的东西停着，自己照样走（v46） */
  get selfPartial(): number {
    return this.acc / PHYSICS.TICK
  }
  /** 做客的时候自己开着的船、骑着的马（v48）：画的时候跟着自己的眼睛走，不跟主人的钟 */
  get steering(): Steering | null {
    const { visit } = this.realm
    const on = this.me.vehicles.driving
    return visit?.shift && on ? { on, t: this.selfPartial, shift: visit.shift(this.selfPartial) } : null
  }
  /** 视野倍数：疾跑 1.15、飞行 1.1，每 tick 走一半（原版 GameRenderer.tickFov） */
  private fovMod = 1
  private prevFovMod = 1

  private keys = new Set<string>()
  private lastTap: Record<string, number> = {}
  private sprintByDoubleTap = false
  private leftDown = false
  private rightDown = false

  /** 世界；没有键盘也能跑（control/realm.ts） */
  readonly worlds: Worlds
  /** 屏幕上的这个世界（v47）：自己去了别的维度，它就跟着换 */
  get realm(): Realm {
    return this.worlds.shown
  }
  /** 看得见的地：准星的框画在上面 */
  private get view(): Terrain {
    return this.realm.terrain as Terrain
  }
  /** 现在操作的这个人（control/person.ts）；/player <名字> be 可以换成别人 */
  get me(): Person {
    return this.realm.leader
  }

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, player: Player, terrain: Terrain) {
    this.scene = scene
    this.camera = camera
    this.worlds = new Realm(terrain).worlds
    const me = this.realm.join(new Person(this.realm, PLAYER_ID, '玩家', player))
    me.input = this.pressed
    me.desk.attach()
    this.worlds.onSeat = (from, to) => this.moveTo(from, to)
    this.control = new PointerLockControls(me.head as unknown as THREE.Camera, document.body)
    this.initKeyboard()
    this.initMouse()
    // 创造模式的默认物品栏：v1 起的那 9 种方块
    HOTBAR.forEach((b, i) => {
      const item = itemOfBlock(b)
      if (item) me.inventory.slots[i] = { item, count: 1 }
    })
  }

  /** 换一个人操作：键盘、鼠标、弹出来的界面都跟过去 */
  private moveTo(from: Person, to: Person): void {
    to.input = this.pressed
    this.control.object = to.head as unknown as THREE.Camera
    for (const k of ['onDeath', 'onMessage', 'onSleep'] as const) [to[k] as unknown, from[k]] = [from[k], null]
    from.desk.detach()
    to.desk.attach()
  }

  /** 键盘鼠标现在按着什么 → 人想干什么 */
  private readonly pressed: Intent = ((c: Control): Intent => {
    const axis = (a: string, b: string) => (c.keys.has(a) ? 1 : 0) - (c.keys.has(b) ? 1 : 0)
    return {
      get forward() {
        return axis('KeyW', 'KeyS')
      },
      get left() {
        return axis('KeyA', 'KeyD')
      },
      get jump() {
        return c.keys.has('Space')
      },
      get sneak() {
        return c.keys.has('ShiftLeft') || c.keys.has('ShiftRight')
      },
      get sprint() {
        return c.keys.has('KeyR') || c.sprintByDoubleTap
      },
      get dig() {
        return c.leftDown && c.control.isLocked
      },
      get use() {
        return c.rightDown && c.control.isLocked
      }
    }
  })(this)


  // ---------------------------------------------------------------- 输入

  initKeyboard = () => {
    document.addEventListener('keydown', (e) => {
      if (!this.control.isLocked) return
      if (e.code === 'F3' || e.code === 'F5' || e.code === 'Tab') e.preventDefault()
      if (e.repeat) return
      if (e.code === 'F5') this.perspective = ((this.perspective + 1) % 3) as 0 | 1 | 2 // v33
      this.keys.add(e.code)
      const now = performance.now()
      // 原版双击判定是 7 tick = 0.35 秒
      const doubleTap = now - (this.lastTap[e.code] ?? 0) < 350
      this.lastTap[e.code] = now

      if (e.code === 'KeyW' && doubleTap) this.sprintByDoubleTap = true
      if (e.code === 'Space' && doubleTap) this.me.toggleFly()
      if (e.code === 'KeyF' && !this.me.bed.sleeping && !this.me.vitals.dead) this.me.hands.swap() // v38：和原版一样，F 是换手
      if (e.code === 'KeyQ') this.me.dropHeld(e.ctrlKey)
      if (e.code.startsWith('Digit')) {
        const n = Number(e.code.slice(5))
        if (n >= 1 && n <= 9) this.me.slot = n - 1
      }
    })
    document.addEventListener('keyup', (e) => {
      this.keys.delete(e.code)
      if (e.code === 'KeyW') this.sprintByDoubleTap = false
    })
    // 失去焦点时清空按键，防止切回来后人物一直往前走
    window.addEventListener('blur', () => this.keys.clear())
    this.control.addEventListener('unlock', () => this.keys.clear())
  }

  initMouse = () => {
    document.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.leftDown = true
      if (e.button === 2) this.rightDown = true
      if (!this.control.isLocked) return
      const { me } = this
      if (e.button === 0) me.leftClick()
      if (e.button === 2) me.rightTap()
      if (e.button === 1 && !me.vitals.dead && !me.bed.sleeping && me.aim.target) me.pickBlock()
    })
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.leftDown = false
      if (e.button === 2) this.rightDown = false
    })
    document.addEventListener('contextmenu', (e) => e.preventDefault())
    document.addEventListener(
      'wheel',
      (e) => {
        if (!this.control.isLocked) return
        this.me.slot = (this.me.slot + (e.deltaY > 0 ? 1 : -1) + 9) % 9
      },
      { passive: true }
    )
  }

  // ---------------------------------------------------------------- 每帧

  update = (dt: number) => {
    const { me, worlds, realm } = this
    if (!me.spawned) {
      me.spawned = me.trySpawn()
      // v47：自己还在路上，别人那边照走
      if (realm.visit || !worlds.busyWithout(me)) return this.render(1)
    }
    // 卡顿太久（切到别的标签页再回来）就不补了，最多补 5 个 tick
    this.acc = Math.min(this.acc + dt, PHYSICS.TICK * 5)
    while (this.acc >= PHYSICS.TICK) {
      this.acc -= PHYSICS.TICK
      if (!worlds.tick()) {
        // v43：做客，那边的下一刻还没到：停在这一刻的末尾等着，不往回跳
        this.acc = PHYSICS.TICK * (1 - 1e-9)
        break
      }
      this.tick()
      worlds.depart()
      if (!this.me.spawned && (realm.visit || !worlds.busyWithout(this.me))) return this.render(1) // 走了、或者重生去了
    }
    if (!this.me.spawned) {
      this.view.highlight.hide()
      return this.render(1)
    }
    me.vehicles.frame(dt)
    this.render(this.selfPartial)
    me.aim.update(this.selfPartial)
    const { target } = me.aim
    if (target) this.view.highlight.show(target.x, target.y, target.z, outline(me.terrain.getBlock(target.x, target.y, target.z) ?? 0))
    else this.view.highlight.hide()
  }

  /** 世界动完一个 tick 以后，只和画面有关的：视野、反胃 */
  private tick() {
    const { me } = this
    const p = me.player
    if (!p.sprinting) this.sprintByDoubleTap = false // 撞墙停下后，要重新双击才能再跑
    // 视野：飞行 ×1.1；移动速度属性 / 0.1 → (h + 1) / 2，疾跑时 (1.3 + 1) / 2 = 1.15
    let fov = p.flying ? 1.1 : 1
    fov *= (p.speedAttribute / PHYSICS.WALK_SPEED + 1) / 2
    // v12：拉弓时视野变窄（原版 getFieldOfViewModifier：1 - min(拉的 tick / 20, 1)² × 0.15）
    if (me.using?.kind === 'bow') fov *= bowFov(me.using.ticks!)
    const sick = me.vitals.effects.get('nausea')
    this.prevSpin = this.spin
    if (me.portal.inside && this.spin === 0) sound('block.portal.trigger', p.pos, 0.25, within(0.8, 0.4), 'ambient', true) // v37
    // v28：站在传送门里也会，还更快（原版 LocalPlayer.handleConfusionTransitionEffect）
    this.spin = Math.min(1, Math.max(0, this.spin + (me.portal.inside ? 0.0125 : sick && (sick.duration === -1 || sick.duration > 60) ? 0.0066666667 : -0.05)))
    this.prevFovMod = this.fovMod
    this.fovMod += (fov - this.fovMod) * 0.5
  }

  /** 眼睛怎么样（v26，sky 用）：夜视快没了会一闪一闪（原版 getNightVisionScale）；失明、黑暗 */
  get sight(): Sight {
    const fx = this.me.vitals.effects
    if (!fx.size) return NO_SIGHT
    const nv = fx.get('night_vision')
    const left = nv ? (nv.duration === -1 ? Infinity : nv.duration - this.partialTick) : 0
    const nightVision = !nv ? (fx.has('conduit_power') && this.me.player.underWater ? 1 : 0) : left > 200 ? 1 : 0.7 + Math.sin(left * Math.PI * 0.2) * 0.3
    const b = fx.get('blindness') ?? fx.get('darkness')
    if (!b) return { nightVision, blind: null }
    const near = fx.has('blindness')
    return { nightVision, blind: { distance: near ? 5 : 15, factor: b.duration === -1 ? 1 : Math.min(1, b.duration / 20), start: near ? 0.25 : 0.75 } }
  }

  /** 反胃：画面扭来扭去（v26，原版 spinningEffectIntensity：慢慢变强，快结束时很快变弱） */
  private spin = 0
  private prevSpin = 0
  /** 传送门的紫色盖住多少屏幕（v28，原版 Gui.renderPortalOverlay）；反胃的时候不盖 */
  get portalVeil(): number {
    const f = this.prevSpin + (this.spin - this.prevSpin) * this.partialTick
    if (f <= 0 || this.me.vitals.effects.has('nausea')) return 0
    return f < 1 ? f ** 4 * 0.8 + 0.2 : 1
  }
  private spun = false

  /** 把插值后的位置、朝向、摇晃、视野放到相机上。t = 0..1，表示在两个 tick 之间的位置 */
  private render(t: number) {
    const p = this.me.player
    const lerp = (a: number, b: number) => a + (b - a) * t
    const eye = lerp(this.me.prevEye, this.me.eye)
    this.camera.position.set(lerp(p.prevPos.x, p.pos.x), lerp(p.prevPos.y, p.pos.y) + eye, lerp(p.prevPos.z, p.pos.z))
    // v46：和主人说的差了一点：画面慢慢挪过去，不一下子跳
    const off = this.realm.visit?.shift?.(t)
    if (off) this.camera.position.add(off as THREE.Vector3)
    this.camera.quaternion.copy(this.me.head.quaternion)
    // v13：躺在床上（原版 Camera.setup）：朝着床脚的方向平视（床的朝向 − 180°），再往上抬 0.3
    if (this.me.bed.sleeping) {
      const y = (180 - (FACING_YROT[this.me.bed.sleeping.facing] - 180)) * (Math.PI / 180)
      this.camera.quaternion.setFromEuler(new THREE.Euler(0, y, 0, 'YXZ'))
      this.camera.position.y += 0.3
      return
    }

    // v33：第三人称（原版 Camera.setup）：往后退 4 格，撞着墙就停；从前面看是转过身来
    if (this.perspective && !this.me.bed.sleeping) {
      if (this.perspective === 2) this.camera.quaternion.setFromEuler(new THREE.Euler(-this.me.head.rotation.x, this.me.head.rotation.y + Math.PI, 0, 'YXZ'))
      this.camera.position.addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion), this.cameraRoom())
    }

    // 视角摇晃（原版 GameRenderer.bobView）：随走过的距离左右晃、上下颠，幅度是 bob
    if (this.bobbing) {
      const g = p.walkDist - p.prevWalkDist
      const h = -(p.walkDist + g * t) * Math.PI
      const i = lerp(p.prevBob, p.bob)
      const deg = Math.PI / 180
      this.camera.rotateX(-Math.abs(Math.cos(h - 0.2) * i) * 5 * deg)
      this.camera.rotateZ(-Math.sin(h) * i * 3 * deg)
      this.camera.translateX(-Math.sin(h) * i * 0.5)
      this.camera.translateY(Math.abs(Math.cos(h) * i))
    }

    // v10.4：受伤时镜头歪一下（原版 GameRenderer.bobHurt：f = sin(((受伤动画 - t) / 10)⁴ × π)，绕视线转 -14° × f）
    const ht = this.me.vitals.hurtTime
    if (ht > 0 && !this.me.vitals.dead) {
      const g = Math.max(0, ht - t) / 10
      this.camera.rotateZ((-Math.sin(g * g * g * g * Math.PI) * 14 * Math.PI) / 180)
    }
    // 死了：镜头往一边倒（原版死亡时整个人倒下）
    if (this.me.vitals.dead) this.camera.rotateZ((-80 * Math.PI) / 180)

    // 视野：疾跑时变宽；眼睛在水下时变窄（原版 ×6/7）
    let fov = BASE_FOV * lerp(this.prevFovMod, this.fovMod)
    if (p.underWater) fov *= 6 / 7
    const spin = lerp(this.prevSpin, this.spin)
    if (Math.abs(this.camera.fov - fov) > 1e-3 || spin > 0 || this.spun) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
      this.spun = spin > 0
      if (spin > 0) {
        // 原版 GameRenderer.renderLevel：绕斜着的轴转过去、横着压扁一点、再转回来
        const g = 5 / (spin * spin + 5) - spin * 0.04
        const axis = new THREE.Vector3(0, Math.SQRT1_2, Math.SQRT1_2)
        const a = ((this.me.vitals.tickCount + t) * (this.me.vitals.effects.has('nausea') ? 7 : 20) * Math.PI) / 180
        this.camera.projectionMatrix
          .multiply(new THREE.Matrix4().makeRotationAxis(axis, a))
          .multiply(new THREE.Matrix4().makeScale(1 / (g * g), 1, 1))
          .multiply(new THREE.Matrix4().makeRotationAxis(axis, -a))
        this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert()
      }
    }
  }

  /** 镜头能退多远（原版 Camera.getMaxZoom）：镜头四周 0.1 格的八个角都不能进墙里 */
  private cameraRoom(): number {
    const from = this.camera.position
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion)
    let room = 4
    for (let i = 0; i < 8; i++) {
      const [x, y, z] = [0, 1, 2].map((b) => ((i >> b) & 1 ? 0.1 : -0.1))
      const a = { x: from.x + x, y: from.y + y, z: from.z + z }
      const hit = clipBlocks(this.realm.world.shape, a, { x: a.x + back.x * room, y: a.y + back.y * room, z: a.z + back.z * room })
      if (hit) room = Math.min(room, Math.hypot(hit.x - from.x, hit.y - from.y, hit.z - from.z))
    }
    return room
  }

  // ---------------------------------------------------------------- 打动物（v11）

  /** 攻击冷却的进度 0..1（原版 getAttackStrengthScale(0.5)；HUD 准星下面的小条用） */
  get attackStrength(): number {
    return this.me.melee.strength
  }

  /** 面朝方向（F3 用），和原版一样用 东南西北 */
  get facing(): string {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.me.head.quaternion)
    if (Math.abs(dir.x) > Math.abs(dir.z)) return dir.x > 0 ? 'east (+X)' : 'west (-X)'
    return dir.z > 0 ? 'south (+Z)' : 'north (-Z)'
  }
}

/** control.X 其实是 control.me.X */
const FROM_ME = ['player', 'head', 'spawned', 'slot', 'mode', 'inventory', 'cursor', 'vitals', 'xp', 'enchantSeed', 'melee', 'archery', 'angler', 'vehicles', 'animals', 'village', 'guard', 'spear', 'hands', 'using', 'held', 'figure', 'eye', 'medium', 'setMode', 'feet', 'teleport', 'yaw', 'eyePosition', 'throwStack', 'cooldowns', 'enderChest', 'respawn', 'resume', 'saveState', 'smithed', 'equipment', 'onDeath', 'onMessage', 'onSleep'] as const
/** control.X 其实是 control.realm.X */
const FROM_REALM = ['terrain', 'drops', 'entities', 'dragons', 'projectiles', 'flight', 'frames', 'bosses', 'beacons', 'scripts', 'difficulty', 'skyDarken', 'spawnCenter', 'weatherSave', 'setWeather', 'dropFurnaceXp', 'mobGriefing', 'doMobSpawning', 'crossing', 'fx', 'onTick'] as const
interface Control extends Pick<Person, (typeof FROM_ME)[number]>, Pick<Realm, (typeof FROM_REALM)[number]> {}

const forward = (names: readonly string[], from: 'me' | 'realm') => {
  for (const name of names)
    Object.defineProperty(Control.prototype, name, {
      get(this: Control) {
        const o = this[from] as unknown as Record<string, unknown>
        const v = o[name]
        return typeof v === 'function' && name in Object.getPrototypeOf(o) ? v.bind(o) : v
      },
      set(this: Control, v: unknown) {
        ;(this[from] as unknown as Record<string, unknown>)[name] = v
      }
    })
}
forward(FROM_ME, 'me')
forward(FROM_REALM, 'realm')

export default Control

/** 原版 Direction.toYRot：南 0、西 90、北 180、东 270 */
const FACING_YROT: Record<Facing, number> = { south: 0, west: 90, north: 180, east: 270 }


const NO_SIGHT: Sight = { nightVision: 0, blind: null }
