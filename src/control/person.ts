import { MOB_NAMES } from '../entity/types'
import { sound, tossPitch } from '../sound/bus'
import { broke, event } from '../sound/blocks'
import { BodyNoise, PLAYER_VOICE } from '../sound/body'
import { SelfNoise } from '../sound/self'
import { gotXp, picked, snapped } from '../sound/things'
import * as THREE from 'three'
import type { PlayerSave } from '../save/store'
import { glides, ROCKET, type Flyer } from './flight'
import { Angler } from './angler'
import { Archery } from './archery'
import { Melee } from './melee'
import type { Me } from './me'
import { Crystal } from '../entity/dragon/crystal'
import type { DragonPart } from '../entity/dragon/dragon'
import { Desk } from './desk'
import { Figure } from '../player/figure'
import Player, { PHYSICS } from '../player'
import type Ground from '../terrain/ground'
import { BlockType, propOf } from '../terrain/blocks'
import { ItemEntity, scatterItem, throwItem } from '../items/entities'
import { forOffhand, Inventory, OFFHAND, withCount } from '../items/inventory'
import { canBreakInCreative, damageOnAttack } from '../items/tools'
import { itemOfBlock, type ItemStack } from '../items/items'
import { MobSight } from './mobSight'
import { Village } from './village'
import { Animals, PLAYER_ID } from './animals'
import type { ChestEntity } from '../items/containers'
import type { MoveInput } from './movement'
import { livingTick } from '../player/living'
import { damageHas, FOODS, Vitals, type FoodInfo } from '../player/vitals'
import { EntityManager } from '../entity'
import type { Mob, MobWorld } from '../entity/mob'
import { Monster } from '../entity/monster'
import { landing } from '../entity/teleport'
import { Arrow, type ArrowTarget } from '../entity/arrow'
import { armorStats, hurtArmor } from '../items/armor'
import { angerNearby, Piglin } from '../entity/piglins'
import { Experience } from '../player/xp'
import { Guard, type Blow } from './guard'
import { Hands, type Using } from './hands'
import { Spear } from './spear'
import { Vehicles } from './vehicles'
import { THROWN, ThrownItem, thrownKind } from '../entity/thrown'
import { isInstant } from '../player/effects'
import { GLASS_BOTTLE, isPotionItem, potionEffects } from '../items/potions'
import { attributeValue, enchantAttributes, enchantDamage, hasEnchantEffect, postAttack, xpRepair, type EnchantContext, type Equipment } from '../items/enchant'
import type { Dimension } from '../sky/formulas'
import { type Axis, PORTAL_COOLDOWN, PortalTimer } from '../terrain/portal'
import { itemInfo, type ScriptHost } from '../mod/script'
import { bedAt, bedWorks, findStandUpPosition, isBed, lookAtYaw, PLAYER_BODY, SPAWN_NOT_VALID_MESSAGE, type Facing } from '../player/bed'
import { attackDamage, attackStrength } from '../entity/combat'
import { AABB, type Vec3 } from './physics'
import type { Realm } from './realm'
import { Aim, isPureFluid, outline } from './aim'
import { Work } from './work'
import { Sleep } from './sleep'
import { Journey } from './journey'
import { deathMessage } from './death'
import type { Brain } from './puppet'

/** 这一刻想干什么（v42）：键盘鼠标按着什么、机器人想怎么走，都写成这个；以后联机，网络上传的也是它 */
export interface Intent {
  /** 1 往前、-1 往后；1 往左、-1 往右 */
  forward: number
  left: number
  jump: boolean
  sneak: boolean
  sprint: boolean
  /** 按着左键、按着右键 */
  dig: boolean
  use: boolean
}
export const still = (): Intent => ({ forward: 0, left: 0, jump: false, sneak: false, sprint: false, dig: false, use: false })
const STILL = still()

/**
 * 世界里的一个人（v42 从 Control 里搬出来）：身子、血、背包、经验、两只手、准星、床，和他能做的每一件事。
 *
 * 他想干什么写在 input 里，往哪看是 head，至于是谁写进去的——键盘鼠标（control/index.ts）、命令和 mod（puppet.ts）、
 * 以后的网络——他不管。什么时候动由 Realm.tick 说了算
 */
export class Person implements Me {
  /** 这一刻想干什么 */
  input: Intent = still()
  /** 人在哪个维度；和 realm 开着的不是同一个就先不动 */
  dimension: Dimension
  readonly aim = new Aim(this)
  readonly work = new Work(this)
  readonly bed = new Sleep(this)
  /** 去别的维度走到哪一步了（v47） */
  readonly journey = new Journey()
  /** 谁替他拿主意（puppet.ts）；坐在键盘前的没有，键盘直接写在 input 里 */
  brain: Brain | null = null

  readonly player: Player
  /**
   * 鼠标转动的是这个“头”，不是相机本身。相机每帧从头复制朝向，再叠加视角摇晃。
   * 如果直接转相机，摇晃造成的倾斜会被鼠标控制器当成玩家自己转的，越积越歪。
   */
  head = new THREE.Object3D()

  /** 出生点找好之前不移动（区块还没加载完） */
  spawned = false
  /** 当前选中的物品栏格子 0..8 */
  slot = 0
  /**
   * 游戏模式（v10）：创造（瞬间挖掉、方块用不完、能飞、不掉东西）或生存（挖要时间、掉东西、放方块要用背包里的）
   */
  mode: 'creative' | 'survival' = 'creative'
  /** 背包（v10）：0..8 是物品栏 */
  inventory = new Inventory()
  /** 背包界面里“拿在鼠标上”的东西（v10） */
  cursor: ItemStack | null = null
  /** 面前翻开的界面（v45）：背包、箱子、工作台…… */
  readonly desk = new Desk(this)
  /** 生命值、饥饿、氧气、着火、药水效果（v10.4） */
  vitals = new Vitals()
  /** 经验（v18） */
  xp = new Experience()
  /** 附魔台的种子（v19，原版 enchantmentSeed）：没附魔之前三个选项一直不变 */
  enchantSeed = (Math.random() * 4294967296) | 0
  /** v37：打、射箭、钓鱼（control/melee.ts、archery.ts、angler.ts） */
  readonly melee = new Melee(this)
  readonly noise: SelfNoise
  readonly archery = new Archery(this)
  readonly angler: Angler
  /** v36：末影箱里的东西：每个人一份，在哪个末影箱都一样 */
  enderChest: ChestEntity = { kind: 'chest', items: new Array(27).fill(null) }
  /** 矿车、船（v25，v38 搬到 control/vehicles.ts）；盾牌（guard.ts）；三叉戟（spear.ts） */
  readonly vehicles: Vehicles
  /** v39：右键生物、认主、给 mod 的生物（animals.ts） */
  readonly animals: Animals
  /** v40：村民、钟、铁傀儡；生物看到的世界 */
  readonly village: Village
  readonly mobSight: MobSight
  readonly guard: Guard
  readonly spear: Spear
  /** 攻击冷却（v11，原版 attackStrengthTicker）：上次攻击 / 换物品以后过了多少 tick */
  attackTicker = 0
  private lastHeld: string | undefined
  /** 两只手：正在用的东西（按住右键：吃、拉弓、举盾……，v38 搬到 control/hands.ts） */
  hands: Hands
  get using(): Using | null {
    return this.hands.using
  }
  /** 死了（v10.4）：UI 显示死亡界面 */
  onDeath: ((message: string) => void) | null = null
  /** 吃完一个后要隔 4 tick 才能接着吃下一个（原版 rightClickDelay） */
  useDelay = 0

