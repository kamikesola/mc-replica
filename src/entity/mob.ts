import { wobble } from '../sound/bus'
import { broke } from '../sound/blocks'
import { idleCall, MobNoise } from '../sound/mobs'
import Player from '../player'
import type { Vehicle } from './vehicle'
import { attributeValue } from '../items/enchant'
import type { ItemStack } from '../items/items'
import type { ItemEntity } from '../items/entities'
import { livingTick, type LivingWorld } from '../player/living'
import { loadEffects, saveEffects, Vitals, type EffectsSave } from '../player/vitals'
import type { MoveInput } from '../control/movement'
import { AABB, type Vec3 } from '../control/physics'
import { BLOCK_OF, FLUID_KIND, FluidKind, NAME_BY_BLOCK } from '../terrain/blocks'
import { type Feet, findPath, standable, type PathNode } from './path'
import { tug } from './leash'
import { BABY_EYE, ENTITY_TYPES, HOLDING, isAnimalKind, type AnimalKind, type MobKind } from './types'

/**
 * 一只动物（v11）：猪、牛、羊、鸡。
 *
 * 身体和受伤直接用玩家那一套：Player（位置、速度、碰撞，fixedBody 换成这种动物的大小）+ Vitals（生命值、着火、溺水……），
 * 每 tick 调 v10.4 的 livingTick。不同的是输入：玩家的输入来自键盘，动物的来自 AI（下面的 goals）。
 *
 * AI 照原版的 Goal 系统写，每种动物的目标和优先级（数字小的先）：
 *   0 FloatGoal                 在水里往上游（每 tick 80% 的概率跳一下）
 *   1 PanicGoal                 挨打了、着火了：往随机方向跑（猪 1.25 倍速、牛 2 倍、羊 1.25、鸡 1.4）
 *   3 TemptGoal                 10 格内有玩家拿着它爱吃的：跟着走，离 2.5 格停下
 *   4 FollowParentGoal          小的跟着大的
 *   5 EatBlockGoal（只有羊）     低头吃草：草方块变泥土，剪过的毛长回来
 *   6 WaterAvoidingRandomStroll 隔一阵在 10 格内随便找个地方走过去，躲着水
 *   7 LookAtPlayerGoal          6 格内有玩家：2% 的概率看他一会儿
 *   8 RandomLookAroundGoal      2% 的概率随便看看
 * 同一时间“移动类”的目标只跑一个（优先级高的打断低的），“看”的目标也只跑一个。
 *
 * 不和原版逐 tick 一样：原版的随机数每只生物一个、寻路要复杂得多（见 path.ts），AI 本来就随机，对不上也没法对。
 */

let nextId = 1

export interface MobSave {
  kind: MobKind
  x: number
  y: number
  z: number
  yaw: number
  vx?: number
  vy?: number
  vz?: number
  health: number
  fire?: number
  air?: number
  /** < 0 是幼崽：还要多少 tick 长大；> 0 是生过宝宝以后的冷却（原版 Age） */
  age?: number
  /** v18：求爱还剩多少 tick（原版 InLove）、喂大了多少 tick（ForcedAge） */
  love?: number
  forcedAge?: number
  color?: number
  sheared?: boolean
  /** 鸡：还要多少 tick 下蛋 */
  eggTime?: number
  /** v20：苦力怕被雷劈过 */
  powered?: boolean
  /** v26：身上的药水效果、金心 */
  effects?: EffectsSave
  absorption?: number
  /** v27：史莱姆多大（1、2、4）；末影人手里的方块 */
  size?: number
  carried?: string
  /** v30：不会自己消失（雷劈出来的僵尸猪灵）；僵尸猪灵还记仇多少 tick */
  kept?: boolean
  anger?: number
  /** v31：身上的装备、猪灵的背包；在下界外面待了多久、永远不变；还记得什么（记忆 → 还剩多少 tick）；不会打猎 */
  gear?: Gear
  bag?: ItemStack[]
  away?: number
  immune?: boolean
  mind?: Record<string, number>
  cannotHunt?: boolean
  /** v32：猪圈里的疣猪兽，猪灵不打 */
  cannotBeHunted?: boolean
  /** v32：蛮兵的家 */
  home?: [number, number, number]
  /** v36：潜影贝贴着哪一面、壳开多大 */
  face?: number
  peek?: number
  /** v39：认主的（狼、猫）、狼铠和记仇、马的一切、不怕人的豹猫 */
  pet?: import('./tamable').PetSave
  wolf?: import('./wolf').WolfSave
  horse?: import('./horse').HorseSave
  camel?: import('./camel').CamelSave
  /** v49：猪、炽足兽：装了鞍；骑在上面的生物跟着它存 */
  saddled?: boolean
  riders?: MobSave[]
  trusting?: boolean
  /** v40：村民的一切；铁傀儡是不是玩家造的；僵尸村民还要多久治好 */
  villager?: import('../village/villager').VillagerSave
  golem?: { made: boolean; anger?: number }
  curing?: { left: number; by: string | null }
  /** v41：刚叫出来的凋灵还有多少 tick 伤不到 */
  invul?: number
  /** v51：拴绳牵在哪、别的生物怎么指着它（leash.ts） */
  tie?: string
  tag?: string
  llama?: import('./llama').LlamaSave
  /** v51：流浪商人：挂着什么、还待多久、想去哪；雪傀儡没戴南瓜 */
  trader?: import('../village/trader').TraderSave
  bare?: boolean
}

/** 手里、身上的东西（v31）。armor 的顺序和玩家的一样：脚、腿、胸、头。sure：捡来的，死了一定掉、不磨损 */
export interface Gear {
  main: ItemStack | null
  off: ItemStack | null
  armor: (ItemStack | null)[]
  sure: Partial<Record<'main' | 'off' | number, boolean>>
}
export const emptyGear = (): Gear => ({ main: null, off: null, armor: [null, null, null, null], sure: {} })

/** 羊毛的 16 种颜色（原版 DyeColor 的顺序） */
export const DYE = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'] as const

/** 原版 Sheep.getRandomSheepColor：白 81.836%、黑灰浅灰各 5%、棕 3%、粉 0.164% */
export function randomSheepColor(r = Math.random()): number {
  const i = Math.floor(r * 100)
  if (i < 5) return 15
  if (i < 10) return 7
  if (i < 15) return 8
  if (i < 18) return 12
  return Math.random() * 500 < 1 ? 6 : 0
}

