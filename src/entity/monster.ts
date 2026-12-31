import { tossPitch } from '../sound/bus'
import type { MoveInput } from '../control/movement'
import { AABB, type Vec3 } from '../control/physics'
import type { Difficulty, Vitals } from '../player/vitals'
import { Arrow } from './arrow'
import type { Prey } from './shulker'
import type { ThrownItem } from './thrown'
import { attributeValue, enchantKnockback } from '../items/enchant'
import { approachDeg, Mob, visibility, type MobPlayer, type MobWorld } from './mob'
import { awayFrom, standable } from './path'
import { inRain } from '../player/living'
import { MOB_NAMES, WEAPONS, type FolkKind, type MobKind, type MonsterKind } from './types'

/**
 * 怪物（v11.1）：僵尸、骷髅、苦力怕、蜘蛛。身体、受伤、走路和动物共用（mob.ts），这里是它们的 AI 和特有的东西。
 * v27：史莱姆、女巫、末影人各有各的文件（slime.ts、witch.ts、enderman.ts），v29 的烈焰人在 blaze.ts，v30 的僵尸猪灵在 piglin.ts、恶魂在 ghast.ts、岩浆怪在 slime.ts，都继承这里的 Monster；哪一种用哪个类在 bestiary.ts。
 *
 * 找目标（原版 NearestAttackableTargetGoal / HurtByTargetGoal / TargetGoal）：
 *   每 2 tick 有 1/5 的概率找一次：跟踪距离以内（僵尸 35 格、别的 16 格；玩家潜行时 × 0.8）、看得见（眼睛到眼睛没有方块挡着）、
 *   活着、不是创造模式的玩家。被玩家打了直接把他当目标（不管看不看得见）。
 *   跟丢：超出跟踪距离，或者连续 60 tick 看不见。
 *   蜘蛛（SpiderTargetGoal）：亮的地方（亮度值 ≥ 0.5）不主动找目标，已经在追的每 2 tick 有 1% 的概率放弃。
 *
 * 近战（原版 MeleeAttackGoal，僵尸、蜘蛛；苦力怕用它来追）：
 *   盯着目标（每 tick 最多转 30°）；看得见时每 4~10 tick 重新寻路（远了更久：> 16 格 +5，> 32 格 +10，找不到路 +15）
 *   碰得到（自己的碰撞箱水平扩 0.83 格和玩家的碰撞箱相交）、看得见、冷却好了（20 tick）→ 挥手打一下：
 *   伤害 = attack_damage 属性（僵尸 3、蜘蛛 2），打玩家时按难度变（vitals.ts），玩家往远离怪物的方向退 0.4
 *
 * 僵尸：白天在太阳底下着火（Mob.isSunBurnTick：亮度值 > 0.5、随机、头顶能看到天、不在水里）；着火时打人有概率把人点着；
 *       护甲 2；5% 是小僵尸（跑得快 50%、个子一半）
 * 骷髅：拿弓（原版 RangedBowAttackGoal）：15 格内看得见目标 20 tick 以上就站住、绕着走（左右、前后随机换方向），
 *       否则走过去；拉弓 20 tick 射一箭，之后等 40 tick（困难 20 tick）。也怕太阳；没目标时着火了会找阴凉地方躲（FleeSunGoal）
 * 苦力怕：离目标 3 格以内开始膨胀（原版 SwellGoal），30 tick 后爆炸（半径 3，explosion.ts）；
 *       目标跑到 7 格外或者看不见了就慢慢缩回去
 * 蜘蛛：撞墙就往上爬（Spider.tick：horizontalCollision → climbing）；离目标 2~4 格、在地上时扑过去（LeapAtTargetGoal：
 *       水平 0.4 + 竖直 0.4）
 * 凋灵骷髅（v30）：拿石剑追着砍（1.2 倍速），伤害 4 + 4，砍中了凋零 10 秒
 *
 * 亮度值（原版 getLightLevelDependentMagicValue）：眼睛那一格的 max(天空光 - 天黑程度, 方块光)，按主世界的曲线
 * l/15 ÷ (4 - 3·l/15) 换成 0..1。白天外面是 1，晚上外面（天空光 15 - 11 = 4）是 0.08，所以晚上不会晒着火、蜘蛛会打人。
 */

