import type { MoveInput } from '../control/movement'
import { AABB, type Vec3 } from '../control/physics'
import { FLUID_KIND, FluidKind } from '../terrain/blocks'
import { seen, type Foe } from './brain'
import { DICE, Goal, Goals, JUMP, LOOK, MOVE, TARGET, type Dice } from './goals'
import { approachDeg, Mob, visibility, type HurtBy, type MobPlayer, type MobWorld } from './mob'
import { awayFrom, type PathNode } from './path'
import { MOB_NAMES, type MobKind } from './types'

/**
 * 用目标系统（goals.ts）的动物（v39）：马、狼、猫、豹猫都继承它。大家都有的目标也在这里：
 * 浮水、吓跑、生宝宝、跟着拿好吃的人、跟着爸妈、闲逛、看人、扑、咬、躲开谁。
 *
 * 目标 2 tick 跑一次，走路和转头每 tick 都做，和原版一样。寻路是我们自己的（path.ts），所以走哪条路不和原版逐 tick 一样。
 */

/** 右键它的人（v39）：手上拿着什么、蹲没蹲着、是谁 */
export interface Hand {
  item: string | null
  sneaking: boolean
  by: string
  /** 手上只剩这一个（创造模式不算） */
  last?: boolean
}
/** 右键以后：手上的东西怎么变、要不要坐上去、打开它的背包 */
export interface Used {
  take?: number
  wear?: number
  /** 吃完剩下的（兔肉煲的碗） */
  left?: string
  ride?: boolean
  open?: boolean
}

/** 会吓跑的伤害（原版标签 panic_environmental_causes、panic_causes） */
export const SCORCHED = /^(cactus|freeze|hot_floor|in_fire|lava|lightning_bolt|on_fire)$/
export const ALARMING = /^(cactus|freeze|hot_floor|in_fire|lava|lightning_bolt|on_fire|arrow|dragon_breath|explosion|fireball|fireworks|indirect_magic|magic|mob_attack|mob_projectile|player_explosion|sonic_boom|sting|thrown|trident|unattributed_fireball|wind_charge|wither|wither_skull|player_attack|spear|mace_smash)$/

export const dist2 = (a: Vec3, b: Vec3): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2
const f32 = Math.fround

export abstract class Critter extends Mob {
  readonly goals = new Goals()
  readonly targets = new Goals()
  /** 和原版对照的时候换成按种子的 */
  dice: Dice = DICE
  world!: MobWorld
  /** 盯着谁打 */
  foe: Foe | null = null
  /** 活了多少 tick；最近没人理它多久了 */
  ticks = 0
  noActionTime = 0
  /** 最近一次受伤：哪种、谁干的、什么时候；40 tick 以后忘掉是哪种 */
  hurtType: string | null = null
  hurtWho: Foe | null = null
  hurtAt = 0
  /** 挥爪子（画的时候用） */
  biteTime = 0
  private gaze: { x: number; y: number; z: number; yaw: number; pitch: number; left: number } | null = null
  /** 这一 tick 要跳 */
  hop = false
  /** 抬头低头每 tick 最多转多少（原版 getMaxHeadXRot） */
  get headTilt(): number {
    return 40
  }

  constructor(kind: MobKind, x: number, y: number, z: number, yaw = 0) {
    super(kind, x, y, z, yaw)
    const a = this.type.attributes!
    this.body.stepHeight = a.step_height
    this.vitals.safeFall = a.safe_fall_distance
  }

  // ---------------------------------------------------------------- 每 tick