/** 恐慌、被诱惑、闲逛时的速度系数（原版 registerGoals 里的数） */
const SPEED: Partial<Record<AnimalKind, { panic: number; tempt: number; stroll: number; parent: number }>> = {
  pig: { panic: 1.25, tempt: 1.2, stroll: 1.0, parent: 1.1 },
  cow: { panic: 2.0, tempt: 1.25, stroll: 1.0, parent: 1.25 },
  sheep: { panic: 1.25, tempt: 1.1, stroll: 1.0, parent: 1.1 },
  chicken: { panic: 1.4, tempt: 1.0, stroll: 1.0, parent: 1.1 }
}

/** 玩家（生物眼里的）：在哪、手上拿着什么；v11.1：怪物能不能把他当目标（活着、不是创造模式） */
export interface MobPlayer {
  x: number
  y: number
  z: number
  eyeY: number
  held: string | null
  /** v38：副手 */
  off?: string | null
  alive: boolean
  /** 怪物会不会打他（原版 TargetingConditions：活着、不是创造 / 旁观模式） */
  targetable?: boolean
  /** 潜行：怪物发现他的距离 × 0.8（原版 getVisibilityPercent） */
  sneaking?: boolean
  /** v26：隐身；穿着几件盔甲（0..4）：隐身了盔甲还是看得见；头上戴着什么 */
  invisible?: boolean
  armorPieces?: number
  head?: string | null
  width?: number
  height?: number
  /** v27：往哪看（单位向量）、还剩多少血、身上有什么效果、怎么动（末影人看他是不是盯着自己，女巫看该扔哪瓶药） */
  look?: Vec3
  health?: number
  velocity?: Vec3
  hasEffect?(id: string): boolean
  /** v31：穿着金盔甲（猪灵看它）；击退抗性 */
  gold?: boolean
  knockbackResistance?: number
  /** v39：叫什么（认主的动物记这个）；睡着了多久（tick），醒着是 undefined */
  id?: string
  sleeping?: number
  /** 睡了多久，刚醒的时候还在（原版 getSleepTimer） */
  slept?: number
  /** v39：谁打了他、他打了谁（100 tick 内），at 是第几 tick：他的狼会去帮忙 */
  attacker?: { who: Mob; at: number } | null
  struck?: { who: Mob; at: number } | null
}

const HEADS: Record<string, string> = { 'minecraft:zombie_head': 'zombie', 'minecraft:skeleton_skull': 'skeleton', 'minecraft:creeper_head': 'creeper' }

/**
 * 多远能发现他，打几折（原版 LivingEntity.getVisibilityPercent）：潜行 × 0.8；
 * 隐身 × 0.7 × 穿了几件盔甲 / 4（一件不穿也按 0.1 算）；戴着同类的头 × 0.5
 */
export function visibility(p: Pick<MobPlayer, 'sneaking' | 'invisible' | 'armorPieces' | 'head'>, seer?: string): number {
  let k = p.sneaking ? 0.8 : 1
  if (p.invisible) k *= 0.7 * Math.max(Math.fround((p.armorPieces ?? 0) / 4), Math.fround(0.1))
  if (p.head && HEADS[p.head] === seer) k *= 0.5
  return k
}

/** 动物能看到的世界：方块、玩家在哪、他手上拿着什么 */
export interface MobWorld extends LivingWorld {
  player: MobPlayer | null
  /** 方块变了（羊吃草） */
  setBlock(x: number, y: number, z: number, state: number): void
  grass: { tall: number; dirt: number }
  /** 掉东西（鸡下蛋） */
  drop(item: string, x: number, y: number, z: number): void
  random(): number
  /** 附近（8 格内）同种的大动物（幼崽跟着它走） */
  adultNear(m: Mob): { x: number; y: number; z: number } | null
  /** v18：求爱（只有动物的测试里可以没有） */
  love?: {
    /** 8 格内能和它生宝宝的同种动物，挑最近的（原版 BreedGoal.getFreePartner） */
    mate(m: Mob): Mob | null
    /** 生宝宝 */
    breed(a: Mob, b: Mob): void
  }
  /** v18：冒小心心 / 绿色的星星（只管画） */
  sparkle?(m: Mob, kind: 'heart' | 'happy' | 'smoke' | 'angry', n: number): void
  /** v11.1：怪物要的（光照、时间、难度、打玩家、射箭、爆炸），见 monster.ts。只有动物的测试里可以没有 */
  hostile?: import('./monster').HostileWorld
  /** v27：游戏规则 mobGriefing 关了：生物不改方块（羊吃草、末影人搬方块、苦力怕炸坑） */
  griefing?: boolean
  /** v27：这个范围里除了 except 还有别的生物、矿车吗（末影人放方块之前看） */
  crowded?(box: AABB, except: Mob): boolean
  /** v31：这个范围里的生物、掉在地上的东西 */
  nearMobs?(box: AABB): Mob[]
  items?(box: AABB): ItemEntity[]
  /** v31：原版 dimension_type 的 piglin_safe：下界是 true；猪灵、疣猪兽在别处会变 */
  piglinSafe?: boolean
  /** v31：世界跑了多少 tick */
  gameTime?: number
  /** v31：扔一个东西出去；掉在脚下 */
  toss?(st: ItemStack, from: Vec3, velocity: Vec3): void
  spill?(st: ItemStack, at: Vec3, lasting?: boolean): void
  /** v31：和猪灵换东西，换来什么 */
  barter?(m: Mob, paid: ItemStack): ItemStack[]
  /** v39：要认主了，返回 false 就不认（mod 拦下了） */
  mayTame?(m: Mob): boolean
  /** v39：这个箱子有人开着吗 */
  opened?(x: number, y: number, z: number): boolean
  /** v39：一天过了多少（0..1，原版 getTimeOfDay：0 是正午） */
  timeOfDay?: number
  /** v40：村子（床、工作方块、钟都在哪；现在几点……），见 village/village.ts。没有村民的测试里可以没有 */
  village?: import('../village/village').VillageWorld
  /** v39：猫叼来一样东西，放在这里 */
  gift?(at: Vec3): void
  /** v41：到处都听得见的一声（凋灵出来了） */
  boom?(sound: string): void
  /** v51：这一格是空的、铺得住就铺一层雪 */
  settle?(x: number, y: number, z: number): void
  /** v51：拴绳的另一头在哪；没有了是 null。fresh：这根绳子刚从存档里回来 */
  holder?(tie: string, fresh: boolean): import('./leash').Holder | null
  /** v41：凋灵在这里弄死了一个：种一朵凋灵玫瑰，种不下就掉一朵 */
  grave?(at: Vec3): void
}