/** 怪物要用的世界（control/realm.ts 的 hostileWorld） */
export interface HostileWorld {
  difficulty: Difficulty
  /** 原版 Level.skyDarken：白天 0，半夜 11（天空光要减掉这么多才是“现在的亮度”） */
  skyDarken: number
  /** 原版 Level.isDay：skyDarken < 4 */
  isDay: boolean
  /** v20：正在雷暴：刷怪时天空光按减 10 算，所以大白天露天也会刷 */
  thundering?: boolean
  /** v29：下界（原版 dimension_type）：再黑的地方也有一点亮（ambient 0.1）；刷怪看亮度的规矩也不一样：方块光最多多亮、总亮度不超过多少 */
  ambient?: number
  spawnLight?: { block: number; level: number }
  /** 一格的天空光、方块光；区块没点亮返回 null */
  light(x: number, y: number, z: number): { sky: number; block: number } | null
  /** 两点之间没有方块挡着（clip.ts） */
  lineOfSight(from: Vec3, to: Vec3): boolean
  /** 近战打玩家：返回有没有伤到（伤害随难度变、击退在 control/person.ts 里） */
  attackPlayer(m: Mob & { readonly name: string }, damage: number): boolean
  /** 点着玩家（着火的僵尸打人） */
  ignitePlayer(ticks: number): void
  /** 射出一支箭 */
  shoot(a: Arrow): void
  /** 爆炸（苦力怕） */
  explode(m: Monster, x: number, y: number, z: number, radius: number): void
  /** v27：扔出一个东西（女巫的药水） */
  throwItem?(t: ThrownItem): void
  /** v27：想从 a 传送到 b（末影人）：返回 false 就不许（mod 拦下了）；两头冒紫色的星星 */
  teleport?(m: Monster, from: Vec3, to: Vec3): boolean
  /** v27：掉下一个方块（末影人死的时候手里拿着的，按精准采集掉） */
  dropBlock?(state: number, at: Vec3): void
  /** v27：女巫头上冒紫色的星星（只管画） */
  sparkle?(m: Monster): void
  /** v30：给玩家加一个效果（凋灵骷髅砍中了） */
  afflict?(effect: string, amplifier: number, ticks: number): void
  /** v31：推玩家一把（疣猪兽顶飞） */
  push?(v: Vec3): void
  /** v34：弄碎一格，照常掉东西（蠹虫叫醒同伴） */
  breakAt?(x: number, y: number, z: number): void
  /** v29：身边（水平 r 格、上下 10 格，见 withinCall）的同类，挨了打一起上（烈焰人） */
  friends?(m: Monster, r: number): Monster[]
  /** v36：把这个范围里的东西推开（潜影贝开壳） */
  shove?(by: Monster, box: AABB, v: Vec3): void
  /** v36：导弹追的玩家，一直是最新的位置 */
  prey?(): Prey | null
  /** v36：多出来的一只（潜影贝被导弹打中） */
  adopt?(m: Monster): void
}

const f32 = Math.fround
/** 挨了别的生物的打会还手的（v31）：用 Monster 自己这套 AI 的几种 */
const FIGHTS_BACK = /^(zombie|zombie_villager|skeleton|creeper|spider|wither_skeleton|shulker)$/

/** 听得见喊（原版 HurtByTargetGoal.alertOthers：AABB.unitCubeFromLowerCorner(自己).inflate(r, 10, r)，碰到就算）：东、南、上三边多一格 */
export function withinCall(m: Mob, o: Mob, r: number): boolean {
  const { x, y, z } = m.pos
  return new AABB(x - r, y - 10, z - r, x + 1 + r, y + 11, z + 1 + r).intersects(AABB.body(o.pos, o.body.body.width, o.body.body.height))
}

/** 亮度曲线（原版 DimensionType.fillBrightnessRamp）；ambient：主世界 0，下界 0.1（v29） */
export function brightnessCurve(l: number, ambient = 0): number {
  const f = f32(l / 15)
  const g = f32(f / f32(4 - f32(3 * f)))
  return ambient ? f32(g + f32(f32(ambient) * f32(1 - g))) : g
}

/** 原版 getMaxLocalRawBrightness：天空光减掉天黑程度，和方块光取大的 */
export function rawBrightness(h: HostileWorld, x: number, y: number, z: number): number {
  const l = h.light(x, y, z)
  if (!l) return 0
  return Math.max(l.sky - h.skyDarken, l.block)
}

/**
 * 够不够暗、能不能生成怪物（原版 Monster.isDarkEnoughToSpawn，和 1.21.4 的字节码对过）：
 *   天空光 > 随机(0..31) → 不行（所以露天的地方白天晚上都只有 17/32 的机会过这一关）
 *   方块光 > 0 → 不行（火把旁边永远不刷怪）
 *   现在的亮度（天空光 - 天黑程度，和方块光取大的）≤ 随机(0..7) → 行。雷暴时天黑程度固定按 10 算（v20）
 * nextInt 是 Java Random 的 nextInt(n)。
 * v29：下界不一样：方块光多亮都不拦，总亮度 ≤ 7 就行——岩浆湖边上照样刷
 */
export function darkEnoughToSpawn(h: HostileWorld, x: number, y: number, z: number, nextInt: (n: number) => number): boolean {
  const l = h.light(x, y, z)
  if (!l) return false
  if (l.sky > nextInt(32)) return false
  const rule = h.spawnLight
  if (l.block > (rule?.block ?? 0)) return false
  return Math.max(l.sky - (h.thundering ? 10 : h.skyDarken), l.block) <= (rule ? rule.level : nextInt(8))
}

/** 怪物的“走路价值”（原版 Monster.getWalkTargetValue = 0.5 - 亮度值）：越暗越想去；生成时要 ≥ 0 */
export function monsterWalkValue(h: HostileWorld, x: number, y: number, z: number): number {
  return f32(0.5 - brightnessCurve(rawBrightness(h, x, y, z), h.ambient))
}

/** 近战够得着（原版 Mob.isWithinMeleeAttackRange：碰撞箱水平扩 √2.04 - 0.6 格，和目标的碰撞箱相交） */
const REACH = Math.sqrt(2.04) - 0.6

const dist2 = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2

/** 谁怕谁（v39）：苦力怕怕猫和豹猫，骷髅怕狼 */
const AFRAID: Partial<Record<MobKind, RegExp>> = { creeper: /^(cat|ocelot)$/, skeleton: /^wolf$/ }