  protected override ai(world: MobWorld, input: MoveInput): void {
    this.world = world
    this.ticks++
    this.noActionTime++
    if (this.biteTime > 0) this.biteTime--
    if (this.hurtType && this.ticks - this.hurtAt > 40) this.hurtType = null
    if (this.hurtWho && (this.ticks - this.hurtAt > 100 || !this.being(this.hurtWho)?.alive)) this.hurtWho = null
    const f = this.foe && this.being(this.foe)
    if (this.foe && (!f || !f.alive)) this.foe = null
    // 坐在车船上走不了（原版坐船的时候关掉 MOVE、JUMP）
    // v49：背上的生物带路的时候什么都听它的；自己在上面带路的照常想去哪
    this.goals.blocked = this.led ? MOVE | LOOK | JUMP : this.riding && !this.steers ? MOVE | JUMP : 0
    this.hop = false
    if (this.idle) this.goals.clear()
    else if (this.ticks <= 1 || (this.ticks + this.id) % 2 === 0) {
      this.targets.choose()
      this.goals.choose()
    } else {
      this.targets.run(false)
      this.goals.run(false)
    }
    this.think(world, input)
    this.followPath(input)
    if (this.hop) input.jump = true
    const g = this.gaze
    if (g && g.left-- > 0) this.lookAt(g.x, g.y, g.z, g.yaw, g.pitch)
    else {
      this.gaze = null
      this.headYaw = approachDeg(this.headYaw, this.yaw, 10)
      if (!this.idle) this.pitch = 0
    }
  }
  /** 目标跑完以后，自己还要做的 */
  protected think(_world: MobWorld, _input: MoveInput): void {}
  /** 这会儿什么目标都不跑（被人骑着） */
  get idle(): boolean {
    return false
  }

  // ---------------------------------------------------------------- 看、走

  being(f: Foe): MobPlayer | null {
    return this.world ? seen(this.world, f) : null
  }
  /** 看着一个点（原版 LookControl.setLookAt：说一次管 2 tick） */
  face(p: { x: number; y: number; z: number }, yaw = 10, pitch = this.headTilt): void {
    this.gaze = { x: p.x, y: p.y, z: p.z, yaw, pitch, left: 2 }
  }
  watch(p: MobPlayer, yaw?: number, pitch?: number): void {
    this.face({ x: p.x, y: p.eyeY, z: p.z }, yaw, pitch)
  }
  get moving(): boolean {
    return !!this.path && this.path.length > 0
  }
  halt(): void {
    this.path = null
  }
  walkTo(p: Vec3, speed: number): boolean {
    return this.navigate(this.world, { x: Math.floor(p.x), y: Math.floor(p.y + 0.01), z: Math.floor(p.z) }, speed)
  }
  /** 改快慢，路不变 */
  set pace(k: number) {
    this.speedMod = k
  }
  get pace(): number {
    return this.speedMod
  }
  roam(h: number, v: number, dry: boolean): PathNode | null {
    return this.randomPos(this.world, h, v, dry)
  }
  /** 往离他远的那边挑个地方 */
  awayFrom(from: Vec3, h: number, v: number): PathNode | null {
    return awayFrom(this.world, this.pos, this.body.body.height, from, h, v, (x, y, z) => this.walkValue(this.world, x, y, z))
  }
  canSee(p: MobPlayer): boolean {
    const b = this.body
    return this.world.hostile?.lineOfSight({ x: b.pos.x, y: b.pos.y + b.body.eye, z: b.pos.z }, { x: p.x, y: p.eyeY, z: p.z }) ?? true
  }
  /** 身边的生物（原版 getEntitiesOfClass(getBoundingBox().inflate(h, v, h))） */
  around(h: number, v = h): Mob[] {
    const b = this.box
    return (this.world.nearMobs?.(new AABB(b.minX - h, b.minY - v, b.minZ - h, b.maxX + h, b.maxY + v, b.maxZ + h)) ?? []).filter((m) => m !== this && !m.dead)
  }
  /** 最近的一只；看得见的才算 */
  nearest(range: number, ok: (m: Mob) => boolean, v = 4): Mob | null {
    let best: Mob | null = null
    let bd = range * range
    for (const m of this.around(range, v)) {
      const d = dist2(m.pos, this.pos)
      if (d <= bd && ok(m) && this.canSee(this.being(m)!)) [best, bd] = [m, d]
    }
    return best
  }

  // ---------------------------------------------------------------- 打、挨打