export interface HurtBy {
  from?: { x: number; z: number }
  byPlayer?: boolean
  by?: string
  /** v27：药水瓶砸的（末影人躲得开；水瓶躲不开）：里面是水还是别的 */
  potion?: 'water' | 'other'
  /** v31：哪只生物打的 */
  byMob?: Mob
  /** v36：潜影贝的导弹打的 */
  bullet?: boolean
}

type Goal = 'panic' | 'breed' | 'tempt' | 'parent' | 'eat' | 'stroll' | null

export class Mob {
  readonly id = nextId++
  readonly body = new Player()
  readonly vitals = new Vitals()
  /** 身体朝向（原版 yRot / yBodyRot，角度，0 朝南、顺时针） */
  yaw = 0
  prevYaw = 0
  /** 头的朝向、抬头低头（原版 yHeadRot、xRot） */
  headYaw = 0
  prevHeadYaw = 0
  pitch = 0
  prevPitch = 0
  /** 走路动画（原版 WalkAnimationState：position 是腿摆动的相位，speed 是幅度） */
  walkPos = 0
  walkSpeed = 0
  prevWalkSpeed = 0
  /** < 0 是幼崽（数到 0 长大）；> 0 是刚生过宝宝，数到 0 才能再生（v18） */
  age = 0
  /** v18：求爱还剩多少 tick（原版 inLove：喂一次 600） */
  love = 0
  /** v18：喂大了多少 tick（原版 forcedAge）：不是自己长大、而是“催熟”到 0 的那一下，会变成这么长的冷却时间 */
  forcedAge = 0
  /** v18：喂幼崽以后冒绿星星还剩几 tick（原版 forcedAgeTimer） */
  private happyTicks = 0
  /** v18：正在找的对象、在一起多久了 */
  private mate: Mob | null = null
  private loveTime = 0
  color = 0
  sheared = false
  /** v20：被雷劈过的苦力怕（原版 powered）：爆炸半径翻倍，炸死的怪物掉头 */
  powered = false
  /** 羊吃草的动画（原版 eatAnimationTick：40 → 0） */
  eatTick = 0
  eggTime = 6000
  /** 鸡扑翅膀（原版 flap / flapSpeed） */
  flap = 0
  prevFlap = 0
  flapSpeed = 0
  prevFlapSpeed = 0
  /** 死了以后的倒地动画（原版 deathTime，到 20 消失） */
  deathTime = 0
  /** 最近一次被玩家打了多久了（原版 lastHurtByMob 100 tick 内恐慌；lastHurtByPlayerTime 100 tick 内死了算“被玩家杀死”） */
  hurtByPlayer = -1
  /** 最近一次被玩家或者怪物（箭、爆炸）伤到多久了：动物恐慌看它 */
  hurtByMob = -1
  /** v41：最后打它的那只 */
  private lastMob: Mob | null = null
  /** 倒地动画放完了，可以删掉了 */
  removed = false
  /** v19：最后被玩家用什么打的（抢夺、火焰附加掉熟肉看它） */
  hitWith: { weapon: ItemStack | null; melee: boolean } | null = null
  /** 死了以后掉过东西了 */
  looted = false
  /** v31：手里、身上的东西；null 是这种生物固定拿着 HOLDING 里的 */
  gear: Gear | null = null
  /** v31：要变成别的了（EntityManager 换） */
  becoming: MobKind | null = null

  /** v37：嗓子和脚步 */
  readonly noise: MobNoise

  protected goal: Goal | string = null
  protected goalTicks = 0
  protected path: PathNode[] | null = null
  protected speedMod = 1
  protected lookTarget: { x: number; y: number; z: number } | null = null
  protected lookTicks = 0
  private stuckTicks = 0
  private lastPathDist = Infinity

  constructor(
    readonly kind: MobKind,
    x: number,
    y: number,
    z: number,
    yaw = 0
  ) {
    const t = ENTITY_TYPES[kind]
    this.body.fixedBody = { width: t.width, height: t.height, eye: t.eyeHeight }
    this.body.beast = true
    this.body.pos = { x, y, z }
    this.body.prevPos = { x, y, z }
    this.vitals.isPlayer = false
    this.vitals.fireImmuneTicks = 1
    // 鸡摔不伤（原版 Chicken.causeFallDamage 直接返回 false）
    this.vitals.fallDamageImmune = /^(chicken|blaze|magma_cube|ghast|cat|ocelot|iron_golem)$/.test(kind)
    this.vitals.fireImmune = t.fireImmune ?? false // v29
    this.vitals.fireTicks = -1
    // v26：治疗药水打亡灵会疼；蜘蛛不怕中毒
    this.vitals.undead = /^(zombie|zombie_villager|skeleton|zombified_piglin|wither_skeleton|zoglin|wither)$/.test(kind)
    if (kind === 'spider') this.vitals.immuneTo = ['poison']
    if (kind === 'wither_skeleton') this.vitals.immuneTo = ['wither'] // v30
    this.vitals.maxHealth = t.attributes!.max_health
    this.vitals.health = t.health ?? this.vitals.maxHealth
    this.yaw = this.prevYaw = this.headYaw = this.prevHeadYaw = yaw
    // v18：受伤就没心情了（原版 Animal.actuallyHurt → resetLove）
    this.vitals.onHurt = () => (this.love = 0)
    // v49：挨打的时候腿蹬一下（原版 hurtServer 里的 walkAnimation.setSpeed）
    this.vitals.onFlinch = () => void (this.walkSpeed = 1.5)
    if (kind === 'chicken') this.eggTime = 6000 + Math.floor(Math.random() * 6000)
    this.noise = this.body.noise = new MobNoise(this)
    this.vitals.onCry = (_type, died) => this.noise.cry(died)
  }

  /** v37：平常怎么叫：看心情（末影人、猪灵……）；null 不出声 */
  get mood(): string | null {
    return idleCall(this.kind)
  }