/** v40：除了玩家还打谁；true：看不见也找得到 */
const VICTIMS: Partial<Record<MobKind, [RegExp, boolean][]>> = {
  zombie: [[/^villager$/, true], [/^iron_golem$/, false]],
  zombie_villager: [[/^villager$/, true], [/^iron_golem$/, false]],
  skeleton: [[/^iron_golem$/, false]],
  wither_skeleton: [[/^iron_golem$/, false]],
  spider: [[/^iron_golem$/, false]]
}

export class Monster extends Mob {
  declare readonly kind: MonsterKind | FolkKind
  /** v40：是坏人；村民和铁傀儡借用这里的身体，但不是怪物 */
  get evil(): boolean {
    return true
  }
  /** 有目标：foe 是 null 就是玩家 */
  hasTarget = false
  /** v31：目标是别的生物（挨了它的打；凋灵骷髅见了猪灵） */
  foe: Mob | null = null
  /** v31：和平模式下也不消失（猪灵、疣猪兽） */
  get peaceable(): boolean {
    return false
  }
  protected unseen = 0
  /** 多久看不见就算了：自己看见的 60 tick，被打了去报仇的 300（原版 TargetGoal.unseenMemoryTicks） */
  private memory = 60
  /** 多久没“做事”了（原版 noActionTime：亮的地方涨得快；离玩家 32 格外、超过 600 就可能消失） */
  noActionTime = 0
  /** 在攻击（原版 isAggressive）：僵尸手举高、骷髅拉弓的姿势 */
  aggressive = false
  // 近战
  protected attackCooldown = 0
  private pathRecalc = 0
  private pathedTarget: Vec3 | null = null
  private raiseArmTicks = 0
  /** 挥手（原版 swingTime / attackAnim，6 tick 一次） */
  private swingTime = 0
  private swinging = false
  attackAnim = 0
  prevAttackAnim = 0
  // 骷髅
  /** 拉弓拉了多久（原版 getTicksUsingItem）；-1 = 没在拉 */
  usingBow = -1
  protected seeTime = 0
  private strafingTime = -1
  private strafeCW = false
  private strafeBack = false
  private bowAttackTime = -1
  protected bowTargetBlock: string | null = null
  // 苦力怕
  swell = 0
  prevSwell = 0
  swellDir = -1
  /** v20：被打火石点着了（原版 ignited）：不管目标在哪都一直膨胀 */
  ignited = false
  /** v20：已经炸掉过一个头了（一次爆炸最多一个） */
  droppedHead = false
  exploded = false
  // 蜘蛛
  private leaping = false
  /** 活了多少 tick（原版 tickCount：目标的 Goal 每 2 tick 才检查一次） */
  protected ticks = 0

  constructor(kind: MonsterKind | FolkKind, x: number, y: number, z: number, yaw = 0) {
    super(kind, x, y, z, yaw)
    this.vitals.armor = this.type.attributes?.armor ?? 0
  }

  get name(): string {
    return MOB_NAMES[this.kind]
  }
  /** 僵尸、僵尸村民 */
  get zombie(): boolean {
    return this.kind === 'zombie' || this.kind === 'zombie_villager'
  }

  /** 移动速度属性（小僵尸 × 1.5，原版 SPEED_MODIFIER_BABY，ADD_MULTIPLIED_BASE 0.5） */
  override get movementSpeed(): number {
    const s = super.movementSpeed
    return this.isBaby ? f32(s * 1.5) : s
  }

  /** 原版 getLightLevelDependentMagicValue：眼睛那一格的亮度值 */
  magic(world: MobWorld): number {
    const h = world.hostile
    if (!h) return 0
    const p = this.body.pos
    return brightnessCurve(rawBrightness(h, Math.floor(p.x), Math.floor(p.y + this.body.body.eye), Math.floor(p.z)), h.ambient)
  }

  protected followRange(): number {
    return this.type.attributes?.follow_range ?? 16
  }

  // ---------------------------------------------------------------- 每 tick

  protected override beforeAi(world: MobWorld): void {
    const h = world.hostile
    const b = this.body
    // 挥手的动画（原版 updateSwingTime）
    this.prevAttackAnim = this.attackAnim
    if (this.swinging) {
      if (++this.swingTime >= 6) {
        this.swingTime = 0
        this.swinging = false
      }
    } else this.swingTime = 0
    this.attackAnim = this.swingTime / 6
    this.ticks++
    if (this.dead || !h) return

    // 原版 Monster.updateNoActionTime + Mob.serverAiStep
    this.noActionTime++
    if (this.magic(world) > 0.5) this.noActionTime += 2

    // 太阳晒（僵尸、骷髅）
    if ((this.zombie || this.kind === 'skeleton') && h.isDay && !b.inWater && !inRain(b, world)) {
      const f = this.magic(world)
      const p = b.pos
      if (f > 0.5 && f32(world.random() * 30) < f32(f32(f - 0.4) * 2) && (h.light(Math.floor(p.x), Math.floor(p.y + b.body.eye), Math.floor(p.z))?.sky ?? 0) >= 15)
        this.vitals.ignite(160)
    }
    // 苦力怕膨胀（原版 Creeper.tick：swell 每 tick 加 swellDir，到 30 爆炸）
    if (this.kind === 'creeper') {
      this.prevSwell = this.swell
      if (this.ignited) this.swellDir = 1
      if (this.swellDir > 0 && this.swell === 0) this.noise.at('creeper.primed', 1, 0.5) // v37：嘶——
      this.swell = Math.max(0, this.swell + this.swellDir)
      if (this.swell >= 30) {
        this.swell = 30
        this.exploded = true
        this.removed = true
        h.explode(this, b.pos.x, b.pos.y, b.pos.z, this.powered ? 6 : 3)
      }
    }
    // 蜘蛛爬墙时不算摔落
    if (b.climbing) this.vitals.fallDistance = 0
  }