  /** 当前格子里的物品 */
  get held(): ItemStack | null {
    return this.inventory.slots[this.slot]
  }
  /** v33：自己的身子（第三人称、背包里的人像） */
  readonly figure = new Figure()
  /** 最远能够到 5 格（原版生存模式 4.5，这里放宽一点） */
  reach = 5
  /** 眼高：切换站 / 蹲时每 tick 走一半，看起来是平滑蹲下（原版 Camera.tick） */
  eye = 1.62
  prevEye = 1.62

  constructor(
    /** 在哪个世界里；去别的维度的时候会换（worlds.ts），所以下面到处都是用的时候再问 */
    public realm: Realm,
    /** 存档里、认主的动物记的是它；坐在键盘前的那个一直叫 'player' */
    readonly id: string = PLAYER_ID,
    /** 头上、聊天栏里显示的 */
    readonly name: string = '玩家',
    player: Player = new Player()
  ) {
    const me = this
    const mobWorld = () => this.mobWorld()
    this.player = player
    this.dimension = realm.terrain.dimension
    this.vitals.creative = this.mode === 'creative' // v29：没开存档直接进来的时候以前没设，创造模式也会死
    // v12：护甲管用的伤害 → 身上的盔甲掉耐久（下界合金不怕火）
    this.vitals.onArmorHurt = (type, amount) => {
      if (this.mode !== 'survival') return
      const worn = [...this.inventory.armor]
      hurtArmor(this.inventory.armor, amount, damageHas(type, 'is_fire'))
      this.noise.lost(worn, this.inventory.armor)
    }
    // v19：附魔看身上穿的、手上拿的；绑定诅咒脱不下来（创造模式能脱）
    this.vitals.equipment = () => this.equipment
    this.inventory.stuckOn = (st) => this.mode === 'survival' && hasEnchantEffect(st, 'prevent_armor_change')
    // v13：受伤会把人弄醒（原版 hurtServer 一开头 stopSleeping，伤害被无敌时间挡掉也一样；sleepCounter 不动，接着淡出）
    this.vitals.beforeHurt = () => {
      if (this.bed.sleeping) this.bed.stopSleeping()
    }
    // v37：脚步、疼、穿上脱下的声音
    player.noise = new BodyNoise(PLAYER_VOICE)
    this.noise = new SelfNoise(player)
    this.vitals.onCry = (type, died) => this.noise.cry(type, died)
    this.head.rotation.order = 'YXZ'

    this.angler = new Angler(this, { get world() { return me.realm.world }, puff: (x, y, z, kind) => this.realm.fx.onPuff?.(x, y, z, kind) })
    this.vehicles = new Vehicles(
      this,
      Object.defineProperties(
        {
          world: realm.world,
          input: () => this.readInput(),
          reach: () => this.reach,
          outline,
          explode: (at: Vec3, power: number, spared?: (x: number, y: number, z: number) => boolean) => this.realm.blast.explode(null, at.x, at.y, at.z, power, { damage: 'explosion', decay: this.realm.tntDecay, spared }),
          annoy: () => this.annoyPiglins(true),
          crush: (x: number, y: number, z: number) => {
            const s = this.terrain.getBlock(x, y, z)
            if (s === null) return
            void this.realm.dropLoot(x, y, z, s)
            broke(x, y, z, s)
            this.realm.setAndUpdate(x, y, z, BlockType.air)
          },
          say: (text: string) => this.onMessage?.(text, 'actionbar'),
          sneaking: false,
          sleeping: false,
          remote: false
        },
        { remote: { get: () => !!this.brain?.remote }, world: { get: () => this.realm.world }, sneaking: { get: () => this.sneaking }, sleeping: { get: () => !!this.bed.sleeping } }
      )
    )
    this.animals = new Animals(this, {
      id,
      world: mobWorld,
      sneaking: () => this.sneaking,
      useUpIgniter: (st) => this.work.useUpIgniter(st),
      swap: (to) => this.swapHeld(to),
      mount: (h) => this.vehicles.mount(h),
      open: (h) => this.vehicles.openHorse(h),
      lead: (m) => this.realm.leads.use(this, m),
      rope: (m, to) => this.realm.leads.rope(this, m, to),
      folk: (m) => this.village.use(m)
    })
    this.animals.mine = (m) => (this.realm.regard.blames(m) ?? this.realm.leader) === this
    this.animals.onSparkle = (x, y, z, kind) => this.realm.fx.onSparkle?.(x, y, z, kind)
    this.melee.onSweep = (x, y, z) => this.realm.fx.onSweep?.(x, y, z)
    this.village = new Village(this, { id, world: mobWorld, get shape() { return me.realm.world.shape } }) // v40
    this.mobSight = new MobSight(this, {
      get world() {
        return me.realm.world
      },
      animals: this.animals,
      village: this.village,
      get bosses() {
        return me.realm.bosses
      },
      get leads() {
        return me.realm.leads
      },
      hostile: () => this.realm.hostileWorld(this),
      now: () => ({ difficulty: this.realm.difficulty, look: this.lookDirection, knockbackResistance: this.knockbackResistance, sleeping: !!this.bed.sleeping, sleepCounter: this.bed.sleepCounter, griefing: this.realm.mobGriefing })
    })
    this.guard = new Guard(this, {
      raised: () => (this.using?.kind === 'block' ? { slot: this.using.slot, ticks: this.using.ticks! } : null),
      lower: () => void (this.hands.using = null),
      cooldown: (item, ticks) => void this.cooldowns.set(item, ticks)
    })
    this.vitals.shield = (type, amount, blow) => this.guard.block(type, amount, blow)
    this.vitals.onBlocked = () => this.guard.clang()
    this.spear = new Spear(this, {
      get shape() {
        return me.realm.world.shape
      },
      raining: () => [0, player.body.height].some((h) => this.terrain.weather.rainingAt(Math.floor(player.pos.x), Math.floor(player.pos.y + h), Math.floor(player.pos.z))),
      seesSky: (x, y, z) => (this.terrain.lightAt(x, y, z)?.sky ?? 15) >= 15,
      strike: (x, y, z) => void this.terrain.weather.strike(x, y, z, false),
      attack: (m, damage) => this.melee.attack(m, damage)
    })
    this.hands = new Hands(this, {
      archery: this.archery,
      spear: this.spear,
      holding: () => this.input.use && !this.vitals.dead && !this.vehicles.rowing,
      idle: () => !this.aim.target,
      instant: (fresh) => this.work.useOnce(fresh),
      repeats: (st) => st.item === ROCKET || !!thrownKind(st.item),
      edible,
      cooling: (item) => this.cooldowns.has(item),
      eaten: (st, food, slot) => this.eaten(st, food, slot),
      withHand: (slot, f) => this.withHand(slot, f)
    })
  }

