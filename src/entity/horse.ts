import { jumpFactorAt, type MoveInput } from '../control/movement'
import type { Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'
import type { BlockSound } from '../sound/tables'
import { cos, sin } from '../terrain/worldgen/math/Mth'
import { Breed, CritterGoal, Float, FollowParent, LookAround, Panic, Stroll, Tempt, Watch, type Hand, type Used } from './critter'
import type { Dice } from './goals'
import { type HurtBy, Mob, type MobSave, type MobWorld } from './mob'
import type { MobKind } from './types'
import { SADDLE } from './mount'
import { Bronco, Buck, rollHealth, type BroncoSave, type Meal } from './bronco'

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

/** 马铠：护甲、韧性 */
export const HORSE_ARMOR: Record<string, [number, number]> = {
  'minecraft:leather_horse_armor': [3, 0],
  'minecraft:iron_horse_armor': [5, 0],
  'minecraft:golden_horse_armor': [7, 0],
  'minecraft:diamond_horse_armor': [11, 2]
}
/** 喂什么：回多少血、小马长大多少秒、加多少脾气、能不能让它求爱 */
const MEALS: Record<string, Meal> = {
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

const rollSpeed = (d: Dice) => (0.44999998807907104 + d.nextDouble() * 0.3 + d.nextDouble() * 0.3 + d.nextDouble() * 0.3) * 0.25
const rollJump = (d: Dice) => 0.4000000059604645 + d.nextDouble() * 0.2 + d.nextDouble() * 0.2 + d.nextDouble() * 0.2

export interface HorseSave extends BroncoSave {
  coat?: number
  marks?: number
  saddle?: ItemStack
  armor?: ItemStack
}

export class Horse extends Bronco {
  coat = 0
  marks = 0
  protected readonly meals = MEALS

  /** 低头吃草、抬起前腿，各抬了多少（0..1） */
  standing = false
  eat = 0
  prevEat = 0
  rear = 0
  prevRear = 0
  private standFor = 0
  private springing = false
  private leaping = false
  private steps = 0

  constructor(...a: ConstructorParameters<typeof Bronco>) {
    super(...a)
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
    this.raise(o, baby)
  }
  override matches(o: Mob): boolean {
    return o instanceof Horse && this.kind !== 'mule' && o.kind !== 'mule' && this.fit && o.fit
  }

  // ---------------------------------------------------------------- 身上的东西

  get canChest(): boolean {
    return this.kind !== 'horse'
  }
  override wears(item: string): boolean {
    return this.kind === 'horse' && !!HORSE_ARMOR[item]
  }
  override putArmor(st: ItemStack | null): void {
    if (st && this.ticks > 20 && st.item !== this.armor?.item) this.noise.at('horse.armor', 0.5)
    this.armor = st
    const [armor, toughness] = HORSE_ARMOR[st?.item ?? ''] ?? [0, 0]
    this.vitals.armor = armor
    this.vitals.toughness = toughness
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

  // ---------------------------------------------------------------- 抬腿、发脾气

  private stand(on: boolean): void {
    if (on) this.eating = false
    this.standing = on
    this.standFor = on ? 1 : 0
  }
  override angry(): void {
    if (this.standing) return
    this.stand(true)
    this.noise.call(`${this.kind}.angry`)
  }
  /** 站着抬一下前腿，叫一声 */
  whinny(): void {
    this.stand(true)
    this.noise.call(this.mood)
  }
  override hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    if (!super.hurtBy(type, amount, opts)) return false
    if (this.dice.nextInt(3) === 0) this.stand(true)
    return true
  }

  // ---------------------------------------------------------------- 每 tick

  /** 吃草、抬着腿、装了鞍有人骑：自己不走 */
  protected override get frozen(): boolean {
    return this.dead || (!!this.riders.length && !!this.saddle) || this.eating || this.standing
  }

  protected override think(world: MobWorld, input: MoveInput): void {
    super.think(world, input)
    if (this.driven) this.drive(input)
    else if (this.frozen) this.halt()
  }
  override jump(n: number): void {
    if (this.saddle && n >= 0) {
      this.springing = true
      this.stand(true)
    }
    super.jump(n)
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
      const { spring } = this
      if (spring > 0) {
        this.leaping = true
        input.kick = () => this.bound(spring, forward, yaw)
      }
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
  private bound(spring: number, forward: number, yaw: number): void {
    const b = this.body
    const v = b.velocity
    v.y = f32(f32(f32(f32(this.stats.jump) * spring) * jumpFactorAt(b, this.world)) + b.jumpBoost)
    if (forward <= 0) return
    const a = f32(yaw * f32(Math.PI / 180))
    v.x += f32(f32(f32(-0.4) * sin(a)) * spring)
    v.z += f32(f32(f32(0.4) * cos(a)) * spring)
  }
  get jumping(): boolean {
    return this.leaping
  }

  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    if (!this.driven) this.body.airSpeed = null
    if (this.standFor > 0 && ++this.standFor > 20) this.stand(false)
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
    const h: HorseSave = this.pack()
    if (this.coat) h.coat = this.coat
    if (this.marks) h.marks = this.marks
    if (this.saddle) h.saddle = this.saddle
    if (this.armor) h.armor = this.armor
    return { ...super.toJSON(), horse: h }
  }
  protected override restore(s: MobSave): void {
    const h = s.horse
    if (!h) return
    this.unpack(h)
    this.coat = h.coat ?? 0
    this.marks = h.marks ?? 0
    this.saddle = h.saddle ?? null
    this.putArmor(h.armor ?? null)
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
