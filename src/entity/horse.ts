import { jumpFactorAt, type MoveInput } from '../control/movement'
import type { Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'
import { attributeValue } from '../items/enchant'
import type { BlockSound } from '../sound/tables'
import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import { cos, sin } from '../terrain/worldgen/math/Mth'
import { Breed, Critter, CritterGoal, dist2, Float, FollowParent, LookAround, Panic, Stroll, Tempt, Watch, type Hand, type Used } from './critter'
import { MOVE, type Dice } from './goals'
import { type HurtBy, Mob, type MobSave, type MobWorld } from './mob'
import type { MobKind } from './types'
import type { Vehicle } from './vehicle'

/**
 * 马、驴、骡（v39，原版 AbstractHorse、Horse、AbstractChestedHorse）。
 *
 * 每一匹跑多快、跳多高、多少血都不一样，生下来就定了；宝宝在爸妈中间，再随机偏一点。
 * 驯服：骑上去，过一会儿它抽签，抽得比脾气小就服了，不然把人甩下来，脾气加 5。喂东西也能加脾气。
 * 装上鞍才听人的。它也是一种能坐的东西（Vehicle），坐上去、下来、镜头都和船、矿车走同一条路。
 */

export const isHorse = (k: string): k is HorseKind => k === 'horse' || k === 'donkey' || k === 'mule'
export type HorseKind = 'horse' | 'donkey' | 'mule'
/** 七种毛色、五种花纹（原版 Variant、Markings 的顺序） */
export const COATS = ['white', 'creamy', 'chestnut', 'brown', 'black', 'gray', 'darkbrown'] as const
export const MARKS = ['none', 'white', 'white_field', 'white_dots', 'black_dots'] as const

export const SADDLE = 'minecraft:saddle'
/** 马铠：护甲、韧性 */
export const HORSE_ARMOR: Record<string, [number, number]> = {
  'minecraft:leather_horse_armor': [3, 0],
  'minecraft:iron_horse_armor': [5, 0],
  'minecraft:golden_horse_armor': [7, 0],
  'minecraft:diamond_horse_armor': [11, 2]
}
/** 喂什么：回多少血、小马长大多少秒、加多少脾气、能不能让它求爱 */
const MEALS: Record<string, [heal: number, grow: number, temper: number, love?: boolean]> = {
  'minecraft:wheat': [2, 20, 3],
  'minecraft:sugar': [1, 30, 3],
  'minecraft:hay_block': [20, 180, 0],
  'minecraft:apple': [3, 60, 3],
  'minecraft:golden_carrot': [4, 60, 5, true],
  'minecraft:golden_apple': [10, 240, 10, true],
  'minecraft:enchanted_golden_apple': [10, 240, 10, true]
}
const TREATS = /^minecraft:(golden_carrot|golden_apple|enchanted_golden_apple)$/
const f32 = Math.fround

export interface Stats {
  health: number
  speed: number
  jump: number
}
const rollHealth = (d: Dice) => f32(15 + d.nextInt(8) + d.nextInt(9))
const rollSpeed = (d: Dice) => (0.44999998807907104 + d.nextDouble() * 0.3 + d.nextDouble() * 0.3 + d.nextDouble() * 0.3) * 0.25
const rollJump = (d: Dice) => 0.4000000059604645 + d.nextDouble() * 0.2 + d.nextDouble() * 0.2 + d.nextDouble() * 0.2
/** 最差、最好能有多少（宝宝不会超出去） */
const RANGE: Record<keyof Stats, [number, number]> = { health: [15, 30], speed: [f32(0.44999998807907104 * 0.25), f32((0.44999998807907104 + 0.3 * 3) * 0.25)], jump: [f32(0.4000000059604645), f32(0.4000000059604645 + 0.2 * 3)] }

/** 宝宝的一项（原版 createOffspringAttribute）：爸妈的平均，加上三个随机数的平均 × 爸妈差多少；出了界就弹回来 */
export function inherit(a: number, b: number, [lo, hi]: [number, number], d: Dice): number {
  const c = (v: number) => Math.min(Math.max(v, lo), hi)
  ;[a, b] = [c(a), c(b)]
  const spread = Math.abs(a - b) + 0.15 * (hi - lo) * 2
  const v = (a + b) / 2 + spread * ((d.nextDouble() + d.nextDouble() + d.nextDouble()) / 3 - 0.5)
  return v > hi ? hi - (v - hi) : v < lo ? lo + (lo - v) : v
}

export interface HorseSave extends Stats {
  tame?: boolean
  owner?: string
  temper?: number
  coat?: number
  marks?: number
  saddle?: ItemStack
  armor?: ItemStack
  /** 驴、骡背着箱子：里面的 15 格 */
  chest?: (ItemStack | null)[]
  bred?: boolean
  eating?: boolean
}

/** 人在马上按着什么 */
export interface Reins {
  left: number
  forward: number
  /** 原版的 yRot、xRot */
  yaw: number
  pitch: number
}

export class Horse extends Critter implements Vehicle {
  tamed = false
  owner: string | null = null
  temper = 0
  coat = 0
  marks = 0
  stats: Stats
  saddle: ItemStack | null = null
  armor: ItemStack | null = null
  chested = false
  items: (ItemStack | null)[] = []
  /** 骑着它的（现在只有玩家会骑） */
  readonly riders: object[] = []
  reins: Reins | null = null
  private bred = false

  /** 低头吃草、抬起前腿，各抬了多少（0..1） */
  eating = false
  standing = false
  eat = 0
  prevEat = 0
  rear = 0
  prevRear = 0
  private eatFor = 0
  private standFor = 0
  /** 甩尾巴 */
  tailSwing = 0
  /** 松开跳跃键攒下来的力气，这一 tick 用掉 */
  private spring = 0
  private springing = false
  private leaping = false
  private steps = 0

  constructor(...a: ConstructorParameters<typeof Critter>) {
    super(...a)
    const t = this.type.attributes!
    this.stats = { health: t.max_health, speed: t.movement_speed, jump: t.jump_strength }
    this.vitals.fallScale = 0.5
    this.vitals.fell = (far, n) => this.landed(far, n)
    this.goals
      .add(0, new Float(this))
      .add(1, new Panic(this, 1.2))
      .add(1, new Buck(this, 1.2))
      .add(2, new Breed(this, 1))
      .add(3, new Tempt(this, 1.25, (i) => TREATS.test(i)))
      .add(4, new FollowParent(this, 1))
      .add(6, new Stroll(this, 0.7))
      .add(7, new Watch(this, 6))
      .add(8, new LookAround(this))
      .add(9, new Restless(this))
  }

  // ---------------------------------------------------------------- 生下来是什么样

  /** 刚刷出来（原版 finalizeSpawn → randomizeAttributes）；coat：一群马是同一种毛色 */
  override outfit(_random?: () => number, coat?: number): void {
    const d = this.dice
    if (this.kind === 'horse') {
      this.coat = coat ?? d.nextInt(COATS.length)
      this.marks = d.nextInt(MARKS.length)
    }
    const health = rollHealth(d)
    if (this.kind === 'horse') this.become({ health, speed: rollSpeed(d), jump: rollJump(d) })
    else this.become({ ...this.stats, health })
  }
  private become(s: Stats): void {
    this.stats = s
    this.vitals.maxHealth = this.vitals.health = f32(s.health)
  }
  /** 改它跑多快、跳多高、多少血（给 mod 脚本） */
  retrain(s: Partial<Stats>): boolean {
    const ok = (v: number | undefined, hi: number) => v === undefined || (Number.isFinite(v) && v > 0 && v <= hi)
    if (!ok(s.speed, 2) || !ok(s.jump, 5) || !ok(s.health, 1024)) return false
    const { health } = this.vitals
    this.become({ ...this.stats, ...s })
    this.vitals.health = Math.min(health, this.vitals.maxHealth)
    return true
  }
  override foalKind(o: Mob): MobKind {
    return this.kind === o.kind ? this.kind : 'mule'
  }
  override foal(o: Mob, baby: Mob): void {
    if (!(o instanceof Horse) || !(baby instanceof Horse)) return
    const d = this.dice
    if (baby.kind === 'horse') {
      const i = d.nextInt(9)
      baby.coat = i < 4 ? this.coat : i < 8 ? o.coat : d.nextInt(COATS.length)
      const j = d.nextInt(5)
      baby.marks = j < 2 ? this.marks : j < 4 ? o.marks : d.nextInt(MARKS.length)
    }
    const mix = (k: keyof Stats) => inherit(this.stats[k], o.stats[k], RANGE[k], d)
    const health = mix('health')
    const jump = mix('jump')
    baby.become({ health, jump, speed: mix('speed') })
    baby.bred = true
  }
  /** 能不能生宝宝（原版 canParent）：驯服了、没人骑、没受伤 */
  private get fit(): boolean {
    return !this.riders.length && !this.riding && this.tamed && !this.isBaby && this.vitals.health >= this.vitals.maxHealth && this.love > 0
  }
  override matches(o: Mob): boolean {
    return o instanceof Horse && this.kind !== 'mule' && o.kind !== 'mule' && this.fit && o.fit
  }

  // ---------------------------------------------------------------- 身上的东西

  get canSaddle(): boolean {
    return !this.dead && !this.isBaby && this.tamed
  }
  get canChest(): boolean {
    return this.kind !== 'horse'
  }
  putSaddle(st: ItemStack | null): void {
    if (st && !this.saddle && this.ticks > 20) this.noise.at('horse.saddle', 0.5)
    this.saddle = st
  }
  putArmor(st: ItemStack | null): void {
    if (st && this.ticks > 20 && st.item !== this.armor?.item) this.noise.at('horse.armor', 0.5)
    this.armor = st
    const [armor, toughness] = HORSE_ARMOR[st?.item ?? ''] ?? [0, 0]
    this.vitals.armor = armor
    this.vitals.toughness = toughness
  }
  private putChest(): void {
    this.chested = true
    this.items = Array<ItemStack | null>(15).fill(null)
    this.noise.at(`${this.kind}.chest`, 1, 1 + (Math.random() - Math.random()) * 0.2)
  }
  override get belongings(): ItemStack[] {
    return [this.saddle, this.armor, ...(this.chested ? [{ item: 'minecraft:chest', count: 1 }] : []), ...this.items].filter((s) => s !== null)
  }

  // ---------------------------------------------------------------- 右键

  override use(world: MobWorld, hand: Hand): Used | null {
    this.world = world
    const { item } = hand
    if (this.riders.length) return this.nibble(hand)
    // 蹲着右键驯服了的：看它背的东西
    if (!this.isBaby && this.tamed && hand.sneaking) return { open: true }
    if (item) {
      if (this.likes(item)) return this.meal(item) ? { take: 1 } : null
      if (!this.tamed) {
        this.angry()
        return {}
      }
      const gear = this.fits(item)
      if (gear) {
        if (gear === 'chest') this.putChest()
        else if (gear === 'saddle') this.putSaddle({ item, count: 1 })
        else this.putArmor({ item, count: 1 })
        return { take: 1 }
      }
    }
    if (this.isBaby) return null
    this.eating = false
    this.stand(false)
    return { ride: true }
  }

  /** 这样东西能给它装上：箱子、鞍、马铠 */
  private fits(item: string): 'chest' | 'saddle' | 'armor' | null {
    if (item === 'minecraft:chest') return this.canChest && !this.chested ? 'chest' : null
    if (!this.canSaddle) return null
    if (item === SADDLE) return this.saddle ? null : 'saddle'
    return this.kind === 'horse' && HORSE_ARMOR[item] && !this.armor ? 'armor' : null
  }
  /** 右键它就骑上去，而且听话（v48，客人那边先问一声；和 use 是同一套规则） */
  ready({ item, sneaking }: Pick<Hand, 'item' | 'sneaking'>): boolean {
    if (this.dead || this.riders.length || !this.tamed || !this.saddle || this.isBaby || sneaking) return false
    return !item || (!this.likes(item) && !this.fits(item))
  }

  /** 喂（原版 handleEating）；什么用都没有就不吃 */
  private meal(item: string): boolean {
    const [heal, grow, temper, love] = MEALS[item]
    const v = this.vitals
    let ate = false
    if (love && this.tamed && this.age === 0 && this.love <= 0) {
      ate = true
      this.love = 600
      this.world.sparkle?.(this, 'heart', 7)
    }
    if (v.health < v.maxHealth) {
      v.heal(heal)
      ate = true
    }
    if (this.isBaby) {
      this.world.sparkle?.(this, 'happy', 1)
      this.ageUp(grow, false)
      ate = true
    }
    if (temper && (ate || !this.tamed) && this.temper < 100) {
      this.temper = Math.min(100, this.temper + temper)
      ate = true
    }
    if (ate) {
      this.tailSwing = 1
      this.noise.at(`${this.kind}.eat`, 1, 1 + (Math.random() - Math.random()) * 0.2)
    }
    return ate
  }

  // ---------------------------------------------------------------- 抬腿、发脾气

  private stand(on: boolean): void {
    if (on) this.eating = false
    this.standing = on
    this.standFor = on ? 1 : 0
  }
  angry(): void {
    if (this.standing) return
    this.stand(true)
    this.noise.call(`${this.kind}.angry`)
  }
  /** 站着抬一下前腿，叫一声 */
  whinny(): void {
    this.stand(true)
    this.noise.call(this.mood)
  }
  /** 把背上的甩下去 */
  throwOff(): void {
    this.riders.length = 0
    this.angry()
    this.world.sparkle?.(this, 'smoke', 7)
  }
  /** 服了 */
  tameTo(who: string): void {
    this.tamed = true
    this.owner = who
    this.world?.sparkle?.(this, 'heart', 7)
  }
  override hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    if (!super.hurtBy(type, amount, opts)) return false
    if (this.dice.nextInt(3) === 0) this.stand(true)
    return true
  }
  /** 摔疼了：背上的人也疼 */
  onThud: ((damage: number) => void) | null = null
  private landed(far: number, n: number): void {
    if (far > 1) this.noise.at('horse.land', 0.4)
    if (n > 0 && this.riders.length) this.onThud?.(n)
  }

  // ---------------------------------------------------------------- 每 tick

  /** 有人骑着、装了鞍：听他的 */
  get driven(): boolean {
    return !!this.riders.length && !!this.saddle && !!this.reins && !this.dead
  }
  override get idle(): boolean {
    return this.driven
  }
  override get movementSpeed(): number {
    return Math.max(0, attributeValue(this.vitals.effectMods, 'movement_speed', this.stats.speed))
  }
  /** 吃草、抬着腿、装了鞍有人骑：自己不走 */
  private get frozen(): boolean {
    return this.dead || (!!this.riders.length && !!this.saddle) || this.eating || this.standing
  }

  protected override think(world: MobWorld, input: MoveInput): void {
    const d = this.dice
    if (d.nextInt(200) === 0) this.tailSwing = 1
    if (d.nextInt(900) === 0 && !this.dead) this.vitals.heal(1)
    if (!this.eating && !this.riders.length && d.nextInt(300) === 0 && this.onGrass(world)) this.eating = true
    if (this.eating && ++this.eatFor > 50) {
      this.eatFor = 0
      this.eating = false
    }
    // 生出来的小马跟着大马
    if (this.bred && this.isBaby && !this.eating) {
      const mum = this.around(16).filter((m) => m instanceof Horse && m.bred && !m.isBaby).sort((a, b) => dist2(a.pos, this.pos) - dist2(b.pos, this.pos))[0]
      if (mum && dist2(mum.pos, this.pos) > 4 && !this.moving) this.walkTo(mum.pos, 1)
    }
    if (this.driven) this.drive(input)
    else if (this.frozen) this.halt()
  }
  private onGrass(world: MobWorld): boolean {
    const { x, y, z } = this.pos
    return NAME_BY_BLOCK[BLOCK_OF[world.block(Math.floor(x), Math.floor(y) - 1, Math.floor(z))]] === 'minecraft:grass_block'
  }

  /** 松开跳跃键：n 是攒了多少（0..100） */
  jump(n: number): void {
    if (!this.saddle) return
    if (n >= 0) {
      this.springing = true
      this.stand(true)
    }
    this.spring = n >= 90 ? 1 : f32(0.4 + (0.4 * Math.max(0, n)) / 90)
  }
  /** 起跳的声音（原版 handleStartJump） */
  jumped(): void {
    this.noise.at(`${this.kind}.jump`, 0.4)
  }

  /** 听人的（原版 tickRidden、getRiddenInput）：左右只有一半的力，后退只有四分之一 */
  private drive(input: MoveInput): void {
    const { left, forward, yaw, pitch } = this.reins!
    input.deg = yaw
    const b = this.body
    this.path = null
    this.yaw = this.headYaw = yaw
    this.pitch = pitch * 0.5
    if (forward <= 0) this.steps = 0
    const rooted = b.onGround && this.spring === 0 && this.standing && !this.springing
    if (b.onGround) {
      this.leaping = false
      if (this.spring > 0) this.bound(forward, yaw)
      this.spring = 0
    }
    if (rooted) input.forward = input.left = 0
    else {
      input.left = left * 0.5
      input.forward = forward > 0 ? forward : forward * 0.25
    }
    b.mobSpeed = f32(this.movementSpeed)
    b.airSpeed = f32(f32(this.movementSpeed) * f32(0.1))
  }
  private bound(forward: number, yaw: number): void {
    const b = this.body
    const v = b.velocity
    // 很小的速度先归零（原版 aiStep 一开始就做了，我们要等到 moveTick）
    if (Math.abs(v.x) < 0.003) v.x = 0
    if (Math.abs(v.z) < 0.003) v.z = 0
    v.y = f32(f32(f32(f32(this.stats.jump) * this.spring) * jumpFactorAt(b, this.world)) + b.jumpBoost)
    this.leaping = true
    if (forward <= 0) return
    const a = f32(yaw * f32(Math.PI / 180))
    v.x += f32(f32(f32(-0.4) * sin(a)) * this.spring)
    v.z += f32(f32(f32(0.4) * cos(a)) * this.spring)
  }
  get jumping(): boolean {
    return this.leaping
  }

  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    if (!this.driven) this.body.airSpeed = null
    if (this.standFor > 0 && ++this.standFor > 20) this.stand(false)
    if (this.tailSwing > 0 && ++this.tailSwing > 8) this.tailSwing = 0
    this.prevEat = this.eat
    this.eat = this.eating ? Math.min(1, this.eat + (1 - this.eat) * 0.4 + 0.05) : Math.max(0, this.eat - this.eat * 0.4 - 0.05)
    this.prevRear = this.rear
    if (this.standing) {
      this.prevEat = this.eat = 0
      this.rear = Math.min(1, this.rear + (1 - this.rear) * 0.4 + 0.05)
    } else {
      this.springing = false
      this.rear = Math.max(0, this.rear + (0.8 * this.rear ** 3 - this.rear) * 0.6 - 0.05)
    }
  }

  // ---------------------------------------------------------------- 能坐的东西（Vehicle）

  get velocity(): Vec3 {
    return this.body.velocity
  }
  drop(who: object): void {
    const i = this.riders.indexOf(who)
    if (i >= 0) this.riders.splice(i, 1)
    if (!this.riders.length) this.reins = null
  }
  /** 坐在背上哪：身子越高坐得越高；抬腿的时候往后仰 */
  seat(attach: number): Vec3 {
    const s = this.scale
    const up = { horse: 1.44375, donkey: 1.1125, mule: 1.2125 }[this.kind as HorseKind]
    const tilt = this.prevRear
    const a = -this.yaw * f32(Math.PI / 180)
    const back = -0.7 * tilt * s
    return { x: this.pos.x + back * sin(a), y: this.pos.y + up * s + 0.15 * tilt * s - attach, z: this.pos.z + back * cos(a) }
  }

  /** 踩一步响什么（原版 playStepSound）：有人骑着跑起来是“嘚嘚”，刚走、踩在木头上是闷的 */
  hoofs(t: BlockSound): [string, number][] {
    if (this.riders.length && this.kind === 'horse') {
      if (++this.steps <= 5) return [['entity.horse.step_wood', 0.15]]
      if (this.steps % 3 !== 0) return []
      return [['entity.horse.gallop', 0.15], ...(this.dice.nextInt(10) === 0 ? ([['entity.horse.breathe', 0.6]] as [string, number][]) : [])]
    }
    return [[/^block\.(wood|bamboo_wood|cherry_wood|nether_wood|stem)\./.test(t.step) ? 'entity.horse.step_wood' : 'entity.horse.step', 0.15]]
  }

  // ---------------------------------------------------------------- 存档

  override toJSON(): MobSave {
    const h: HorseSave = { ...this.stats }
    if (this.tamed) h.tame = true
    if (this.owner !== null) h.owner = this.owner
    if (this.temper) h.temper = this.temper
    if (this.coat) h.coat = this.coat
    if (this.marks) h.marks = this.marks
    if (this.saddle) h.saddle = this.saddle
    if (this.armor) h.armor = this.armor
    if (this.chested) h.chest = this.items
    if (this.bred) h.bred = true
    if (this.eating) h.eating = true
    return { ...super.toJSON(), horse: h }
  }
  protected override restore(s: MobSave): void {
    const h = s.horse
    if (!h) return
    this.become({ health: h.health, speed: h.speed, jump: h.jump })
    this.tamed = !!h.tame
    this.owner = h.owner ?? null
    this.temper = h.temper ?? 0
    this.coat = h.coat ?? 0
    this.marks = h.marks ?? 0
    this.saddle = h.saddle ?? null
    this.putArmor(h.armor ?? null)
    if (h.chest) {
      this.chested = true
      this.items = h.chest
    }
    this.bred = !!h.bred
    this.eating = !!h.eating
  }
}