  /** v20：被雷劈了（原版 Entity.thunderHit）：点着（已经着火的多烧 1 tick）、5 点伤害；苦力怕变成闪电苦力怕 */
  thunderHit(): void {
    const v = this.vitals
    if (++v.fireTicks === 0) v.ignite(160)
    this.hurtBy('lightning_bolt', 5)
    if (this.kind === 'creeper') this.powered = true
  }

  get type() {
    return ENTITY_TYPES[this.kind]
  }

  get isBaby(): boolean {
    return this.age < 0
  }

  /** 幼崽身体一半大（原版 AgeableMob 的 getScale：0.5） */
  get scale(): number {
    return this.isBaby ? 0.5 : 1
  }

  /** movement_speed 属性（小僵尸更快，见 monster.ts） */
  get movementSpeed(): number {
    // v19：缓慢（节肢杀手）每级 −15%；v26：迅捷每级 +20%
    return Math.max(0, attributeValue(this.vitals.effectMods, 'movement_speed', this.type.attributes!.movement_speed))
  }

  get dead(): boolean {
    return this.vitals.dead
  }

  /** 占的地方（v36：潜影贝的会跟着壳长） */
  get box(): AABB {
    return AABB.body(this.pos, this.body.body.width, this.body.body.height)
  }

  get pos() {
    return this.body.pos
  }

  /** 坐在哪（v25 矿车，v38 船）；位置由车船定，见 fleet.ts */
  riding: Vehicle | null = null
  /** 刚下车：还要多少 tick 才会再被捎上（原版 boardingCooldown） */
  boardingCooldown = 0

  // ---------------------------------------------------------------- 拴绳（v51，leash.ts）

  /** 牵在哪；别的东西指着它用的记号 */
  tie: string | null = null
  tag: string | null = null
  /** 找到过牵着它的那一头没有：> 0 找到过；<= 0 是读档以后等了多久 */
  tieFor = 0
  private heelTo = ''
  /** 跟着走的那条路；闲逛的念头换过了就不是它了 */
  private heelPath: unknown = null
  private heelAt = 0
  /** 绳子牵着它，离那头 d 格（原版 handleLeashAtDistance） */
  pulled(_d: number): void {}
  /** 跟着走多快 */
  protected readonly heelPace: number = 1
  /** 离得不远：自己跟上来，离 2 格站住（原版 closeRangeLeashBehaviour） */
  heel(world: MobWorld, to: Vec3, d: number): void {
    if (this.panicking) return
    const k = Math.max(d - 2, 0) / (d || 1)
    const p = this.pos
    const t = { x: Math.floor(p.x + (to.x - p.x) * k), y: Math.floor(p.y + (to.y - p.y) * k + 0.01), z: Math.floor(p.z + (to.z - p.z) * k) }
    if (k === 0) return void (this.path = null)
    // 还是去那一格就接着走；走不到的隔一阵再找路
    const key = `${t.x},${t.y},${t.z}`
    if (key === this.heelTo && this.path === this.heelPath && (this.path?.length || ++this.heelAt < 10)) return
    this.heelTo = key
    this.heelAt = 0
    this.navigate(world, t, this.heelPace)
    this.heelPath = this.path
  }

  /** v48：这一刻不动：停在这儿，画面不往前猜 */
  hold(): void {
    this.body.prevPos = { ...this.body.pos }
    this.prevYaw = this.yaw
    this.prevHeadYaw = this.headYaw
    this.prevPitch = this.pitch
    this.prevWalkSpeed = this.walkSpeed
  }

  // ---------------------------------------------------------------- 每 tick

  tick(world: MobWorld): void {
    const b = this.body
    const v = this.vitals
    this.prevYaw = this.yaw
    this.prevHeadYaw = this.headYaw
    this.prevPitch = this.pitch
    this.prevWalkSpeed = this.walkSpeed
    if (this.boardingCooldown > 0) this.boardingCooldown--
    // v25：坐着的走不动，也不会摔
    if (this.riding) {
      b.velocity.x = b.velocity.y = b.velocity.z = 0
      v.fallDistance = 0
    }
    // 幼崽长大（只有动物：小僵尸不会长大）
    if (this.loves) {
      if (this.age < 0) {
        this.age++
        if (this.age === 0) this.syncBody()
      } else if (this.age > 0) this.age--
      // v18：求爱：每 10 tick 冒一颗心
      if (this.age !== 0) this.love = 0
      if (this.love > 0 && --this.love % 10 === 0) world.sparkle?.(this, 'heart', 1)
      if (this.happyTicks > 0 && this.happyTicks-- % 4 === 0) world.sparkle?.(this, 'happy', 1)
    }
    if (this.hurtByPlayer >= 0 && ++this.hurtByPlayer > 100) this.hurtByPlayer = -1
    if (this.hurtByMob >= 0 && ++this.hurtByMob > 100) this.hurtByMob = -1

    if (this.tie) tug(this, world)
    this.noise.tick()
    const input: MoveInput = { forward: 0, left: 0, jump: false, sneak: false, sprint: false, yaw: 0 }
    b.mobSpeed = 0
    this.beforeAi(world)
    if (!v.dead) this.ai(world, input)
    // 我们的移动代码用玩家的朝向（弧度，0 朝北）；原版 yRot 是角度，0 朝南
    input.yaw = Math.PI - (this.yaw * Math.PI) / 180
    livingTick(b, v, input, this.ground(world))

    // 鸡：下落很慢（原版 Chicken.aiStep：往下掉时速度 ×0.6），扑翅膀
    if (this.kind === 'chicken') {
      this.prevFlap = this.flap
      this.prevFlapSpeed = this.flapSpeed
      this.flapSpeed += (b.onGround ? -1 : 4) * 0.3
      this.flapSpeed = Math.min(Math.max(this.flapSpeed, 0), 1)
      if (!b.onGround && b.velocity.y < 0) b.velocity.y *= 0.6
      this.flap += this.flapSpeed * 2
      if (!v.dead && !this.isBaby && --this.eggTime <= 0) {
        this.noise.at('chicken.egg', 1, wobble(0.2))
        world.drop('minecraft:egg', b.pos.x, b.pos.y, b.pos.z)
        this.eggTime = 6000 + Math.floor(world.random() * 6000)
      }
    }

    // 走路动画（原版 LivingEntity.calculateEntityAnimation）：这一 tick 水平走了多远 × 4，最多 1，慢慢追上去
    const moved = Math.hypot(b.pos.x - b.prevPos.x, b.pos.z - b.prevPos.z)
    this.walkSpeed += (Math.min(moved * 4, 1) - this.walkSpeed) * 0.4
    this.walkPos += this.walkSpeed

    if (this.eatTick > 0) this.eatTick--
    this.afterTick(world)
    if (v.dead && this.deathTime === 0 && this.hurtByPlayer < 0 && this.hurtByMob >= 0) this.lastMob?.killed(this.pos) // v41：算谁弄死的
    if (v.dead && ++this.deathTime >= 20) this.removed = true
  }