  protected override afterTick(_world: MobWorld): void {
    // 原版 Spider.tick：这一 tick 撞到墙了，下一 tick 就在爬
    if (this.kind === 'spider') this.body.climbing = this.body.horizontalCollision
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    const h = world.hostile
    const b = this.body
    const r = world.random
    if (b.inWater && b.waterHeight > (b.body.eye < 0.4 ? 0.2 : 0.4) && r() < 0.8) input.jump = true
    if (this.leaping && b.onGround) this.leaping = false
    if (!h || this.exploded) return
    this.updateTarget(world, h, this.quarry(world))
    const p = this.quarry(world)
    const target = this.hasTarget ? p! : null

    let looked = false
    let steered = false
    if (this.kind === 'creeper' && (this.swellDir > 0 || (target && dist2(b.pos, target) < 9))) {
      // 膨胀：站住
      this.path = null
      this.swellDir = !target || dist2(b.pos, target) > 49 || !this.sees(world, h, target) ? -1 : 1
      this.setGoal('swell')
    } else if (AFRAID[this.kind] && this.keepAway(world, h)) {
      if (this.kind === 'creeper') this.swellDir = -1
    } else if (target && this.kind === 'skeleton') {
      steered = this.bowTick(world, h, target, input)
      looked = true
    } else if (target && this.kind === 'spider' && (this.leaping || this.tryLeap(world, target))) {
      looked = true
    } else if (target) {
      if (this.kind === 'creeper') this.swellDir = -1
      this.meleeTick(world, h, target, this.kind === 'wither_skeleton' ? 1.2 : 1.0)
      looked = true
    } else {
      if (this.kind === 'creeper') this.swellDir = -1
      this.idleTick(world, h)
    }
    if (this.goal !== 'melee' && this.goal !== 'bow') this.aggressive = false
    this.goalTicks++

    if (!looked) this.lookAround(world, p)
    if (!steered && !this.leaping) this.followPath(input)
    if (!looked && !this.lookTarget) this.headYaw = approachDeg(this.headYaw, this.yaw, 10)
  }

  /** 躲着走（v39，原版 AvoidEntityGoal）：6 格以内看见了就走开，挨到 7 格以内用跑的。返回 true 就是正在躲，别的都放下 */
  private keepAway(world: MobWorld, h: HostileWorld): boolean {
    const { pos } = this
    const near = (r: number): Mob | null => {
      const b = this.box
      let best: Mob | null = null
      for (const m of world.nearMobs?.(new AABB(b.minX - r, b.minY - 3, b.minZ - r, b.maxX + r, b.maxY + 3, b.maxZ + r)) ?? []) {
        const e = m.body
        if (m.dead || !AFRAID[this.kind]!.test(m.kind) || dist2(m.pos, pos) > r * r || (best && dist2(m.pos, pos) >= dist2(best.pos, pos))) continue
        if (h.lineOfSight({ x: pos.x, y: pos.y + this.body.body.eye, z: pos.z }, { x: e.pos.x, y: e.pos.y + e.body.eye, z: e.pos.z })) best = m
      }
      return best
    }
    if (this.goal === 'flee') {
      if (!this.path?.length || !this.scare) {
        this.scare = null
        this.setGoal('idle')
      } else this.speedMod = dist2(this.scare.pos, pos) < 49 ? 1.2 : 1
      if (this.scare) return true
    }
    if (this.ticks % 2) return false
    const m = near(6)
    const to = m && awayFrom(world, pos, this.body.body.height, m.pos, 16, 7, (x, y, z) => this.walkValue(world, x, y, z))
    if (!m || !to || dist2(m.pos, to) < dist2(m.pos, pos)) return false
    this.setGoal('flee')
    if (!this.navigate(world, to, 1)) {
      this.setGoal('idle')
      return false
    }
    this.scare = m
    return true
  }
  private scare: Mob | null = null

  /** 盯着的（没盯着谁就是玩家）现在什么样（v31：可以是别的生物） */
  protected quarry(world: MobWorld): MobPlayer | null {
    const f = this.foe
    if (!f) return world.player
    const b = f.body
    return { x: b.pos.x, y: b.pos.y, z: b.pos.z, eyeY: b.pos.y + b.body.eye, held: null, alive: !f.dead && !f.removed, targetable: true, width: b.body.width, height: b.body.height }
  }

  protected setGoal(g: string): void {
    if (this.goal === g) return
    // 换下来的目标收尾（原版各 Goal.stop）
    if (this.goal === 'bow') {
      this.seeTime = 0
      this.bowAttackTime = -1
      this.usingBow = -1
    }
    this.goal = g
    this.goalTicks = 0
    this.path = null
    if (g === 'melee') {
      this.pathRecalc = 0
      this.attackCooldown = 0
      this.raiseArmTicks = 0
      this.pathedTarget = null
    }
  }

  protected sees(_world: MobWorld, h: HostileWorld, p: MobPlayer): boolean {
    const b = this.body
    return h.lineOfSight({ x: b.pos.x, y: b.pos.y + b.body.eye, z: b.pos.z }, { x: p.x, y: p.eyeY, z: p.z })
  }