  // ---------------------------------------------------------------- 在世界里

  provoke(m: Mob): void {
    this.realm.regard.provoke(m, this)
  }

  /** 键盘前坐着的就是这个人 */
  get leads(): boolean {
    return this.realm.leader === this
  }
  /** 真的有人坐在这台电脑的键盘前操作他（v44：服务器上带头的客人不算） */
  get seated(): boolean {
    return this.leads && !this.brain
  }
  get terrain(): Ground {
    return this.realm.terrain
  }
  get entities(): EntityManager {
    return this.realm.entities
  }
  get drops(): ItemEntity[] {
    return this.realm.drops
  }
  /** mod 脚本：从这里发出去的事件，e.player 就是这个人 */
  get scripts(): ScriptHost | null {
    return this.realm.scripts?.as(this.realm.bridge.handle(this)) ?? null
  }
  /** 占着的地方 */
  get box(): AABB {
    const { pos, body } = this.player
    return AABB.body(pos, body.width, body.height)
  }

  /** 眼睛在什么里面（UI 用来切换雾） */
  get medium(): 'air' | 'water' | 'lava' {
    return this.player.underLava ? 'lava' : this.player.underWater ? 'water' : 'air'
  }

  /** 换模式（v10）：生存模式不能飞 */
  setMode(mode: 'creative' | 'survival'): void {
    this.mode = mode
    if (mode === 'survival') this.player.flying = false
    this.work.mining = null
    this.vitals.creative = mode === 'creative'
  }

  /** 玩家脚底位置（F3、噪声图用） */
  get feet(): Vec3 {
    return this.player.pos
  }

  set feet(v: Vec3) {
    this.teleport(v.x, v.y, v.z)
  }

  /** 瞬移（调试、出生用）：位置、上一 tick 位置一起改，速度清零 */
  teleport(x: number, y: number, z: number): void {
    this.vehicles.leave(false)
    this.player.spinTicks = 0
    this.player.pos = { x, y, z }
    this.player.prevPos = { x, y, z }
    this.player.velocity = { x: 0, y: 0, z: 0 }
  }

  /** 朝向（绕 y 轴的角度，弧度） */
  get yaw(): number {
    return new THREE.Euler().setFromQuaternion(this.head.quaternion, 'YXZ').y
  }

  /** 手上的工具掉 n 点耐久（不给就按打人算），用坏了就没了；创造模式不掉 */
  spend(n?: number): void {
    if (this.held && this.mode === 'survival' && !damageOnAttack(this.held, n)) this.snap()
  }
  snap(): void {
    this.inventory.slots[this.slot] = null
    snapped(this.player.pos)
  }

  heldInfo() {
    return itemInfo(this.held)
  }

  /** 右键用手上的东西之前：mod 脚本 cancel 了返回 true */
  scriptUseItem(): boolean {
    return !!this.scripts?.listens('useItem') && this.scripts.emit('useItem', { item: this.heldInfo() }).cancelled
  }

  /** v31：惹了附近的猪灵：开箱子要被看见，挖金子不用（原版 PiglinAi.angerNearbyPiglins） */
  annoyPiglins(seen: boolean): void {
    if (this.entities.mobs.some((m) => m instanceof Piglin)) angerNearby(this.mobWorld(), this.entities.mobs, seen)
  }

  /** 按着潜行 */
  get sneaking(): boolean {
    return this.input.sneak
  }

  /** 准星对着的绳结（v51）；别的东西挡着就不算 */
  private knotAt(): string | null {
    const { aim } = this
    if (!this.realm.leads.knots.size || aim.mobTarget || aim.personTarget || this.vehicles.target || aim.ballTarget || aim.dragonTarget || aim.frameTarget) return null
    return this.realm.leads.pick(this.eyePosition, this.lookDirection, Math.min(this.mode === 'creative' ? 5 : 3, (aim.target?.distance ?? Infinity) + 0.2))
  }

  /** 右键，用这只手：对着的生物（剪毛、挤奶）、车船、展示框、方块，都没反应就用手上的东西（吃、拉弓） */
  rightClick(): boolean {
    const swung = (ok: boolean) => {
      if (ok) this.figure.swing()
      return ok
    }
    if (this.aim.mobTarget && swung(this.animals.use(this.aim.mobTarget))) return true
    if (this.vehicles.target && this.vehicles.interact(this.vehicles.target)) return true
    // v51：栅栏上的绳结，比栅栏先点到
    const knot = this.knotAt()
    if (knot) {
      this.figure.swing()
      this.realm.leads.useKnot(this, knot)
      return true
    }
    if (this.aim.frameTarget && swung(this.work.useFrame(this.aim.frameTarget))) return true
    // v10.4：先“用”准星对着的方块（开门、开箱子、放方块）；什么都没发生就开始吃
    if (this.aim.target && swung(this.work.placeBlock())) return true
    // v16：mod 脚本的 useItem 事件在吃、拉弓之前，cancel 就什么都不做
    return this.scriptUseItem() || this.hands.start()
  }

  toggleFly = () => {
    if (this.mode === 'survival') return
    this.player.flying = !this.player.flying
    this.player.velocity.y = 0
  }

  /** 这一 tick 的输入 */
  readInput(): MoveInput {
    // v13：躺在床上动不了（原版 Player.isImmobile）
    const k = this.bed.sleeping ? STILL : this.input
    return {
      forward: k.forward,
      left: k.left,
      jump: k.jump,
      sneak: k.sneak,
      sprint: k.sprint && !this.vitals.effects.has('blindness'), // v26：看不见跑不起来
      yaw: this.yaw,
      usingItem: this.using !== null,
      canSprint: this.mode === 'creative' || this.vitals.food.foodLevel > 6,
      pitch: (-this.head.rotation.x * 180) / Math.PI,
      glider: glides(this.inventory.armor[2])
    }
  }

  /** 眼睛的位置（v10.3：容器界面离方块太远就关掉） */
  get eyePosition(): Vec3 {
    const p = this.player.pos
    return { x: p.x, y: p.y + this.eye, z: p.z }
  }

  /** 把一组东西从眼前扔出去（v10.1：合成剩下的、关界面时放不下的） */
  throwStack(st: ItemStack) {
    const p = this.player.pos
    this.drops.push(throwItem({ x: p.x, y: p.y + this.eye, z: p.z }, this.yaw, this.head.rotation.x, st))
  }