  /** v49：它脚下的地：炽足兽踩得住岩浆 */
  protected ground<W extends LivingWorld>(world: W): W {
    return world
  }
  /** v11.1：怪物在 AI 之前要做的（被太阳晒着火、苦力怕膨胀……） */
  protected beforeAi(_world: MobWorld): void {}
  /** v11.1：移动之后（蜘蛛贴墙就爬） */
  protected afterTick(_world: MobWorld): void {}

  /** 幼崽长大了：碰撞箱变大 */
  syncBody(): void {
    const t = this.type
    const s = this.scale
    this.body.fixedBody = { width: t.width * s, height: t.height * s, eye: this.isBaby ? (BABY_EYE[this.kind] ?? t.eyeHeight * s) : t.eyeHeight * s }
  }

  // ---------------------------------------------------------------- AI

  protected ai(world: MobWorld, input: MoveInput): void {
    const b = this.body
    const sp = SPEED[this.kind as AnimalKind]!
    const r = world.random
    const p = world.player

    // 0. 在水里：往上游（原版 FloatGoal：水深超过“跳的阈值”就 80% 的概率按跳）
    if (b.inWater && b.waterHeight > (b.body.eye < 0.4 ? 0.2 : 0.4) && r() < 0.8) input.jump = true

    // 1. 恐慌：挨了玩家的打（100 tick 内）、着火了
    const panic = this.panicking
    // 2. 求爱（v18）：在 8 格内找对象；找到了就一直是他，直到他不想了、跑了，或者 120 tick 还没成
    if (panic || this.love <= 0) this.mate = null
    else if (this.goal === 'breed' && this.mate) {
      if (this.mate.dead || this.mate.removed || this.mate.love <= 0 || this.loveTime >= 120 || this.mate.panicking) this.mate = null
    } else this.mate = world.love?.mate(this) ?? null
    // 3. 被诱惑：10 格内的玩家手上拿着爱吃的
    const food = this.type.food ?? []
    const tasty = (item: string | null | undefined) => !!item && (food.includes(item) || (this.kind === 'pig' && item === 'minecraft:carrot_on_a_stick'))
    const temptedBy = p && p.alive && (tasty(p.held) || tasty(p.off)) && dist2(b.pos, p) < 100 ? p : null

    let want: Goal = null
    if (panic) want = 'panic'
    else if (this.mate) want = 'breed'
    else if (temptedBy) want = 'tempt'
    else if (this.goal && this.goal !== 'panic' && this.goal !== 'breed' && this.goal !== 'tempt') want = this.goal as Goal
    // 有了更重要的目标，打断现在的
    if (want !== this.goal) {
      this.goal = want
      this.goalTicks = 0
      this.loveTime = 0
      this.path = null
    }

    if (this.goal === 'panic') {
      if (!this.path || this.path.length === 0) {
        const t = this.randomPos(world, 5, 4, false)
        if (t) this.navigate(world, t, sp.panic)
      }
    } else if (this.goal === 'breed' && this.mate) {
      const o = this.mate
      this.lookAt(o.pos.x, o.pos.y + o.body.body.eye, o.pos.z)
      if (this.goalTicks % 10 === 0) this.navigate(world, { x: Math.floor(o.pos.x), y: Math.floor(o.pos.y), z: Math.floor(o.pos.z) }, 1)
      // 原版 60 tick 以后、离得不到 3 格就生
      if (++this.loveTime >= 60 && dist2(b.pos, o.pos) < 9) world.love!.breed(this, o)
    } else if (this.goal === 'tempt' && temptedBy) {
      this.lookAt(temptedBy.x, temptedBy.eyeY, temptedBy.z)
      if (dist2(b.pos, temptedBy) < 6.25) this.path = null
      else if (this.goalTicks % 10 === 0 || !this.path) this.navigate(world, { x: Math.floor(temptedBy.x), y: Math.floor(temptedBy.y), z: Math.floor(temptedBy.z) }, sp.tempt)
    } else if (this.goal === 'eat') {
      // 羊低头吃草（原版 EatBlockGoal：40 tick，第 4 tick 吃掉）
      if (this.goalTicks === 36) this.eatGrass(world)
      if (this.goalTicks >= 40) this.goal = null
    } else if (this.goal === 'stroll' || this.goal === 'parent') {
      if (!this.path || this.path.length === 0 || this.goalTicks > 200) this.goal = null
    } else {
      // 没事干：按概率挑一个
      if (this.isBaby && r() < 0.025) {
        const parent = world.adultNear(this)
        if (parent && dist2(b.pos, parent) > 9) {
          this.goal = 'parent'
          this.navigate(world, { x: Math.floor(parent.x), y: Math.floor(parent.y), z: Math.floor(parent.z) }, sp.parent)
        }
      }
      // 羊：成年 1/1000、幼崽 1/50 的概率吃草（脚下是草方块或者站在草丛里）
      if (!this.goal && this.kind === 'sheep' && r() < (this.isBaby ? 1 / 50 : 1 / 1000) && this.grassUnder(world)) {
        this.goal = 'eat'
        this.eatTick = 40
        this.path = null
      }
      // 闲逛：原版每 120 tick 一次的概率（goal 每 2 tick 跑一次，所以是 1/60）
      if (!this.goal && r() < 1 / 120) {
        const t = this.randomPos(world, 10, 7, true)
        if (t) {
          this.goal = 'stroll'
          this.navigate(world, t, sp.stroll)
        }
      }
    }
    this.goalTicks++

    // 看：被诱惑时已经看着玩家了；否则 2% 的概率看 6 格内的玩家，或者随便看看
    if (this.goal !== 'tempt' && this.goal !== 'breed') {
      if (this.lookTicks > 0) {
        this.lookTicks--
        if (this.lookTarget) this.lookAt(this.lookTarget.x, this.lookTarget.y, this.lookTarget.z)
      } else if (r() < 0.02) {
        if (p && p.alive && dist2(b.pos, p) < 36) {
          this.lookTarget = { x: p.x, y: p.eyeY, z: p.z }
          this.lookTicks = 40 + Math.floor(r() * 40)
        } else {
          const a = r() * Math.PI * 2
          this.lookTarget = { x: b.pos.x + Math.cos(a), y: b.pos.y + b.body.eye, z: b.pos.z + Math.sin(a) }
          this.lookTicks = 20 + Math.floor(r() * 20)
        }
      } else this.lookTarget = null
    }

    this.followPath(input)
    // 头跟着身体转回来（原版 BodyRotationControl / LookControl 没目标时）
    if (!this.lookTarget && this.goal !== 'tempt' && this.goal !== 'breed') this.headYaw = approachDeg(this.headYaw, this.yaw, 10)
    this.pitch = this.goal === 'eat' ? 0 : this.pitch
  }