  // ---------------------------------------------------------------- 目标

  protected updateTarget(world: MobWorld, h: HostileWorld, p: MobPlayer | null): void {
    const ok = !!p && p.alive && p.targetable !== false
    const range = this.followRange()
    if (this.hasTarget) {
      let keep = ok && dist2(this.body.pos, p!) <= range * range
      if (keep) {
        if (this.sees(world, h, p!)) this.unseen = 0
        else if (++this.unseen > this.memory) keep = false
      }
      // 蜘蛛在亮处：每 2 tick 有 1% 的概率不追了
      if (keep && this.kind === 'spider' && this.ticks % 2 === 0 && this.magic(world) >= 0.5 && world.random() < 0.01) keep = false
      if (!keep) {
        this.hasTarget = false
        this.foe = null
        this.setGoal('idle')
      }
      return
    }
    if (this.kind === 'wither_skeleton' && this.ticks % 2 === 0 && this.spotOther(world, h, /^piglin/)) return
    // v40：先看有没有玩家，没有再找村民、铁傀儡
    if (this.spotPlayer(world, h, p, ok) || !(this.kind in VICTIMS) || this.ticks % 2 !== 0) return
    for (const [who, blind] of VICTIMS[this.kind]!) if (this.spotOther(world, h, who, blind)) return
  }

  private spotPlayer(world: MobWorld, h: HostileWorld, p: MobPlayer | null, ok: boolean): boolean {
    const range = this.followRange()
    if (!ok || this.ticks % 2 !== 0 || world.random() >= 1 / 5) return false
    if (this.kind === 'spider' && this.magic(world) >= 0.5) return false
    if (!this.notices(p!)) return false
    // v26：隐身的走近了才看得见（原版 TargetingConditions：最少 2 格）
    const vis = Math.max(range * visibility(p!, this.kind), 2)
    if (dist2(this.body.pos, p!) > vis * vis || !this.sees(world, h, p!)) return false
    this.hasTarget = true
    this.unseen = 0
    this.memory = 60
    return true
  }

  /** v31：凋灵骷髅见了猪灵也打（原版 WitherSkeleton 的第二个 NearestAttackableTargetGoal）；v40：僵尸找村民（隔着墙也知道）、铁傀儡 */
  private spotOther(world: MobWorld, h: HostileWorld, who: RegExp, blind = false): boolean {
    if (!world.nearMobs || world.random() >= 1 / 5) return false
    const { x, y, z } = this.pos
    const r = this.followRange()
    if (this.kind === 'spider' && this.magic(world) >= 0.5) return false
    const near = world.nearMobs(new AABB(x - r, y - 4, z - r, x + r, y + 4, z + r)).filter((m) => who.test(m.kind) && !m.dead && dist2(m.pos, this.pos) <= r * r)
    near.sort((a, b) => dist2(a.pos, this.pos) - dist2(b.pos, this.pos))
    this.foe = near[0] ?? null
    if (!this.foe || (!blind && !this.sees(world, h, this.quarry(world)!))) {
      this.foe = null
      return false
    }
    this.hasTarget = true
    this.unseen = 0
    this.memory = 60
    return true
  }

  /** v29：同伴叫它一起上 */
  join(): void {
    if (this.hasTarget || this.dead) return
    this.hasTarget = true
    this.unseen = 0
  }

  /** v27：愿不愿意主动找这个玩家（史莱姆只管高低差 4 格以内的） */
  protected notices(_p: MobPlayer): boolean {
    return true
  }

  /** v18：怪物都是 5 点经验，小僵尸 × 2.5（原版 Monster.xpReward、Zombie.getBaseExperienceReward） */
  override xpReward(): number {
    return this.isBaby ? 12 : 5
  }

  /** 被打了：玩家打的就还手（原版 HurtByTargetGoal） */
  protected override onHurt(byPlayer: boolean, _byMob: boolean, who?: Mob): void {
    this.noActionTime = 0
    // v31：被别的生物打了也还手（骷髅的箭射偏了，苦力怕、僵尸会去找它算账）
    if (who && who !== this && !byPlayer && FIGHTS_BACK.test(this.kind) && (!this.hasTarget || this.foe !== who)) {
      this.foe = who
      this.hasTarget = true
      this.unseen = 0
      this.memory = 300
      return
    }
    if (byPlayer && this.foe) this.hasTarget = false
    if (byPlayer) this.foe = null
    if (byPlayer && !this.hasTarget) {
      this.hasTarget = true
      this.unseen = 0
      this.memory = 300
    }
  }

  // ---------------------------------------------------------------- 近战