/** 没驯服的背上有人：乱跑，平均 50 tick 抽一次签（原版 RunAroundLikeCrazyGoal） */
export class Buck extends CritterGoal<Horse> {
  readonly uses = MOVE
  constructor(
    m: Horse,
    private readonly speed: number
  ) {
    super(m)
  }
  canUse(): boolean {
    if (this.m.tamed || !this.m.riders.length) return false
    const to = this.m.roam(5, 4, false)
    return !!to && this.m.walkTo(to, this.speed)
  }
  override canContinue(): boolean {
    return !this.m.tamed && this.m.moving && !!this.m.riders.length
  }
  override tick(): void {
    const { m } = this
    const d = m.dice
    if (m.tamed || d.nextInt(this.wait(50)) !== 0 || !m.riders.length) return
    if (d.nextInt(100) < m.temper && m.world.mayTame?.(m) !== false) return m.tameTo(m.world.player?.id ?? 'player')
    m.temper = Math.min(100, m.temper + 5)
    m.throwOff()
  }
}

/** 站着站着抬一下前腿（原版 RandomStandGoal） */
class Restless extends CritterGoal<Horse> {
  readonly uses = 0
  override readonly everyTick = true
  private wait4 = -400
  canUse(): boolean {
    if (++this.wait4 <= 0 || this.m.dice.nextInt(1000) >= this.wait4) return false
    this.wait4 = -400
    return !this.m.eating && !this.m.standing && this.m.dice.nextInt(10) === 0
  }
  override canContinue(): boolean {
    return false
  }
  override start(): void {
    this.m.whinny()
  }
}