  /** 头转向一个点（原版 LookControl：每 tick 最多转 10°，抬头低头最多 40°，头和身体最多差 75°） */
  protected lookAt(x: number, y: number, z: number, maxYaw = 10, maxPitch = 40): void {
    const b = this.body
    const dx = x - b.pos.x
    const dy = y - (b.pos.y + b.body.eye)
    const dz = z - b.pos.z
    const yaw = (Math.atan2(dz, dx) * 180) / Math.PI - 90
    const pitch = -(Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI
    this.headYaw = approachDeg(this.headYaw, yaw, maxYaw)
    this.pitch = Math.min(Math.max(approach(this.pitch, pitch, maxPitch), -40), 40)
    const rel = wrapDeg(this.headYaw - this.yaw)
    if (Math.abs(rel) > this.neck) this.headYaw = this.yaw + Math.sign(rel) * this.neck
  }
  /** 头和身体最多差多少度（原版 getMaxHeadYRot） */
  protected readonly neck: number = 75

  private grassUnder(world: MobWorld): boolean {
    const p = this.body.pos
    const x = Math.floor(p.x)
    const y = Math.floor(p.y)
    const z = Math.floor(p.z)
    const at = NAME_BY_BLOCK[BLOCK_OF[world.block(x, y, z)]]
    const below = NAME_BY_BLOCK[BLOCK_OF[world.block(x, y - 1, z)]]
    return at === 'minecraft:short_grass' || below === 'minecraft:grass_block'
  }

  /** 吃草：站在草丛里就吃掉草丛，否则脚下的草方块变泥土；毛长回来，幼崽长大一点（原版 Sheep.ate） */
  private eatGrass(world: MobWorld): void {
    const p = this.body.pos
    const x = Math.floor(p.x)
    const y = Math.floor(p.y)
    const z = Math.floor(p.z)
    const set = (x: number, y: number, z: number, s: number) => {
      if (world.griefing === false) return // 不让改方块的时候，毛照样长
      broke(x, y, z, world.block(x, y, z)) // v37
      world.setBlock(x, y, z, s)
    }
    if (NAME_BY_BLOCK[BLOCK_OF[world.block(x, y, z)]] === 'minecraft:short_grass') set(x, y, z, 0)
    else if (NAME_BY_BLOCK[BLOCK_OF[world.block(x, y - 1, z)]] === 'minecraft:grass_block') set(x, y - 1, z, world.grass.dirt)
    else return
    this.sheared = false
    if (this.isBaby) this.ageUp(60, false)
  }

  // ---------------------------------------------------------------- 繁殖（v18）

  /** 在恐慌吗（原版 isPanicking）：挨了打 100 tick 内、着火 */
  get panicking(): boolean {
    return this.hurtByMob >= 0 || this.vitals.onFire
  }

  /** 是爱吃的吗（原版 isFood） */
  likes(item: string | undefined): boolean {
    return !!item && !!this.type.food?.includes(item)
  }

  /** 喂一口（原版 Animal.mobInteract）：大的开始求爱，小的长大一点（剩下时间的 10%）。不想吃返回 false */
  feed(world?: MobWorld): boolean {
    if (!this.loves || this.dead) return false
    if (this.age === 0 && this.love <= 0) {
      this.love = 600
      world?.sparkle?.(this, 'heart', 7)
      return true
    }
    if (!this.isBaby) return false
    this.ageUp(feedSeconds(-this.age), true)
    return true
  }

  /** 催熟（原版 AgeableMob.ageUp）：最多到 0。forced（喂的）记下来，之后催熟到 0 的那一下变成冷却时间 */
  ageUp(seconds: number, forced: boolean): void {
    const from = this.age
    this.age = Math.min(0, from + seconds * 20)
    if (forced) {
      this.forcedAge += this.age - from
      if (this.happyTicks === 0) this.happyTicks = 40
    }
    if (this.age === 0) {
      this.age = this.forcedAge
      this.syncBody()
    }
  }

  /** 死的时候给多少经验（原版 getBaseExperienceReward）：动物 1..3，幼崽没有；怪物见 monster.ts */
  xpReward(random: () => number): number {
    return this.isBaby ? 0 : 1 + Math.floor(random() * 3)
  }

  /**
   * 随便找个地方（原版 DefaultRandomPos / LandRandomPos）：试 10 次，水平 ±h、竖直 ±v 内随机一点，
   * 往下找能站的地方；挑“走路价值”最高的（动物：脚下是草方块最好；怪物：越暗越好）。avoidWater：不选水里的点
   */
  protected randomPos(world: MobWorld, h: number, v: number, avoidWater: boolean): PathNode | null {
    const { body: b, feet } = this.steers ?? this
    const r = world.random
    let best: PathNode | null = null
    let bestScore = -Infinity
    for (let i = 0; i < 10; i++) {
      const x = Math.floor(b.pos.x) + Math.floor(r() * (2 * h + 1)) - h
      let y = Math.floor(b.pos.y) + Math.floor(r() * (2 * v + 1)) - v
      const z = Math.floor(b.pos.z) + Math.floor(r() * (2 * h + 1)) - h
      let ok = false
      for (let k = 0; k < 2 * v && !ok; k++, y--) ok = (feet?.standable ?? standable)(world, x, y, z, b.body.height)
      if (!ok) continue
      y++
      if (avoidWater && FLUID_KIND[world.block(x, y, z)] !== FluidKind.none) continue
      const score = this.walkValue(world, x, y, z)
      if (score > bestScore) {
        best = { x, y, z }
        bestScore = score
      }
    }
    return best
  }

  /** 原版 PathfinderMob.getWalkTargetValue：动物脚下是草方块 10，否则 0（怪物在 monster.ts 里按亮度） */
  protected walkValue(world: MobWorld, x: number, y: number, z: number): number {
    return NAME_BY_BLOCK[BLOCK_OF[world.block(x, y - 1, z)]] === 'minecraft:grass_block' ? 10 : 0
  }

  /** v49：什么地方站得住、过得去，不写就是普通的（path.ts 的 onLava） */
  protected readonly feet?: Feet
  /** v40：会开木门（村民） */
  protected readonly opensDoors: boolean = false

  /** v49：骑在一只能骑的生物上、坐在最前面：是它在带路（僵尸猪灵骑着炽足兽，原版 getControlledVehicle） */
  get steers(): Mob | null {
    const on = this.riding
    return on instanceof Mob && on.riders[0] === this ? on : null
  }
  /** v49：背上最前面坐着一只生物：听它的，自己不拿主意 */
  get led(): boolean {
    return (this as { riders?: object[] }).riders?.[0] instanceof Mob
  }

  protected navigate(world: MobWorld, to: PathNode, speed: number, maxNodes?: number): boolean {
    const { body: b, feet } = this.steers ?? this
    const from = { x: Math.floor(b.pos.x), y: Math.floor(b.pos.y + 0.01), z: Math.floor(b.pos.z) }
    this.path = findPath(world, from, to, b.body.height, maxNodes, { doors: this.opensDoors, feet })
    this.speedMod = speed
    this.stuckTicks = 0
    this.lastPathDist = Infinity
    return this.path !== null && this.path.length > 0
  }

  /** v29：不找路，直接朝那一点去（原版 MoveControl.setWantedPosition） */
  protected moveStraight(x: number, y: number, z: number, speed: number): void {
    this.path = [{ x: x - 0.5, y, z: z - 0.5 }]
    this.speedMod = speed
    this.stuckTicks = 0
  }

  /**
   * 沿着路径走（原版 PathNavigation + MoveControl）：朝下一个点转身（每 tick 最多 90°），
   * 速度 = 系数 × movement_speed 属性；下一个点比脚高 0.6 格以上就跳；到了（水平距离小于半个身宽）就看下一个点。
   * 100 tick 没靠近就放弃
   */
  protected followPath(input: MoveInput): void {
    // v49：路是给底下那只走的
    const on = this.steers
    if (on) return void ((on.path = this.path), (on.speedMod = this.speedMod))
    const b = this.body
    const path = this.path
    if (!path || path.length === 0) return
    const w = b.body.width
    const reach = w > 0.75 ? w / 2 : 0.75 - w / 2
    let n = path[0]
    while (n && Math.abs(n.x + 0.5 - b.pos.x) < reach && Math.abs(n.z + 0.5 - b.pos.z) < reach && Math.abs(n.y - b.pos.y) < 1) {
      path.shift()
      n = path[0]
    }
    if (!n) return
    const dx = n.x + 0.5 - b.pos.x
    const dz = n.z + 0.5 - b.pos.z
    const dy = n.y - b.pos.y
    const d = Math.hypot(dx, dz) + Math.abs(dy)
    if (d < this.lastPathDist - 0.01) {
      this.lastPathDist = d
      this.stuckTicks = 0
    } else if (++this.stuckTicks > 100) {
      this.path = null
      return
    }
    const target = (Math.atan2(dz, dx) * 180) / Math.PI - 90
    this.yaw = approachDeg(this.yaw, target, 90)
    this.headYaw = approachDeg(this.headYaw, this.yaw, 30)
    const speed = this.speedMod * this.movementSpeed
    b.mobSpeed = Math.fround(speed)
    input.forward = speed
    // v50：迈得上去的不跳（骆驼一步一格半）
    if ((dy > Math.max(0.6, b.stepHeight) && dx * dx + dz * dz < Math.max(1, w)) || (b.horizontalCollision && b.onGround)) input.jump = true
  }

  // ---------------------------------------------------------------- 挨打

  /**
   * 被玩家打（原版 LivingEntity.hurtServer 的击退部分）：受伤了就往远离玩家的方向击退 0.4，
   * 另外武器 / 疾跑带的击退 strength 也加上（原版 knockback：水平速度减半再加，在地上竖直速度至少 0.4）
   */
  hurtByPlayerAttack(amount: number, from: { x: number; z: number }, extraKnockback: number, yawRad: number): boolean {
    if (!this.hurtBy('player_attack', amount, { from, byPlayer: true })) return false
    // 原版 Player.attack：疾跑一击 +1 的击退，方向是玩家的朝向
    if (extraKnockback > 0) this.knockback(extraKnockback * 0.5, Math.sin(yawRad), -Math.cos(yawRad))
    return true
  }

  /**
   * 受伤（v11.1 通用：玩家打、箭射、爆炸……）。from：击退从哪个方向来（原版用攻击者的位置；箭是箭飞的反方向）；
   * 没有 from 就不击退（爆炸的伤害类型不带击退，爆炸自己推）。byPlayer：算“被玩家打的”（动物恐慌、怪物还手、掉稀有物品）
   */
  hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    if (!this.vitals.hurt(type, amount, opts.by)) return false
    // 无敌时间里补的差值（不是新的一击）不击退（原版 hurtServer 的 flag1）
    const fresh = this.vitals.hurtTime === 10
    if (opts.byPlayer) this.hurtByPlayer = 0
    if (opts.byPlayer || opts.by) this.hurtByMob = 0
    if (opts.byMob) this.lastMob = opts.byMob
    this.onHurt(opts.byPlayer ?? false, !!(opts.byPlayer || opts.by), opts.byMob)
    if (opts.from && fresh) {
      let dx = opts.from.x - this.body.pos.x
      let dz = opts.from.z - this.body.pos.z
      while (dx * dx + dz * dz < 1e-4) {
        dx = (Math.random() - Math.random()) * 0.01
        dz = (Math.random() - Math.random()) * 0.01
      }
      this.knockback(0.4, dx, dz)
    }
    return true
  }