  get reach(): number {
    return Math.sqrt(2.04) - 0.6
  }
  inReach(p: MobPlayer): boolean {
    const b = this.box
    const w = (p.width ?? 0.6) / 2
    const r = this.reach
    return new AABB(b.minX - r, b.minY, b.minZ - r, b.maxX + r, b.maxY, b.maxZ + r).intersects(new AABB(p.x - w, p.y, p.z - w, p.x + w, p.y + (p.height ?? 1.8), p.z + w))
  }
  get bite(): number {
    return this.type.attributes!.attack_damage ?? 2
  }
  get name(): string {
    return MOB_NAMES[this.kind]
  }
  /** 咬一口；返回伤没伤到 */
  strike(f: Foe): boolean {
    this.biteTime = 6
    if (f === 'player') return this.world.hostile?.attackPlayer(this, this.bite) ?? false
    return f.hurtBy('mob_attack', this.bite, { from: this.pos, by: this.name, byMob: this })
  }
  override hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    if (!super.hurtBy(type, amount, opts)) return false
    this.hurtType = type
    this.hurtAt = this.ticks
    const who = opts.byPlayer ? 'player' : opts.byMob
    if (who) this.hurtWho = who
    return true
  }
  protected override onHurt(): void {
    this.noActionTime = 0
  }
  override get panicking(): boolean {
    return !!this.hurtType && this.alarming(this.hurtType)
  }
  /** 哪些伤害会吓跑它 */
  alarming(type: string): boolean {
    return ALARMING.test(type)
  }

  // ---------------------------------------------------------------- 被人右键

  /** 爱吃的递到嘴边 */
  use(world: MobWorld, hand: Hand): Used | null {
    this.world = world
    return this.nibble(hand)
  }
  /** 喂（原版 Animal.mobInteract） */
  protected nibble(hand: Hand): Used | null {
    if (!hand.item || !this.likes(hand.item) || !this.feed(this.world)) return null
    return this.eaten(hand)
  }
  protected eaten(hand: Hand): Used {
    return hand.item === 'minecraft:rabbit_stew' ? { take: 1, left: 'minecraft:bowl' } : { take: 1 }
  }

  /** 能不能打它（认了主的不打主人） */
  mayAttack(_f: Foe): boolean {
    return true
  }
  /** 自己挨了打，要不要叫上它 */
  packs(_o: Critter, _who: Foe): boolean {
    return true
  }

  /** 离人远了会自己消失（没认主的猫、豹猫） */
  get fades(): boolean {
    return false
  }
  /** 能不能和它生宝宝（原版 canMate） */
  matches(o: Mob): boolean {
    return o.kind === this.kind
  }
  /** 生出来的宝宝像谁 */
  foal(_other: Mob, _baby: Mob): void {}
  /** 生出来是什么种类 */
  foalKind(_other: Mob): MobKind {
    return this.kind
  }
}

// ---------------------------------------------------------------- 大家都用得上的目标

abstract class Own<T extends Critter = Critter> extends Goal {
  constructor(protected readonly m: T) {
    super()
  }
  protected get r(): number {
    return this.m.world.random()
  }
  protected chance(n: number): boolean {
    return Math.floor(this.r * n) === 0
  }
}
export { Own as CritterGoal }

/** 在水里往上游（原版 FloatGoal） */
export class Float extends Own {
  readonly uses = JUMP
  override readonly everyTick = true
  canUse(): boolean {
    const b = this.m.body
    return (b.inWater && b.waterHeight > (b.body.eye < 0.4 ? 0 : 0.4)) || b.inLava
  }
  override tick(): void {
    if (this.r < 0.8) this.m.hop = true
  }
}

/** 吓跑（原版 PanicGoal）：着火了先找水 */
export class Panic extends Own {
  readonly uses = MOVE
  constructor(
    m: Critter,
    private readonly speed: number
  ) {
    super(m)
  }
  private to: PathNode | null = null
  canUse(): boolean {
    if (!this.m.panicking) return false
    this.to = (this.m.vitals.onFire && this.water()) || this.m.roam(5, 4, false)
    return !!this.to
  }
  private water(): PathNode | null {
    const { x, y, z } = this.m.pos
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)]
    let best: PathNode | null = null
    let bd = Infinity
    for (let a = -5; a <= 5; a++)
      for (let c = -5; c <= 5; c++)
        for (const b of [0, -1, 1]) {
          const d = Math.abs(a) + Math.abs(b) + Math.abs(c)
          if (d < bd && FLUID_KIND[this.m.world.block(i + a, j + b, k + c)] === FluidKind.water) [best, bd] = [{ x: i + a, y: j + b, z: k + c }, d]
        }
    return best
  }
  override canContinue(): boolean {
    return this.m.moving
  }
  override start(): void {
    this.m.walkTo(this.to!, this.speed)
  }
}