  protected meleeTick(world: MobWorld, h: HostileWorld, p: MobPlayer, speed: number): void {
    const b = this.body
    const r = world.random
    this.setGoal('melee')
    this.aggressive = true
    this.lookAt(p.x, p.eyeY, p.z, 30, 30)
    this.pathRecalc = Math.max(this.pathRecalc - 1, 0)
    const seen = this.sees(world, h, p)
    // 蜘蛛看不见也追（原版 SpiderAttackGoal：followingTargetEvenIfNotSeen）
    if ((seen || this.kind === 'spider' || (this.foe && !this.pathedTarget)) && this.pathRecalc <= 0 && (!this.pathedTarget || dist2(this.pathedTarget, p) >= 1 || r() < 0.05)) {
      this.pathedTarget = { x: p.x, y: p.y, z: p.z }
      this.pathRecalc = 4 + Math.floor(r() * 7)
      const d = dist2(b.pos, p)
      if (d > 1024) this.pathRecalc += 10
      else if (d > 256) this.pathRecalc += 5
      if (!this.navigate(world, { x: Math.floor(p.x), y: Math.floor(p.y + 0.01), z: Math.floor(p.z) }, speed, Math.floor(this.followRange() * 16))) this.pathRecalc += 15
    }
    this.attackCooldown = Math.max(this.attackCooldown - 1, 0)
    // 僵尸举手（原版 ZombieAttackGoal：开始 5 tick 后、冷却过半时举高）
    if (this.zombie || this.kind === 'zombified_piglin') {
      this.raiseArmTicks++
      this.aggressive = this.raiseArmTicks >= 5 && this.attackCooldown < 10
    }
    if (this.attackCooldown <= 0 && this.inReach(p) && seen) {
      this.attackCooldown = 20
      this.swing()
      this.doHurtTarget(world, h)
    }
  }

  protected inReach(p: MobPlayer): boolean {
    const b = this.body
    const w = b.body.width / 2 + REACH
    const mine = new AABB(b.pos.x - w, b.pos.y, b.pos.z - w, b.pos.x + w, b.pos.y + b.body.height, b.pos.z + w)
    const pw = (p.width ?? 0.6) / 2
    return mine.intersects(new AABB(p.x - pw, p.y, p.z - pw, p.x + pw, p.y + (p.height ?? 1.8), p.z + pw))
  }

  protected swing(): void {
    if (!this.swinging || this.swingTime >= 3 || this.swingTime < 0) {
      this.swingTime = -1
      this.swinging = true
    }
  }

  /** 打一下多疼：自己的攻击力 + 手里的武器，再算上力量、虚弱 */
  attackDamage(): number {
    const base = this.kind === 'wither_skeleton' ? 4 : (this.type.attributes?.attack_damage ?? 2)
    return Math.max(0, attributeValue(this.vitals.effectMods, 'attack_damage', base + (WEAPONS[this.mainHand ?? '']?.[0] ?? 0)))
  }

  /**
   * 打（原版 Mob.doHurtTarget）。僵尸：自己着火、手上没东西时，有 难度系数 × 0.3 的概率把人点着 2 × 难度系数 秒
   * （难度系数是原版的“区域难度”：简单 0.75、普通 1.5、困难 2.25，世界玩久了、月圆会再高一点，这里不算）
   */
  protected doHurtTarget(world: MobWorld, h: HostileWorld): void {
    // v26：力量每级 +3，虚弱每级 −4
    // v30：再加上手里的剑；凋灵骷髅刷出来时基础攻击力改成 4
    const damage = this.attackDamage()
    if (this.foe) {
      if (this.foe.hurtBy('mob_attack', damage, { from: this.pos, by: this.name, byMob: this }) && this.kind === 'wither_skeleton') this.foe.vitals.addEffect('wither', 0, 200)
      return
    }
    if (!h.attackPlayer(this, damage)) return
    if (this.kind === 'wither_skeleton') h.afflict?.('wither', 0, 200)
    if (this.zombie && this.vitals.onFire) {
      const f = { peaceful: 0, easy: 0.75, normal: 1.5, hard: 2.25 }[h.difficulty]
      if (world.random() < f * 0.3) h.ignitePlayer(2 * Math.floor(f) * 20)
    }
  }

  // ---------------------------------------------------------------- 骷髅

  /** 原版 RangedBowAttackGoal.tick。返回这一 tick 是不是自己控制了移动（绕着走） */
  private bowTick(world: MobWorld, h: HostileWorld, p: MobPlayer, input: MoveInput): boolean {
    const b = this.body
    const r = world.random
    this.setGoal('bow')
    this.aggressive = true
    const d = dist2(b.pos, p)
    const seen = this.sees(world, h, p)
    if (seen !== this.seeTime > 0) this.seeTime = 0
    if (seen) this.seeTime++
    else this.seeTime--
    let strafing = false
    if (d <= 225 && this.seeTime >= 20) {
      this.path = null
      this.strafingTime++
    } else {
      // 走过去（目标换了一格才重新寻路）
      const key = `${Math.floor(p.x)},${Math.floor(p.y + 0.01)},${Math.floor(p.z)}`
      if (!this.path || this.bowTargetBlock !== key) {
        this.bowTargetBlock = key
        this.navigate(world, { x: Math.floor(p.x), y: Math.floor(p.y + 0.01), z: Math.floor(p.z) }, 1.0, Math.floor(this.followRange() * 16))
      }
      this.strafingTime = -1
    }
    if (this.strafingTime >= 20) {
      if (r() < 0.3) this.strafeCW = !this.strafeCW
      if (r() < 0.3) this.strafeBack = !this.strafeBack
      this.strafingTime = 0
    }
    if (this.strafingTime > -1) {
      if (d > 225 * 0.75) this.strafeBack = false
      else if (d < 225 * 0.25) this.strafeBack = true
      this.strafe(world, this.strafeBack ? -0.5 : 0.5, this.strafeCW ? 0.5 : -0.5, input)
      // 原版 Mob.lookAt：身体直接转向目标（每 tick 最多 30°）
      const yaw = (Math.atan2(p.z - b.pos.z, p.x - b.pos.x) * 180) / Math.PI - 90
      this.yaw = approachDeg(this.yaw, yaw, 30)
      strafing = true
    }
    this.lookAt(p.x, p.eyeY, p.z, 30, 30)
    if (this.usingBow >= 0) {
      this.usingBow++
      if (!seen && this.seeTime < -60) this.usingBow = -1
      else if (seen && this.usingBow >= 20) {
        // 原版 BowItem.getPowerForTime(20) = 1
        this.usingBow = -1
        this.shootArrow(world, h, p, 1)
        this.bowAttackTime = h.difficulty === 'hard' ? 20 : 40
      }
    } else if (--this.bowAttackTime <= 0 && this.seeTime >= -60) this.usingBow = 0
    return strafing
  }