  /** 受伤以后：动物被打了要跑（重新挑目标）；怪物在 monster.ts 里还手 */
  protected onHurt(_byPlayer: boolean, byMob: boolean, _who?: Mob): void {
    if (!byMob) return
    this.goal = null
    this.path = null
  }

  /** v41：不坐船坐车，也不走传送门（凋灵） */
  get aloof(): boolean {
    return false
  }

  /** v41：弄死了一个，在哪（凋灵要种玫瑰） */
  killed(_at: Vec3): void {}

  /** v49：自己一个：没坐在别的上面，背上也没有谁。只有这样才能走传送门（原版会带着背上的一起走，这里不走） */
  get alone(): boolean {
    return !this.riding && !this.aloof && !(this as { riders?: object[] }).riders?.length
  }

  /** v27：死的那一刻，战利品表以外还掉什么（末影人手里的方块） */
  dropsOnDeath(_world: MobWorld): void {}

  /** v31：能喂、能生、会长大 */
  get loves(): boolean {
    return isAnimalKind(this.kind)
  }
  /** v31：右手拿着什么 */
  get mainHand(): string | null {
    return this.gear ? (this.gear.main?.item ?? null) : (HOLDING[this.kind] ?? null)
  }
  /** v31：自己背着的（猪灵），死了全掉 */
  get belongings(): ItemStack[] {
    return []
  }
  /** v31：刚刷出来：大的小的、拿什么穿什么（原版 finalizeSpawn） */
  outfit(_random: () => number): void {}
  protected turnInto(kind: MobKind): void {
    this.becoming = kind
  }
  /** 没变成（mod 拦下了） */
  stay(): void {
    this.becoming = null
  }