/** 生宝宝（原版 BreedGoal） */
export class Breed extends Own {
  readonly uses = MOVE | LOOK
  constructor(
    m: Critter,
    private readonly speed: number
  ) {
    super(m)
  }
  private mate: Mob | null = null
  private time = 0
  canUse(): boolean {
    this.mate = this.m.love > 0 ? (this.m.world.love?.mate(this.m) ?? null) : null
    return !!this.mate
  }
  override canContinue(): boolean {
    const o = this.mate!
    return !o.dead && !o.removed && o.love > 0 && this.time < 60 && !o.panicking
  }
  override stop(): void {
    this.mate = null
    this.time = 0
  }
  override tick(): void {
    const [m, o] = [this.m, this.mate!]
    m.watch(m.being(o)!)
    m.walkTo(o.pos, this.speed)
    if (++this.time >= this.wait(60) && dist2(m.pos, o.pos) < 9) m.world.love!.breed(m, o)
  }
}

/** 跟着拿好吃的人（原版 TemptGoal） */
export class Tempt extends Own {
  readonly uses = MOVE | LOOK
  constructor(
    m: Critter,
    private readonly speed: number,
    private readonly tasty: (item: string) => boolean,
    /** 人一动就吓跑（猫） */
    private readonly shy = false,
    private readonly allowed: () => boolean = () => true,
    /** 走到离人多近停下 */
    private readonly near = 2.5
  ) {
    super(m)
  }
  private calm = 0
  private last = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0 }
  running = false
  private who(): MobPlayer | null {
    const p = this.m.world.player
    return p?.alive && [p.held, p.off].some((i) => !!i && this.tasty(i)) && dist2(p, this.m.pos) < 100 ? p : null
  }
  canUse(): boolean {
    if (this.calm > 0) {
      this.calm--
      return false
    }
    return this.allowed() && !!this.who()
  }
  /** 吓不吓得跑 */
  scares = (): boolean => this.shy
  override canContinue(): boolean {
    const p = this.m.world.player
    if (p && this.scares()) {
      const now = { x: p.x, y: p.y, z: p.z, pitch: (Math.asin(-(p.look?.y ?? 0)) * 180) / Math.PI, yaw: (Math.atan2(-(p.look?.x ?? 0), p.look?.z ?? 1) * 180) / Math.PI }
      if (dist2(p, this.m.pos) < 36) {
        if (dist2(now, this.last) > 0.010000000000000002) return false
        if (Math.abs(now.pitch - this.last.pitch) > 5 || Math.abs(now.yaw - this.last.yaw) > 5) return false
      } else this.last = now
      this.last.pitch = now.pitch
      this.last.yaw = now.yaw
    }
    return this.canUse()
  }
  override start(): void {
    const p = this.m.world.player!
    Object.assign(this.last, { x: p.x, y: p.y, z: p.z })
    this.running = true
  }
  override stop(): void {
    this.m.halt()
    this.calm = this.wait(100)
    this.running = false
  }
  override tick(): void {
    const [m, p] = [this.m, this.m.world.player]
    if (!p) return
    m.watch(p, 30)
    if (dist2(p, m.pos) < this.near ** 2) m.halt()
    else m.walkTo(p, this.speed)
  }
}

/** 小的跟着大的（原版 FollowParentGoal） */
export class FollowParent extends Own {
  readonly uses = 0
  constructor(
    m: Critter,
    private readonly speed: number
  ) {
    super(m)
  }
  protected parent: Vec3 | null = null
  private next = 0
  canUse(): boolean {
    this.parent = this.m.isBaby ? this.m.world.adultNear(this.m) : null
    return !!this.parent && dist2(this.parent, this.m.pos) >= 9
  }
  override canContinue(): boolean {
    const d = this.parent ? dist2(this.parent, this.m.pos) : 0
    return this.m.isBaby && d >= 9 && d <= 256
  }
  override start(): void {
    this.next = 0
  }
  override tick(): void {
    if (--this.next > 0) return
    this.next = this.wait(10)
    this.m.walkTo(this.parent!, this.speed)
  }
}

/** 闲逛（原版 WaterAvoidingRandomStrollGoal）：在水里的话先上岸 */
export class Stroll extends Own {
  readonly uses = MOVE
  constructor(
    m: Critter,
    private readonly speed: number
  ) {
    super(m)
  }
  private to: PathNode | null = null
  canUse(): boolean {
    if (this.m.noActionTime >= 100 && !this.m.persistent && this.m.fades) return false
    if (!this.chance(this.wait(120))) return false
    this.to = (this.m.body.inWater && this.m.roam(15, 7, true)) || this.m.roam(10, 7, true)
    return !!this.to
  }
  override canContinue(): boolean {
    return this.m.moving
  }
  override start(): void {
    this.m.walkTo(this.to!, this.speed)
  }
  override stop(): void {
    this.m.halt()
  }
}