  /**
   * 绕着走（原版 MoveControl 的 STRAFE）：速度 = 0.25 × movement_speed，输入是 前后 ±0.5、左右 ±0.5；
   * 那个方向脚下没地方站（会掉下去）就改成往前走
   */
  protected strafe(world: MobWorld, forward: number, right: number, input: MoveInput): void {
    const b = this.body
    const speed = f32(0.25 * this.movementSpeed)
    let f2 = forward
    let f3 = right
    const len = Math.max(1, Math.sqrt(f2 * f2 + f3 * f3))
    const k = speed / len
    const yaw = (this.yaw * Math.PI) / 180
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    const dx = f2 * k * cos - f3 * k * sin
    const dz = f3 * k * cos + f2 * k * sin
    if (!standable(world, Math.floor(b.pos.x + dx), Math.floor(b.pos.y), Math.floor(b.pos.z + dz), b.body.height)) {
      f2 = 1
      f3 = 0
    }
    b.mobSpeed = speed
    input.forward = f2
    input.left = f3
  }

  /**
   * 射箭（原版 AbstractSkeleton.performRangedAttack）：箭从眼睛下面 0.1 格出发，瞄准目标 1/3 身高处，
   * 再往上抬 水平距离 × 0.2（抵消重力）；速度 1.6，散布 14 - 难度 × 4；基础伤害 2 × 力度 + 三角分布(难度 × 0.11, 0.57425)
   */
  shootArrow(world: MobWorld, h: HostileWorld, p: MobPlayer, power: number): void {
    const b = this.body
    const diff = { peaceful: 0, easy: 1, normal: 2, hard: 3 }[h.difficulty]
    const r = world.random
    const base = power * 2 + diff * 0.11 + 0.57425 * (r() - r())
    const a = new Arrow(b.pos.x, b.pos.y + b.body.eye - 0.1, b.pos.z, mobTarget(this), base, this.name)
    const dx = p.x - b.pos.x
    const dy = p.y + (p.height ?? 1.8) / 3 - a.pos.y
    const dz = p.z - b.pos.z
    const d = Math.sqrt(dx * dx + dz * dz)
    a.shoot(dx, dy + d * f32(0.2), dz, 1.6, 14 - diff * 4, r)
    this.noise.at('skeleton.shoot', 1, tossPitch() * 2.5)
    h.shoot(a)
  }

  // ---------------------------------------------------------------- 蜘蛛

  /** 原版 LeapAtTargetGoal(0.4)：离目标 2~4 格、在地上，每 2 tick 有 1/3 的概率扑过去 */
  private tryLeap(world: MobWorld, p: MobPlayer): boolean {
    const b = this.body
    const d = dist2(b.pos, p)
    if (d < 4 || d > 16 || !b.onGround || this.ticks % 2 !== 0 || world.random() >= 1 / 3) return false
    const v = b.velocity
    let x = p.x - b.pos.x
    let z = p.z - b.pos.z
    const l = Math.hypot(x, z)
    if (l > Math.sqrt(1e-7)) {
      x = (x / l) * 0.4 + v.x * 0.2
      z = (z / l) * 0.4 + v.z * 0.2
    }
    b.velocity = { x, y: 0.4, z }
    this.leaping = true
    this.path = null
    return true
  }

  protected override walkValue(world: MobWorld, x: number, y: number, z: number): number {
    return world.hostile ? monsterWalkValue(world.hostile, x, y, z) : 0
  }

  // ---------------------------------------------------------------- 闲着

  /** 没目标：闲逛（僵尸、骷髅 1.0 倍速，苦力怕、蜘蛛 0.8）；骷髅着火了先躲太阳 */
  protected idleTick(world: MobWorld, h: HostileWorld): void {
    const b = this.body
    if (this.goal === 'melee' || this.goal === 'bow' || this.goal === 'swell' || this.goal === 'freeze') this.setGoal('idle')
    if (this.goal === 'stroll' || this.goal === 'shade') {
      if (!this.path || this.path.length === 0 || this.goalTicks > 200) this.setGoal('idle')
      return
    }
    // 原版 FleeSunGoal：白天、着火、头顶是天 → 10 次随机找一个看不到天的地方
    if (this.kind === 'skeleton' && h.isDay && this.vitals.onFire && this.seesSky(h, b.pos)) {
      for (let i = 0; i < 10; i++) {
        const x = Math.floor(b.pos.x) + Math.floor(world.random() * 20) - 10
        const y = Math.floor(b.pos.y) + Math.floor(world.random() * 6) - 3
        const z = Math.floor(b.pos.z) + Math.floor(world.random() * 20) - 10
        if (!this.seesSky(h, { x, y, z }) && this.walkValue(world, x, y, z) < 0) {
          this.setGoal('shade')
          this.navigate(world, { x, y, z }, 1.0)
          return
        }
      }
    }
    if (world.random() < 1 / 120) {
      const t = this.randomPos(world, 10, 7, true)
      if (t) {
        this.setGoal('stroll')
        this.navigate(world, t, this.kind === 'creeper' || this.kind === 'spider' ? 0.8 : 1.0)
      }
    }
  }