  /** v27：不会自己消失（原版 requiresCustomPersistence：手里拿着方块的末影人） */
  get persistent(): boolean {
    return this.kept
  }
  /** v30：原版 setPersistenceRequired */
  kept = false

  /** v27：射不中、砸不中（末影人） */
  get dodges(): boolean {
    return false
  }

  /** v27：尸体消失的时候留下的（史莱姆分裂成几只小的） */
  offspring(_random: () => number): Mob[] {
    return []
  }

  /** 被玩家杀死的吗（原版 lastHurtByPlayerTime > 0：最后一次被玩家打是 100 tick 以内） */
  get killedByPlayer(): boolean {
    return this.hurtByPlayer >= 0
  }

  knockback(strength: number, x: number, z: number): void {
    strength *= 1 - (this.type.attributes?.knockback_resistance ?? 0)
    if (strength <= 0) return
    const v = this.body.velocity
    const l = Math.hypot(x, z)
    const kx = (x / l) * strength
    const kz = (z / l) * strength
    v.x = v.x / 2 - kx
    v.z = v.z / 2 - kz
    if (this.body.onGround) v.y = Math.min(0.4, v.y / 2 + strength)
  }

  /** 着火时掉熟肉（战利品表的 is_on_fire 条件） */
  get onFire(): boolean {
    return this.vitals.onFire
  }

  // ---------------------------------------------------------------- 存档

  toJSON(): MobSave {
    const p = this.body.pos
    const v = this.body.velocity
    const out: MobSave = { kind: this.kind, x: p.x, y: p.y, z: p.z, yaw: this.yaw, health: this.vitals.health }
    if (v.x || v.y || v.z) Object.assign(out, { vx: v.x, vy: v.y, vz: v.z })
    if (this.vitals.fireTicks > 0) out.fire = this.vitals.fireTicks
    if (this.vitals.air < 300) out.air = this.vitals.air
    if (this.age) out.age = this.age
    if (this.love > 0) out.love = this.love
    if (this.forcedAge) out.forcedAge = this.forcedAge
    if (this.kind === 'sheep') Object.assign(out, { color: this.color, sheared: this.sheared })
    if (this.kind === 'chicken') out.eggTime = this.eggTime
    if (this.powered) out.powered = true
    if (this.kept) out.kept = true
    if (this.gear) out.gear = this.gear
    if (this.vitals.effects.size) out.effects = saveEffects(this.vitals.effects)
    if (this.vitals.absorption > 0) out.absorption = this.vitals.absorption
    if (this.tie) out.tie = this.tie
    if (this.tag) out.tag = this.tag
    return out
  }

  /** v27：读存档时，某一种怪物自己的东西（多大、手里拿着什么） */
  protected restore(_s: MobSave): void {}

  static load<T extends typeof Mob>(this: T, s: MobSave): InstanceType<T> {
    const m = new this(s.kind, s.x, s.y, s.z, s.yaw) as InstanceType<T>
    m.body.velocity = { x: s.vx ?? 0, y: s.vy ?? 0, z: s.vz ?? 0 }
    loadEffects(m.vitals.effects, s.effects)
    if (s.absorption) m.vitals.absorption = s.absorption
    if (s.gear) m.gear = s.gear
    m.restore(s)
    m.vitals.health = s.health
    if (s.fire) m.vitals.fireTicks = s.fire
    if (s.air !== undefined) m.vitals.air = s.air
    m.age = s.age ?? 0
    m.love = s.love ?? 0
    m.forcedAge = s.forcedAge ?? 0
    m.color = s.color ?? 0
    m.sheared = s.sheared ?? false
    if (s.eggTime) m.eggTime = s.eggTime
    m.powered = s.powered ?? false
    m.kept = s.kept ?? false
    m.tie = s.tie ?? null
    m.tag = s.tag ?? null
    m.syncBody()
    return m
  }
}

/** 喂一次长大多少秒（原版 getSpeedUpSecondsWhenFeeding）：还差多少 tick 长大，换成秒，取 10% */
export const feedSeconds = (ticks: number): number => Math.trunc(Math.fround(Math.trunc(ticks / 20) * Math.fround(0.1)))

const dist2 = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2
export const wrapDeg = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
/** 角度朝目标转，最多转 max 度（原版 Mth.rotLerp / rotateTowards） */
export const approachDeg = (from: number, to: number, max: number) => from + Math.min(Math.max(wrapDeg(to - from), -max), max)
const approach = (from: number, to: number, max: number) => from + Math.min(Math.max(to - from, -max), max)