/** 看看人（原版 LookAtPlayerGoal） */
export class Watch extends Own {
  readonly uses = LOOK
  constructor(
    m: Critter,
    private readonly range: number
  ) {
    super(m)
  }
  private time = 0
  canUse(): boolean {
    const p = this.m.world.player
    return this.r < 0.02 && !!p?.alive && dist2(p, this.m.pos) <= this.range ** 2
  }
  override canContinue(): boolean {
    const p = this.m.world.player
    return !!p?.alive && dist2(p, this.m.pos) <= this.range ** 2 && this.time > 0
  }
  override start(): void {
    this.time = this.wait(40 + Math.floor(this.r * 40))
  }
  override tick(): void {
    this.m.watch(this.m.world.player!)
    this.time--
  }
}

/** 随便看看（原版 RandomLookAroundGoal） */
export class LookAround extends Own {
  readonly uses = MOVE | LOOK
  override readonly everyTick = true
  private at = { x: 0, z: 0 }
  private time = 0
  canUse(): boolean {
    return this.r < 0.02
  }
  override canContinue(): boolean {
    return this.time >= 0
  }
  override start(): void {
    const a = Math.PI * 2 * this.r
    this.at = { x: Math.cos(a), z: Math.sin(a) }
    this.time = 20 + Math.floor(this.r * 20)
  }
  override tick(): void {
    this.time--
    const { x, y, z } = this.m.pos
    this.m.face({ x: x + this.at.x, y: y + this.m.body.body.eye, z: z + this.at.z })
  }
}

/** 扑过去（原版 LeapAtTargetGoal）：离目标 2..4 格、站在地上 */
export class Leap extends Own {
  readonly uses = JUMP | MOVE
  constructor(
    m: Critter,
    private readonly up: number
  ) {
    super(m)
  }
  private prey: MobPlayer | null = null
  canUse(): boolean {
    const p = (this.prey = this.m.foe && this.m.being(this.m.foe))
    if (!p) return false
    const d = dist2(p, this.m.pos)
    return d >= 4 && d <= 16 && this.m.body.onGround && this.chance(this.wait(5))
  }
  override canContinue(): boolean {
    return !this.m.body.onGround
  }
  override start(): void {
    const p = this.prey!
    const v = this.m.body.velocity
    let [x, z] = [p.x - this.m.pos.x, p.z - this.m.pos.z]
    const l = Math.hypot(x, z)
    if (l * l > 1e-7) [x, z] = [(x / l) * 0.4 + v.x * 0.2, (z / l) * 0.4 + v.z * 0.2]
    this.m.body.velocity = { x, y: f32(this.up), z }
  }
}

/** 追上去咬（原版 MeleeAttackGoal） */
export class Melee extends Own {
  readonly uses = MOVE | LOOK
  constructor(
    m: Critter,
    private readonly speed: number,
    /** 看不见了也接着追 */
    private readonly blind: boolean
  ) {
    super(m)
  }
  private recalc = 0
  private cool = 0
  private was = { x: 0, y: 0, z: 0 }
  private asked = -100
  private get prey(): MobPlayer | null {
    return this.m.foe && this.m.being(this.m.foe)
  }
  canUse(): boolean {
    if (this.m.ticks - this.asked < 20) return false
    this.asked = this.m.ticks
    const p = this.prey
    return !!p?.alive && (this.m.walkTo(p, this.speed) || this.m.inReach(p))
  }
  override canContinue(): boolean {
    const p = this.prey
    return !!p?.alive && p.targetable !== false && (this.blind || this.m.moving)
  }
  override start(): void {
    this.recalc = this.cool = 0
  }
  override stop(): void {
    const p = this.prey
    if (p?.targetable === false) this.m.foe = null
    this.m.halt()
  }
  override readonly everyTick = true
  override tick(): void {
    const [m, p] = [this.m, this.prey]
    if (!p) return
    m.watch(p, 30, 30)
    this.recalc = Math.max(this.recalc - 1, 0)
    if ((this.blind || m.canSee(p)) && this.recalc <= 0 && (dist2(p, this.was) >= 1 || this.r < 0.05 || !m.moving)) {
      this.was = { x: p.x, y: p.y, z: p.z }
      this.recalc = 4 + Math.floor(this.r * 7)
      const d = dist2(p, m.pos)
      if (d > 1024) this.recalc += 10
      else if (d > 256) this.recalc += 5
      if (!m.walkTo(p, this.speed)) this.recalc += 15
    }
    this.cool = Math.max(this.cool - 1, 0)
    if (this.cool <= 0 && m.inReach(p) && m.canSee(p)) {
      this.cool = 20
      m.strike(m.foe!)
    }
  }
}