  /** 碰到地上的 d 就捡起来（原版 Player.touch → ItemEntity.playerTouch：玩家的碰撞箱四周放大 1、上下 0.5）；整堆都捡走了返回 true */
  pickUp(d: ItemEntity): boolean {
    if (this.vitals.dead || d.pickupDelay !== 0) return false
    const pb = this.box
    const b = d.box
    if (b.maxX <= pb.minX - 1 || b.minX >= pb.maxX + 1 || b.maxY <= pb.minY - 0.5 || b.minY >= pb.maxY + 0.5 || b.maxZ <= pb.minZ - 1 || b.minZ >= pb.maxZ + 1) return false
    const left = this.inventory.addStack(d.stack)
    if (left < d.stack.count) picked(this.player.pos) // v37
    if (left === 0) return (d.removed = true)
    d.stack.count = left
    return false
  }

  /** Q：扔掉手上的一个（Ctrl+Q 扔一整组） */
  dropHeld(all = false) {
    const st = this.inventory.take(this.slot, all ? 64 : 1)
    if (!st) return
    if (this.mode === 'creative' && !all) this.inventory.addStack(st) // 创造模式手上的不会少
    const p = this.player.pos
    this.drops.push(throwItem({ x: p.x, y: p.y + this.eye, z: p.z }, this.yaw, this.head.rotation.x, st))
  }

  // ---------------------------------------------------------------- 鞘翅、展示框、潜影盒（v36，规则在 flight.ts、frames.ts、items/shulkerBox.ts）

  /** 会飞的自己 */
  private flyerCache: Flyer | null = null
  get flyer(): Flyer {
    return (this.flyerCache ??= {
      body: this.player,
      vitals: this.vitals,
      chest: () => this.inventory.armor[2],
      look: () => ({ xRot: (-this.head.rotation.x * 180) / Math.PI, yRot: 180 - (this.head.rotation.y * 180) / Math.PI }),
      spends: () => this.mode === 'survival'
    })
  }

  /**
   * 选方块（v8.1，原版的鼠标中键）：把准星指着的方块放进当前这一格物品栏。
   * 原版拿到的是物品，放下去是默认状态；我们也放默认状态（原木照样按点的面定朝向）
   */
  pickBlock = () => {
    const t = this.aim.target
    if (!t) return
    const s = this.terrain.getBlock(t.x, t.y, t.z)
    if (s === null || s === BlockType.air || isPureFluid(s)) return
    // v10：选的是物品（贴墙的火把 → 火把，红石线 → 红石粉）
    this.pickItem(itemOfBlock(s))
  }
  pickItem(item: string | null | undefined): void {
    if (!item) return
    const slots = this.inventory.slots
    const i = slots.findIndex((st, at) => at !== OFFHAND && st?.item === item)
    if (i >= 0 && i < 9) this.slot = i
    else if (i >= 9) {
      // 生存模式：背包里有，换到当前格子（原版 pickSlot）
      ;[slots[this.slot], slots[i]] = [slots[i], slots[this.slot]]
    } else if (this.mode === 'creative') slots[this.slot] = { item, count: 1 }
  }

  /** 吃完了 */
  eaten(st: ItemStack, food: FoodInfo, slot: number): void {
    this.drink(st)
    this.vitals.eat(food)
    if (st.stew) this.vitals.addEffect(st.stew[0].replace('minecraft:', ''), 0, st.stew[1]) // v40
    if (food.teleport) {
      this.teleportRandomly(food.teleport)
      this.cooldowns.set('minecraft:chorus_fruit', 20) // v27
    }
    // v16：mod 脚本的 eat 事件（吃完以后、手上的还没少）
    if (this.scripts?.listens('eat')) this.scripts.emit('eat', { item: { ...this.heldInfo()!, count: 1 } })
    // 生存模式：少一个；碗、玻璃瓶放回这一格（这一格还有别的就塞进背包，塞不下扔出去）
    if (this.mode !== 'survival') return
    this.inventory.take(slot, 1)
    if (!food.remainder) return
    const rest = { item: food.remainder, count: 1 }
    if (!this.inventory.slots[slot]) this.inventory.slots[slot] = rest
    else if (this.inventory.addStack(rest) > 0) this.throwStack(rest)
  }

  /** v38：临时把“手上”换成那一格：副手用东西的时候，别的代码照样看 held、slot */
  private withHand<T>(slot: number, f: () => T): T {
    const old = this.slot
    this.slot = slot
    try {
      return f()
    } finally {
      this.slot = old
    }
  }