  protected seesSky(h: HostileWorld, p: Vec3): boolean {
    return (h.light(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))?.sky ?? 0) >= 15
  }

  /** 看（原版 LookAtPlayerGoal 8 格、RandomLookAroundGoal） */
  protected lookAround(world: MobWorld, p: MobPlayer | null): void {
    const b = this.body
    const r = world.random
    if (this.lookTicks > 0) {
      this.lookTicks--
      if (this.lookTarget) this.lookAt(this.lookTarget.x, this.lookTarget.y, this.lookTarget.z)
    } else if (r() < 0.02) {
      if (p && p.alive && dist2(b.pos, p) < 64) {
        this.lookTarget = { x: p.x, y: p.eyeY, z: p.z }
        this.lookTicks = 40 + Math.floor(r() * 40)
      } else {
        const a = r() * Math.PI * 2
        this.lookTarget = { x: b.pos.x + Math.cos(a), y: b.pos.y + b.body.eye, z: b.pos.z + Math.sin(a) }
        this.lookTicks = 20 + Math.floor(r() * 20)
      }
    } else this.lookTarget = null
  }
}

const shooter = (a: Arrow): Mob | undefined => (a.owner as { mob?: Mob } | null)?.mob

/** 怪物作为箭的“射手”（射手自己不会被刚射出的箭射中） */
const targets = new WeakMap<Mob, ReturnType<typeof mobTarget>>()
export function mobTarget(m: Mob): { pos: Vec3; box: AABB; width: number; height: number; kind: string; ride: object | null; mob: Mob; vitals: Vitals; hurtByArrow(d: number, a: Arrow): boolean | 'missed'; hurtByThrown(t: ThrownItem): void } {
  let t = targets.get(m)
  if (!t) {
    t = {
      kind: m.kind,
      mob: m,
      vitals: m.vitals,
      get pos() {
        return m.pos
      },
      get box() {
        return m.box
      },
      get width() {
        return m.body.body.width
      },
      get height() {
        return m.body.body.height
      },
      get ride() {
        return m.riding
      },
      hurtByArrow(d: number, a: Arrow): boolean | 'missed' {
        if (m.dead) return false
        if (m.dodges) return m.hurtBy(a.damageType, d, { byPlayer: a.fromPlayer, byMob: shooter(a) }) ? 'missed' : false
        const k = a.knockbackDir
        // v19：火矢先点着（没伤到再灭掉）；冲击：往箭飞的方向再推一下（原版 AbstractArrow.doKnockback）
        const fire = m.vitals.fireTicks
        if (a.burning) m.vitals.ignite(100)
        if (!m.hurtBy(a.damageType, d, { from: { x: m.pos.x - k.x, z: m.pos.z - k.z }, by: a.ownerName ?? undefined, byPlayer: a.fromPlayer, byMob: shooter(a) })) {
          m.vitals.fireTicks = fire
          return false
        }
        if (a.fromPlayer) m.hitWith = { weapon: a.weapon, melee: false }
        const punch = a.weapon ? enchantKnockback(a.weapon, a.context(m.kind)) : 0
        if (punch > 0) {
          const r = 1 - (m.type.attributes?.knockback_resistance ?? 0)
          m.body.velocity.x += k.x * punch * 0.6 * r
          m.body.velocity.y += 0.1
          m.body.velocity.z += k.z * punch * 0.6 * r
        }
        return true
      },
      // v18：鸡蛋、雪球：伤害 0，但算“被玩家打的”，会往后退、会吓跑
      hurtByThrown(p: ThrownItem): void {
        if (m.dead || p.isFire) return // 火球的伤害在 control 的 fireballHit 里
        const v = p.velocity
        const l = Math.hypot(v.x, v.z) || 1
        // v36：潜影贝的导弹：4 点，再飘 10 秒
        if (p.kind === 'shulker_bullet') {
          const by = (p.owner as { mob?: Mob } | null)?.mob
          if (m.hurtBy('mob_projectile', 4, { from: { x: m.pos.x - v.x / l, z: m.pos.z - v.z / l }, by: by && MOB_NAMES[by.kind], byMob: by, bullet: true })) m.vitals.addEffect('levitation', 0, 200)
          return
        }
        const by = (p.owner as { mob?: Mob } | null)?.mob
        const from = { x: m.pos.x - v.x / l, z: m.pos.z - v.z / l }
        // v51：羊驼的口水 1 点；雪傀儡扔的雪球算它的
        if (p.kind === 'llama_spit') return void m.hurtBy('spit', 1, { from, by: by && MOB_NAMES[by.kind], byMob: by })
        // v29：雪球打烈焰人 3 点
        m.hurtBy('thrown', p.kind === 'snowball' && m.kind === 'blaze' ? 3 : 0, by ? { from, by: MOB_NAMES[by.kind], byMob: by } : { from, byPlayer: true })
      }
    }
    targets.set(m, t)
  }
  return t
}