/** 躲开（原版 AvoidEntityGoal）：离得不到 7 格就跑，不然走 */
export class Avoid extends Own {
  readonly uses = MOVE
  constructor(
    m: Critter,
    private readonly who: () => MobPlayer | null,
    private readonly walk: number,
    private readonly sprint: number
  ) {
    super(m)
  }
  private from: MobPlayer | null = null
  private to: PathNode | null = null
  canUse(): boolean {
    const p = (this.from = this.who())
    if (!p) return false
    this.to = this.m.awayFrom(p, 16, 7)
    return !!this.to && dist2(this.to, p) >= dist2(this.m.pos, p)
  }
  override canContinue(): boolean {
    return this.m.moving
  }
  override start(): void {
    this.m.walkTo(this.to!, this.walk)
  }
  override stop(): void {
    this.from = null
  }
  override tick(): void {
    const p = this.who() ?? this.from!
    this.m.pace = dist2(this.m.pos, p) < 49 ? this.sprint : this.walk
  }
}

// ---------------------------------------------------------------- 找谁打

/** 盯着一个目标（原版 TargetGoal）：太远、看不见 60 tick 就算了 */
export abstract class Hunt extends Own {
  readonly uses = TARGET
  protected prey: Foe | null = null
  private unseen = 0
  constructor(
    m: Critter,
    protected readonly mustSee: boolean
  ) {
    super(m)
  }
  /** 打不打得了 */
  protected fair(f: Foe | null): boolean {
    const p = f && this.m.being(f)
    return !!p?.alive && p.targetable !== false && f !== this.m && this.m.mayAttack(f as Foe)
  }
  override canContinue(): boolean {
    const f = this.m.foe ?? this.prey
    const p = f && this.m.being(f)
    if (!f || !p?.alive || p.targetable === false) return false
    const range = this.m.type.attributes!.follow_range ?? 16
    if (dist2(p, this.m.pos) > range * range) return false
    if (this.mustSee) {
      if (this.m.canSee(p)) this.unseen = 0
      else if (++this.unseen > this.wait(60)) return false
    }
    this.m.foe = f
    return true
  }
  override start(): void {
    this.unseen = 0
    this.m.foe = this.prey
  }
  override stop(): void {
    this.m.foe = null
    this.prey = null
  }
}

/** 最近的（原版 NearestAttackableTargetGoal）：every tick 找一次 */
export class Nearest extends Hunt {
  constructor(
    m: Critter,
    private readonly find: (range: number) => Foe | null,
    private readonly every = 10
  ) {
    super(m, true)
  }
  canUse(): boolean {
    if (this.every > 0 && !this.chance(this.wait(this.every))) return false
    this.prey = this.find(this.m.type.attributes!.follow_range ?? 16)
    return this.fair(this.prey)
  }
}

/** 谁打我我打谁（原版 HurtByTargetGoal），叫上身边的同类 */
export class Revenge extends Hunt {
  private done = -1
  constructor(m: Critter) {
    super(m, true)
  }
  canUse(): boolean {
    const m = this.m
    if (!m.hurtWho || m.hurtAt === this.done) return false
    this.prey = m.hurtWho
    return this.fair(this.prey)
  }
  override start(): void {
    this.done = this.m.hurtAt
    super.start()
    const who = this.prey!
    const r = this.m.type.attributes!.follow_range ?? 16
    for (const o of this.m.around(r, 10)) if (o instanceof Critter && o.kind === this.m.kind && !o.foe && this.m.packs(o, who)) o.foe = who
  }
}

/** 看得见这个人吗：隐身、蹲着的近了才发现 */
export function notice(m: Critter, range: number): 'player' | null {
  const p = m.world.player
  if (!p?.alive || p.targetable === false) return null
  const d = Math.max(range * visibility(p, m.kind), 2)
  return dist2(p, m.pos) <= d * d && m.canSee(p) ? 'player' : null
}