  /**
   * 紫颂果（原版 TeleportRandomlyConsumeEffect + LivingEntity.randomTeleport）：试 16 次，
   * 每次在周围 16 格的范围里随机挑一点，往下找到能站的方块，站得下、不在液体里就传送过去
   */
  teleportRandomly(diameter: number): void {
    const p = this.player
    const minY = this.realm.world.minY
    const maxY = minY + (this.terrain.info?.height ?? 384) - 1
    for (let i = 0; i < 16; i++) {
      const x = p.pos.x + (Math.random() - 0.5) * diameter
      const y = Math.min(Math.max(p.pos.y + Math.floor(Math.random() * diameter) - diameter / 2, minY), maxY)
      const z = p.pos.z + (Math.random() - 0.5) * diameter
      if (this.terrain.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) === null) continue
      // v27：落脚的规则和末影人用同一份（entity/teleport.ts）
      const at = landing(this.realm.world, { x, y, z }, p.body.width, p.body.height)
      if (!at) continue
      if (!this.realm.mayTeleport('minecraft:player', p.pos, at, p.body)) return
      this.teleport(at.x, at.y, at.z)
      sound('item.chorus_fruit.teleport', at, 1, 1, 'players') // v37
      this.vitals.fallDistance = 0
      return
    }
  }

  // ---------------------------------------------------------------- 死亡、重生（v10.4）

  deathHandled = false

  /** 死了：背包里的东西撒一地（原版 Player.dropEquipment → Inventory.dropAll；创造模式也撒），显示死亡界面 */
  die(): void {
    this.deathHandled = true
    this.hands.using = null
    this.work.mining = null
    if (this.bed.sleeping) this.bed.stopSleeping()
    this.vehicles.leave()
    this.desk.close() // 手上、合成格子里的东西放回背包，再一起撒出去
    const said = deathMessage(this.vitals.lastDamage, this.vitals.lastAttacker, this.vitals.lastClimbable, this.name)
    this.onDeath?.(said)
    if (!this.seated) this.realm.say(said, 'chat')
    if (this.scripts?.listens('death')) this.scripts.emit('death', { name: this.name, message: said, ...this.player.pos })
    this.animals.attacker?.who.killed(this.player.pos) // v41：死在凋灵手里，开一朵凋灵玫瑰
    const eye = this.eyePosition
    for (const slots of [this.inventory.slots, this.inventory.armor])
      slots.forEach((st, i) => {
        if (!st) return
        if (!hasEnchantEffect(st, 'prevent_equipment_drop')) this.drops.push(scatterItem(eye, st)) // v19：消失诅咒的直接没了
        slots[i] = null
      })
    if (this.cursor) {
      this.drops.push(scatterItem(eye, this.cursor))
      this.cursor = null
    }
    // v18：掉 等级 × 7 点经验（最多 100），剩下的没了；分数留着给死亡界面
    const p = this.player.pos
    this.entities.dropXp(p.x, p.y, p.z, this.xp.deathReward)
    const score = this.xp.score
    this.xp.reset()
    this.xp.score = score
  }

  /**
   * 重生：满血满饥饿值。v13：有床的重生点就去床边（原版 ServerPlayer.findRespawnPositionAndUseSpawnBlock），
   * 先瞬移过去等区块加载好，trySpawn 再看床还在不在、旁边能不能站；否则回世界出生点附近
   */
  respawn(): void {
    this.realm.farewell.lastWord(this.vitals, this.player.pos, this.player.body.height)
    this.vitals.respawn()
    this.xp.reset()
    this.deathHandled = false
    const p = this.player
    p.velocity = { x: 0, y: 0, z: 0 }
    p.flying = false
    p.gliding = false
    p.sprinting = false
    p.stuck = null
    this.resume = null
    // v28：死在别的维度：先回重生点所在的维度
    const home = this.bed.respawnPoint ? 'overworld' : this.realm.crossing.spawnDimension
    const { canOpen } = this.realm.worlds
    if (home !== this.terrain.dimension && (canOpen || (this.leads && (this.realm.home === this || this.realm.vacant)))) return this.realm.crossing.leave(home, { kind: 'spawn' }, this)
    if (home !== this.dimension && !this.leads) this.dimension = home // v42：别的人先回去，等那边的世界开着再出来
    this.goToSpawn()
  }

  goToSpawn(): void {
    const p = this.player
    this.spawned = false
    this.bed.returning = this.bed.respawnPoint
    if (this.bed.returning) {
      this.teleport(this.bed.returning.x + 0.5, this.bed.returning.y + 1, this.bed.returning.z + 0.5)
      return
    }
    // 先瞬移到出生点上空，让那边的区块加载起来（死的地方可能很远），trySpawn 再找落脚的地方
    this.teleport(this.realm.spawnCenter.x + 0.5, p.pos.y, this.realm.spawnCenter.z + 0.5)
  }
  /** 提示文字：'actionbar' 在快捷栏上方（原版 displayClientMessage(…, true)），'chat' 在左下角（系统消息） */
  onMessage: ((text: string, where: 'actionbar' | 'chat') => void) | null = null
  /** 躺下 / 起来：UI 显示或者收起“离开床”按钮 */
  onSleep: ((sleeping: boolean) => void) | null = null

  // ---------------------------------------------------------------- 出生点

  /**
   * 在原点附近找一块陆地站上去。区块还没生成好时返回 false，下一帧再试。
   * 出生点周围全是海时，就在海面上空开着飞行模式出生。
   */
  trySpawn = (): boolean => {
    const info = this.terrain.info
    const { crossing } = this.realm
    const { journey } = this
    if (!info || crossing.travelling || journey.waiting) return false
    if (journey.arrival) return crossing.tryArrive(this)
    // v8：存档里有玩家的位置 → 回到那里（等脚下的区块点亮了再开始物理，免得掉下去）
    const r0 = this.resume
    if (r0) {
      this.teleport(r0.x, r0.y, r0.z)
      this.head.rotation.set(r0.pitch, r0.yaw, 0)
      this.player.flying = r0.flying
      this.player.gliding = !!r0.gliding // v36
      const ready = !!this.terrain.getChunk(Math.floor(r0.x), Math.floor(r0.z))?.light
      this.portal.cooldown = r0.portalCooldown ?? 0 // v28
      if (ready && r0.riding) this.vehicles.rideBack = 20 // 车要等第一个 tick 才放回来
      // v13：存档时正在睡觉 → 进游戏时从床上起来（原版会接着睡；这里直接起床，免得床一直是“已被占用”）
      if (ready && r0.sleeping) {
        const [x, y, z] = r0.sleeping
        const b = bedAt(this.realm.world, x, y, z)
        this.bed.sleeping = { head: [x, y, z], facing: b?.facing ?? 'north' }
        this.bed.stopSleeping()
      }
      return ready
    }
    // v13：在床边重生
    const bed = this.bed.returning
    if (bed) {
      if (!this.terrain.getChunk(bed.x, bed.z)?.light) return false
      this.bed.returning = null
      const s = this.realm.world.block(bed.x, bed.y, bed.z)
      const v = isBed(s) && bedWorks(info.settings) ? findStandUpPosition(this.realm.world, PLAYER_BODY, [bed.x, bed.y, bed.z], String(propOf(s, 'facing')) as Facing, bed.angle) : null
      if (v) {
        this.teleport(v.x, v.y, v.z)
        this.bed.setVanillaRotation(lookAtYaw(v, [bed.x, bed.y, bed.z]))
        return true
      }
      // 床没了 / 被挡住：提示，忘掉这个重生点，回世界出生点（原版 TeleportTransition.missingRespawnBlock）
      this.bed.respawnPoint = null
      this.onMessage?.(SPAWN_NOT_VALID_MESSAGE, 'chat')
      this.teleport(this.realm.spawnCenter.x + 0.5, this.player.pos.y, this.realm.spawnCenter.z + 0.5)
      return false
    }
    const { x: sx, z: sz } = journey.landNear ?? this.realm.spawnCenter
    for (let r = 0; r <= 48; r += 4) {
      for (let i = 0; i < Math.max(1, r * 2); i++) {
        const a = (i / Math.max(1, r * 2)) * Math.PI * 2
        const x = sx + Math.floor(Math.cos(a) * r)
        const z = sz + Math.floor(Math.sin(a) * r)
        // 下界有基岩天花板：从天花板下面往下找落脚点（v5.2）
        const top = /nether/.test(info.settings) ? this.terrain.floorBelow(x, z, 120) : this.terrain.topSolidY(x, z)
        if (top === null) {
          if (!this.terrain.getChunk(x, z)) {
            // 还没加载：人先过去，那边的区块才会加载（v28：以前导入的存档出生点离原点远的话一直等不到）
            if (r === 0) this.teleport(sx + 0.5, this.player.pos.y, sz + 0.5)
            return false
          }
          continue
        }
        if (top >= info.seaLevel || /end/.test(info.settings)) {
          this.teleport(x + 0.5, top + 1, z + 0.5)
          journey.landNear = null
          return true
        }
      }
    }
    this.teleport(sx + 0.5, info.seaLevel + 10, sz + 0.5)
    journey.landNear = null
    this.player.flying = this.mode === 'creative' || this.seated
    return true
  }

  // ---------------------------------------------------------------- 去另一个维度（v28，规则在 terrain/portal.ts 和 travel.ts）

  /** 玩家和传送门：站了多久、走过来以后的冷却 */
  readonly portal = new PortalTimer(PORTAL_COOLDOWN.player)

  /** 人水平朝着哪个轴 */
  get facingAxis(): Axis {
    const d = this.lookDirection
    return Math.abs(d.x) > Math.abs(d.z) ? 'x' : 'z'
  }

  /**
   * 打龙、打水晶（原版 Player.attack 对着 EnderDragonPart、EndCrystal）：
   * 冷却、锋利照算，但是不会暴击（暴击只认“活物”，龙的一块不算），也不会往后退
   */
  attackDragon(o: DragonPart | Crystal): void {
    const p = this.player
    const w = this.melee.weapon
    const h = attackStrength(this.attackTicker, w.speed)
    const victim = o instanceof Crystal ? 'end_crystal' : 'ender_dragon'
    const ctx: EnchantContext = { damage: 'player_attack', direct: true, victim, attacker: 'player', directAttacker: 'player' }
    const a = attackDamage(w.damage, h, { falling: false, onGround: p.onGround, inWater: p.inWater, sprinting: p.sprinting, blind: false })
    a.damage += (enchantDamage(this.held, w.damage, ctx) - w.damage) * h
    if (this.scripts?.listens('attack')) {
      const e = this.scripts.emit('attack', { target: { type: `minecraft:${victim}`, ...o.pos, health: o instanceof Crystal ? 0 : o.dragon.vitals.health }, item: this.heldInfo(), damage: a.damage })
      if (e.cancelled) return
      a.damage = Number(e.damage) || 0
    }
    this.attackTicker = 0
    if (a.damage <= 0) return
    if (o instanceof Crystal) return void this.realm.dragons.hitCrystal(o, { byPlayer: true })
    if (!o.hurt('player_attack', a.damage, { byPlayer: true, from: p.pos })) return this.melee.say('nodamage')
    this.melee.say(h > 0.9 ? 'strong' : 'weak')
    if (a.sprintKnockback) {
      p.velocity.x *= 0.6
      p.velocity.z *= 0.6
      p.sprinting = false
    }
    this.vitals.causeExhaustion(0.1)
    this.spend()
  }

  /** 存档里的玩家（v8）：出生时直接回到这里 */
  resume: PlayerSave | null = null

  /** 读档：位置等站出来的时候再用（trySpawn），别的现在就装上 */
  restore(s: PlayerSave | null): void {
    this.resume = s
    if (!s) return
    this.bed.respawnPoint = s.spawn ?? null // v13：床
    s.enderChest?.forEach((st, i) => (this.enderChest.items[i] = st))
    if (s.vitals) this.vitals.load(s.vitals) // v10.4
    this.xp.load(s.xp) // v18
    if (s.enchantSeed !== undefined) this.enchantSeed = s.enchantSeed // v19
  }
  /** 世界要换了：先收起来，回来的时候站回原地 */
  pause(): void {
    this.desk.close()
    this.resume = this.saveState
    this.vehicles.leave()
    this.hands.using = null
    this.work.mining = null
    this.angler.hook = null
    this.spawned = false
  }

  /** 存档用（v8）：玩家现在的位置、朝向、是否在飞 */
  get saveState(): PlayerSave {
    const p = this.player.pos
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: this.head.rotation.y,
      pitch: this.head.rotation.x,
      flying: this.player.flying,
      vitals: this.vitals.toJSON(),
      xp: this.xp.toJSON(),
      enchantSeed: this.enchantSeed,
      // v13：重生点、正在睡的床
      ...(this.bed.respawnPoint ? { spawn: this.bed.respawnPoint } : {}),
      ...(this.bed.sleeping ? { sleeping: this.bed.sleeping.head } : {}),
      ...(this.portal.cooldown ? { portalCooldown: this.portal.cooldown } : {}),
      ...(this.vehicles.riding ? { riding: true } : {}),
      ...(this.player.gliding ? { gliding: true } : {}),
      ...(this.enderChest.items.some(Boolean) ? { enderChest: this.enderChest.items } : {})
    }
  }

  // ---------------------------------------------------------------- 每 tick（什么时候调哪一段见 Realm.tick）

  /** 这一刻先不走（v46）：来做客的人，下一步还没寄到（net/remote.ts） */
  resting = false
  /** 不走的那一刻：停在原地，别人看着也不动 */
  rest(): void {
    this.player.prevPos = { ...this.player.pos }
    this.prevEye = this.eye
  }

  /** 动身子：走、摔、淹、烧、饿（v10.4，player/living.ts），坐着的开车划船 */
  move(): void {
    const p = this.player
    const v = this.vitals
    this.vehicles.sitBack()
    if (this.vehicles.riding && this.sneaking && !this.bed.sleeping) this.vehicles.getOff()
    if (this.realm.flight.waits(p)) p.prevPos = { ...p.pos } // v36
    else {
      livingTick(p, v, this.readInput(), this.realm.world)
      this.realm.flight.fly(this.flyer)
    }
    this.spear.tick()
    this.vehicles.steer()
    if (v.dead && !this.deathHandled) this.die()
    // v11：攻击冷却；换了手上的东西重新开始（原版 Player.tick 里比较主手物品）
    this.attackTicker++
    if (this.held?.item !== this.lastHeld) {
      this.lastHeld = this.held?.item
      this.attackTicker = 0
    }
  }

  /** 动手：挖、吃、拉弓、钓鱼，算身上穿的 */
  act(): void {
    if (this.mode === 'survival' && !this.vitals.dead && !this.bed.sleeping) this.work.tickMining()
    if (this.useDelay > 0) this.useDelay--
    for (const [k, n] of this.cooldowns) if (n <= 1) this.cooldowns.delete(k)
      else this.cooldowns.set(k, n - 1)
    if (!this.bed.sleeping) this.hands.tick()
    this.updateArmor()
    this.noise.tick([...this.inventory.armor, forOffhand(this.inventory.offhand?.item) ? this.inventory.offhand : null], this.xp.level)
    this.angler.tick()
  }

  /** 样子（第三人称、别人看到的），捡箭、捡经验 */
  gather(): void {
    const p = this.player
    this.figure.tick(p.prevPos, p.pos, 180 - (this.head.rotation.y * 180) / Math.PI, (-this.head.rotation.x * 180) / Math.PI, p.flying, p.riding)
    this.figure.flap(p.gliding, p.pose === 'crouching', p.velocity) // v36
    this.archery.pickUpArrows()
    this.pickUpXp()
  }

  /** 眼睛慢慢挪到该在的高度 */
  settle(): void {
    this.prevEye = this.eye
    this.eye += (this.player.body.eye - this.eye) * 0.5
  }

  /** 左键点一下：打准星对着的。对着方块、什么都没对着返回 false（创造模式点一下就挖掉由调用的人决定） */
  leftClick(): void {
    if (this.vitals.dead || this.bed.sleeping || this.using || this.vehicles.rowing) return
    this.figure.swing() // v33：左键总要挥一下
    const { aim } = this
    // v11：准星对着动物、车船、火球……：打它
    if (aim.mobTarget) return this.melee.attack(aim.mobTarget)
    if (aim.personTarget) return this.melee.duel(aim.personTarget) // v42
    if (this.vehicles.target) return this.melee.attackCart(this.vehicles.target)
    if (aim.ballTarget) {
      this.attackTicker = 0
      return this.realm.projectiles.hit(aim.ballTarget, this)
    }
    if (aim.frameTarget) return this.realm.frames.hit(aim.frameTarget, { player: true, keep: this.mode === 'creative' }) // v36
    if (aim.dragonTarget) return this.attackDragon(aim.dragonTarget)
    const knot = this.knotAt() // v51
    if (knot) return this.realm.leads.cut(knot)
    // 创造模式点一下就挖掉；生存模式按住左键慢慢挖（在 tick 里）
    // v10.1：创造模式拿着剑挖不动（原版 SwordItem.canAttackBlock）
    if (aim.target && this.mode === 'creative' && canBreakInCreative(this.held?.item)) this.work.breakBlock()
  }
  /** 右键点一下 */
  rightTap(): void {
    if (this.vitals.dead || this.bed.sleeping || this.using || this.vehicles.rowing) return
    this.hands.both(() => this.rightClick())
  }

  /** v33：锻造台做好了一件（ui 调） */
  smithed(x: number, y: number, z: number, used: (ItemStack | null)[], result: ItemStack): void {
    event('smith', x, y, z)
    if (this.scripts?.listens('smith')) this.scripts.emit('smith', { x, y, z, items: used.map((st) => itemInfo(st && { ...st, count: 1 })), result: itemInfo(result)! })
  }

  /** 动物看到的世界（v11）：见 control/mobSight.ts */
  mobWorld(): MobWorld {
    return this.mobSight.world()
  }

  // ---------------------------------------------------------------- 经验、繁殖、扔东西（v18）

  /**
   * 捡经验球（原版 Player.aiStep → ExperienceOrb.playerTouch）：玩家的碰撞箱扩大（1, 0.5, 1）碰到的球里随机一个，
   * 每 2 tick 最多吃一份
   */
  pickUpXp(): void {
    if (this.xp.takeDelay > 0) this.xp.takeDelay--
    if (this.vitals.dead || this.xp.takeDelay > 0) return
    const p = this.player
    const w = p.body.width / 2
    const box = new AABB(p.pos.x - w - 1, p.pos.y - 0.5, p.pos.z - w - 1, p.pos.x + w + 1, p.pos.y + p.body.height + 0.5, p.pos.z + w + 1)
    const near = this.entities.orbs.filter((o) => !o.removed && box.intersects(o.box))
    if (!near.length) return
    const o = near[Math.floor(Math.random() * near.length)]
    this.xp.takeDelay = 2
    gotXp(o.pos)
    // v19：先给有经验修补的东西修耐久，剩下的才是自己的
    const left = this.mend(o.value)
    if (left > 0) this.xp.add(left)
    if (--o.count <= 0) o.removed = true
  }

  /** 经验修补（v19，原版 ExperienceOrb.repairPlayerItems）：坏了的里随机挑一件，每点经验修 2 点耐久；修好了还有剩就接着挑 */
  mend(points: number): number {
    while (points > 0) {
      const list = Object.values(this.equipment).filter((st): st is ItemStack => !!st?.damage && hasEnchantEffect(st, 'repair_with_xp'))
      if (!list.length) return points
      const st = list[Math.floor(Math.random() * list.length)]
      const can = xpRepair(st, points)
      const n = Math.min(can, st.damage!)
      if (n <= 0) return points
      st.damage! -= n
      if (!st.damage) delete st.damage
      points -= Math.trunc((points * n) / can)
    }
    return 0
  }

  /** 手上是鸡蛋、雪球、附魔之瓶（v26：喷溅药水、滞留药水）就扔出去（原版 Projectile.spawnProjectileFromRotation）：从眼睛下面 0.1 格，加上玩家自己的速度 */
  throwHeld(): boolean {
    const kind = thrownKind(this.held?.item)
    if (!kind || this.useDelay > 0 || this.cooldowns.has(this.held!.item)) return false
    const p = this.player
    const t = new ThrownItem(kind, p.pos.x, p.pos.y + this.eye - 0.1, p.pos.z, this.playerArrowTarget(), isPotionItem(this.held!.item) ? withCount(this.held!, 1) : null)
    // 附魔之瓶往上抬 20°：原版只改竖直分量，水平的不变，再归一化
    const { x: pitch, y: yaw } = this.head.rotation
    const h = Math.cos(pitch)
    const { speed, lift } = THROWN[kind]
    t.shoot(-Math.sin(yaw) * h, Math.sin(pitch + (lift * Math.PI) / 180), -Math.cos(yaw) * h, speed, 1, Math.random)
    t.velocity.x += p.velocity.x
    t.velocity.z += p.velocity.z
    if (!p.onGround) t.velocity.y += p.velocity.y
    this.entities.thrown.push(t)
    sound(`entity.${kind}.throw`, p.pos, 0.5, tossPitch(), /^(egg|splash_potion)$/.test(kind) ? 'players' : 'neutral') // v37
    this.useDelay = 4
    if (kind === 'ender_pearl') this.cooldowns.set('minecraft:ender_pearl', 20) // v27：一秒扔一颗
    if (this.mode === 'survival') this.inventory.take(this.slot, 1)
    return true
  }

  /** 喝下去：效果加到自己身上（瞬间的马上起作用） */
  drink(st: ItemStack): void {
    if (st.item !== 'minecraft:potion') return
    for (const [id, amp, ticks] of potionEffects(st)) {
      if (isInstant(id)) this.vitals.applyInstant(id, amp)
      else this.vitals.addEffect(id, amp, ticks)
    }
  }

  // ---------------------------------------------------------------- 桶（v21）

  /**
   * 手上的一个换成 item（原版 ItemUtils.createFilledResult）：只有一个就地换，一组就少一个、新的放进背包（放不下扔出去）；
   * 创造模式手上的不变，背包里没有 item 才加一个
   */
  swapHeld(item: string): void {
    const st = { item, count: 1 }
    const slots = this.inventory.slots
    if (this.mode === 'creative') {
      if (!slots.some((s) => s?.item === item)) this.inventory.addStack(st)
    } else if (this.held!.count === 1) slots[this.slot] = st
    else {
      this.inventory.take(this.slot, 1)
      if (this.inventory.addStack(st) > 0) this.throwStack(st)
    }
  }

  // ---------------------------------------------------------------- 钓鱼（v21）

  // ---------------------------------------------------------------- 弓和盔甲（v12）

  /** 玩家作为箭的目标（射手自己刚射出的箭射不到自己；别人的箭能射中他） */
  private playerTargetCache: ArrowTarget | null = null
  playerArrowTarget(): ArrowTarget {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this
    return (this.playerTargetCache ??= {
      vitals: this.vitals,
      get pos() {
        return self.player.pos
      },
      get width() {
        return self.player.body.width
      },
      get height() {
        return self.player.body.height
      },
      get ride() {
        return self.vehicles.riding
      },
      hurtByArrow: (d: number, a: Arrow) => {
        if (this.vitals.dead) return false
        const k = a.knockbackDir
        const who = this.realm.personOf(a.owner)
        const hurt = this.hurtByMob({ name: who ? '' : (a.ownerName ?? '') }, a.damageType, d, { x: this.player.pos.x - k.x, z: this.player.pos.z - k.z }, (a.owner as { mob?: Mob } | null)?.mob ?? null, { at: a.pierce > 0 ? null : a.pos, projectile: true })
        if (hurt && who && who !== this) this.vitals.lastAttacker = who.name // v42：伤害不随难度变，但死了要说是谁
        return hurt
      },
      // v36：潜影贝的导弹：4 点，再飘 10 秒
      hurtByThrown: (t: ThrownItem) => {
        if (!/^(shulker_bullet|llama_spit)$/.test(t.kind) || this.vitals.dead) return
        const by = (t.owner as { mob?: Mob } | null)?.mob ?? null
        const l = Math.hypot(t.velocity.x, t.velocity.z) || 1
        if (t.kind === 'llama_spit') return void this.hurtByMob({ name: by ? MOB_NAMES[by.kind] : '' }, 'spit', 1, { x: this.player.pos.x - t.velocity.x / l, z: this.player.pos.z - t.velocity.z / l }, by, { at: t.pos, projectile: true })
        if (this.hurtByMob({ name: by instanceof Monster ? by.name : '' }, 'mob_projectile', 4, { x: this.player.pos.x - t.velocity.x / l, z: this.player.pos.z - t.velocity.z / l }, by, { at: t.pos, projectile: true })) this.vitals.addEffect('levitation', 0, 200)
      }
    } as ArrowTarget)
  }

  /** 身上穿的盔甲 → 护甲值、韧性（每 tick；原版装备变了就重新算属性） */
  updateArmor(): void {
    const st = armorStats(this.inventory.armor)
    this.vitals.armor = st.armor
    this.vitals.toughness = st.toughness
    this.knockbackResistance = st.knockbackResistance
    // v19：附魔给的属性
    const mods = (this.enchantMods = enchantAttributes(this.equipment))
    const at = (name: string, base: number) => attributeValue(mods, name, base)
    this.player.sneakMultiplier = Math.min(at('sneaking_speed', PHYSICS.SNEAK_MULTIPLIER), 1)
    this.player.waterEfficiency = Math.min(at('water_movement_efficiency', 0), 1)
    this.vitals.oxygenBonus = at('oxygen_bonus', 0)
    this.vitals.burningTime = Math.max(0, at('burning_time', 1))
  }
  /** 附魔给的属性加成（v19，每 tick 重新算） */
  enchantMods: [string, number, string][] = []
  /** 身上穿的、手上拿的（v19，附魔看它） */
  get equipment(): Equipment {
    const [feet, legs, chest, head] = this.inventory.armor
    return { mainhand: this.held, offhand: this.inventory.offhand, feet, legs, chest, head }
  }
  /** 击退抗性（v12：下界合金每件 0.1） */
  knockbackResistance = 0

  /** 往哪看（单位向量） */
  get lookDirection(): Vec3 {
    const { x: pitch, y: yaw } = this.head.rotation
    return { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) }
  }

  /** 末影珍珠砸到东西（原版 ThrownEnderpearl.onHit）：人到它上一 tick 在的地方，摔 5 点 */
  pearlHit(t: ThrownItem): void {
    if (t.owner !== this.playerTargetCache || !t.owner || this.vitals.dead || this.bed.sleeping) return
    const to = { ...t.prevPos }
    if (!this.realm.mayTeleport('minecraft:player', this.player.pos, to, this.player.body)) return
    this.vehicles.leave()
    this.teleport(to.x, to.y, to.z)
    sound('entity.player.teleport', to, 1, 1, 'players')
    this.vitals.fallDistance = 0
    if (this.mode === 'survival') this.vitals.hurt('ender_pearl', 5)
  }

  /** 用过以后要等多久才能再用（原版 ItemCooldowns）：物品 → 还剩几 tick */
  readonly cooldowns = new Map<string, number>()

  /**
   * 玩家被怪物伤到（原版 LivingEntity.hurtServer）：伤害随难度变（vitals.ts）；这一下是“新的一击”（不是无敌时间里补的差值）
   * 就往远离 from 的方向退 0.4（原版 knockback：水平速度减半再加，在地上竖直速度变成至少 0.4）
   */
  hurtByMob(m: { name: string }, type: string, damage: number, from: { x: number; z: number } | null, by: Mob | null = m instanceof Monster ? m : null, blow: Blow = { at: from, by }): boolean {
    if (this.mode !== 'survival') return false
    if (!this.vitals.hurt(type, damage, m.name || undefined, blow)) return false
    // v19：荆棘：谁打的谁疼（箭算射箭的骷髅）
    if (by && !by.dead) this.melee.afterAttack(postAttack(this.equipment, 'victim', { damage: type, direct: type === 'mob_attack', victim: 'player', attacker: by.kind }), by)
    if (by && !by.dead) this.animals.attackedBy(by) // v39：狼会帮忙
    if (from && this.vitals.hurtTime === 10) {
      let dx = from.x - this.player.pos.x
      let dz = from.z - this.player.pos.z
      while (dx * dx + dz * dz < 1e-4) {
        dx = (Math.random() - Math.random()) * 0.01
        dz = (Math.random() - Math.random()) * 0.01
      }
      this.knockback(0.4, dx, dz)
    }
    return true
  }

  /** 原版 LivingEntity.knockback：强度 × (1 - 击退抗性)，往 (dx, dz) 的反方向退 */
  private knockback(strength: number, dx: number, dz: number): void {
    const k = strength * (1 - this.knockbackResistance)
    if (k <= 0) return
    const p = this.player
    const l = Math.hypot(dx, dz)
    const v = p.velocity
    v.x = v.x / 2 - (dx / l) * k
    v.z = v.z / 2 - (dz / l) * k
    if (p.onGround) v.y = Math.min(0.4, v.y / 2 + k)
  }

  /** 被别的人拿东西打了一下（v42）：伤害不随难度变；knock 是附魔、疾跑多出来的那几级击退，往打的人看着的方向 */
  struckBy(by: Person, damage: number, knock: number, yaw: number): boolean {
    const at = by.player.pos
    if (!this.hurtByMob({ name: '' }, 'player_attack', damage, at, null, { at, by: { kind: 'player', mainHand: by.held?.item ?? null } })) return false
    this.vitals.lastAttacker = by.name
    if (knock > 0) this.knockback(knock * 0.5, Math.sin(yaw), -Math.cos(yaw))
    // 荆棘
    by.melee.thorned(postAttack(this.equipment, 'victim', { damage: 'player_attack', direct: true, victim: 'player', attacker: 'player' }), this)
    return true
  }
}

/** 能吃能喝的（v26：药水喝 32 tick，剩个空瓶，什么时候都能喝） */
const POTION_DRINK: FoodInfo = { nutrition: 0, saturation: 0, ticks: 32, canAlwaysEat: true, drink: true, remainder: GLASS_BOTTLE }
const edible = (st: ItemStack | null): FoodInfo | undefined => (!st ? undefined : st.item === 'minecraft:potion' ? POTION_DRINK : FOODS[st.item])
