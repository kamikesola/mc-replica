import type { Vec3 } from '../control/physics'
import { Avoid, Critter, CritterGoal, dist2, Float, Panic, Stroll } from '../entity/critter'
import { JUMP, LOOK, MOVE } from '../entity/goals'
import type { Mob, MobPlayer, MobSave, MobWorld } from '../entity/mob'
import type { MobKind } from '../entity/types'
import type { ItemStack } from '../items/items'
import { potionEffects, potionStack } from '../items/potions'
import { Shop, type ShopSave, type Seller } from './shop'
import { newOffers, type Offer, type TradeRandom } from './trades'

/**
 * 流浪商人（v51，原版 WanderingTrader）：挂 6 样东西，前 5 样从一堆便宜的里挑，最后一样从好东西里挑；卖完了不补货，不分级，不记名声。
 *
 * 天黑了喝一瓶隐身药水，天亮了喝一桶奶。见了僵尸、劫掠的绕着走。来了以后先往人那边走，待 40 分钟就走，
 * 他牵着的两只羊驼跟着一起走。什么时候来，见 caravan.ts。
 */

export const PEDLAR = 'minecraft:wandering_trader'
/** 见了谁躲，离多远就躲（我们有的这几种） */
const FEARED: Partial<Record<MobKind, number>> = { zombie: 8, zombie_villager: 8, zoglin: 10 }
const NIGHT_CAP = potionStack('minecraft:potion', 'minecraft:invisibility')
const MILK: ItemStack = { item: 'minecraft:milk_bucket', count: 1 }

export interface TraderSave {
  shop?: ShopSave
  /** 还待多久；0 是不走（刷怪蛋放出来的） */
  stay?: number
  /** 往哪走 */
  to?: [number, number, number]
  /** 别走远了：中心、多远 */
  near?: [number, number, number, number]
}

export class Trader extends Critter implements Seller {
  readonly shop = new Shop()
  readonly job = PEDLAR
  readonly level = null
  customer: string | null = null
  /** 还待多久；0 是一直在 */
  despawn = 0
  to: Vec3 | null = null
  near: { at: Vec3; r: number } | null = null
  /** 举着的：正在喝的药水、奶 */
  sipping: ItemStack | null = null

  constructor(...a: ConstructorParameters<typeof Critter>) {
    super(...a)
    this.goals
      .add(0, new Float(this))
      .add(0, new Sip(this, NIGHT_CAP, 'wandering_trader.disappeared', (w) => night(w) && !this.hidden))
      .add(0, new Sip(this, MILK, 'wandering_trader.reappeared', (w) => !night(w) && this.hidden))
      .add(1, new Haggle(this))
      .add(1, new Avoid(this, () => this.scary(), 0.5, 0.5))
      .add(1, new Panic(this, 0.5))
      .add(1, new Attend(this))
      .add(2, new Wander(this, 2, 0.35))
      .add(4, new Return(this, 0.35))
      .add(8, new Stroll(this, 0.35))
      .add(9, new Greet(this))
      .add(10, new Peer(this))
  }

  override get persistent(): boolean {
    return true
  }
  override get loves(): boolean {
    return false
  }
  override get mood(): string | null {
    return this.customer ? 'wandering_trader.trade' : 'wandering_trader.ambient'
  }
  get hidden(): boolean {
    return this.vitals.effects.has('invisibility')
  }
  /** 举给人看的（画的时候和村民用同一个字段） */
  get showing(): string | null {
    return this.sipping?.item ?? null
  }
  private scary(): MobPlayer | null {
    const m = this.nearest(12, (o) => (FEARED[o.kind] ?? 0) ** 2 >= dist2(o.pos, this.pos), 3)
    return m && this.being(m)
  }

  // ---------------------------------------------------------------- 做买卖

  offers(random: () => number = Math.random): Offer[] {
    if (!this.shop.offers) {
      const r: TradeRandom = { nextInt: (n) => Math.floor(random() * n), nextFloat: random }
      this.shop.offers = [...newOffers(PEDLAR, 1, { type: 'plains' }, r, 5), ...newOffers(PEDLAR, 2, { type: 'plains' }, r, 1)]
    }
    return this.shop.offers
  }
  serve(who: string): boolean {
    if (this.dead || this.customer || !this.offers().length) return false
    this.customer = who
    return true
  }
  stopTrading(): void {
    this.customer = null
  }
  sold(o: Offer, world: MobWorld): void {
    o.uses++
    this.noise.quietly()
    if (o.gives) world.village?.xp({ x: this.pos.x, y: this.pos.y + 0.5, z: this.pos.z }, 3 + Math.floor(world.random() * 4))
    this.noise.call('wandering_trader.yes')
  }

  // ---------------------------------------------------------------- 每 tick

  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    if (this.despawn > 0 && !this.customer && --this.despawn === 0) this.removed = true
  }
  /** 挨打的那一下，买卖就不做了 */
  protected override onHurt(): void {
    super.onHurt()
    this.stopTrading()
  }
  override xpReward(): number {
    return 0
  }
  /** 喝完了 */
  gulp(st: ItemStack): void {
    if (st === MILK) this.vitals.effects.clear()
    else for (const [id, amp, ticks] of potionEffects(st)) this.vitals.addEffect(id, amp, ticks)
  }

  override toJSON(): MobSave {
    const t: TraderSave = {}
    if (this.shop.offers) t.shop = this.shop.save(0)
    if (this.despawn) t.stay = this.despawn
    if (this.to) t.to = [this.to.x, this.to.y, this.to.z]
    if (this.near) t.near = [this.near.at.x, this.near.at.y, this.near.at.z, this.near.r]
    return { ...super.toJSON(), trader: t }
  }
  protected override restore(s: MobSave): void {
    const t = s.trader
    if (!t) return
    if (t.shop) this.shop.load(t.shop, 0)
    this.despawn = t.stay ?? 0
    if (t.to) this.to = { x: t.to[0], y: t.to[1], z: t.to[2] }
    if (t.near) this.near = { at: { x: t.near[0], y: t.near[1], z: t.near[2] }, r: t.near[3] }
  }
}
export const isTrader = (m: Mob): m is Trader => m instanceof Trader

const night = (w: MobWorld): boolean => (w.hostile ? !w.hostile.isDay : Math.abs((w.timeOfDay ?? 0) - 0.5) < 0.25)

// ---------------------------------------------------------------- 想干什么

/** 喝一口（原版 UseItemGoal）：别的事照做 */
class Sip extends CritterGoal<Trader> {
  readonly uses = 0
  override readonly everyTick = true
  private left = 0
  constructor(
    m: Trader,
    private readonly drink: ItemStack,
    private readonly after: string,
    private readonly when: (w: MobWorld) => boolean
  ) {
    super(m)
  }
  canUse(): boolean {
    return !this.m.sipping && this.when(this.m.world)
  }
  override canContinue(): boolean {
    return this.left > 0
  }
  override start(): void {
    this.left = 32
    this.m.sipping = this.drink
  }
  override tick(): void {
    // 喝到最后几口才有声音，隔 4 tick 一口（原版 shouldEmitUseEffects）
    if (this.left <= 25 && this.left % 4 === 0) this.m.noise.at(this.drink === MILK ? 'wandering_trader.drink_milk' : 'wandering_trader.drink_potion', 0.5, 0.9 + Math.random() * 0.1)
    if (--this.left === 0) this.m.gulp(this.drink)
  }
  override stop(): void {
    this.m.sipping = null
    this.m.noise.at(this.after, 1, 0.9 + Math.random() * 0.2)
  }
}

/** 有客人：站住（原版 TradeWithPlayerGoal）；客人走远了、挨了打就不做了 */
class Haggle extends CritterGoal<Trader> {
  readonly uses = JUMP | MOVE
  canUse(): boolean {
    const { m } = this
    const p = m.world.player
    return !!m.customer && !m.dead && !m.body.inWater && m.body.onGround && !!p && p.id === m.customer && dist2(p, m.pos) <= 16
  }
  override start(): void {
    this.m.halt()
  }
  override stop(): void {
    this.m.stopTrading()
  }
}
/** 看着客人（原版 LookAtTradingPlayerGoal） */
class Attend extends CritterGoal<Trader> {
  readonly uses = LOOK
  canUse(): boolean {
    return !!this.m.customer && !!this.m.world.player
  }
  override tick(): void {
    this.m.watch(this.m.world.player!)
  }
}
/** 3 格里来了人：站住看他（原版 InteractGoal） */
class Greet extends CritterGoal<Trader> {
  readonly uses = LOOK | MOVE
  private left = 0
  private get who(): MobPlayer | null {
    const p = this.m.world.player
    return p?.alive && dist2(p, this.m.pos) <= 9 ? p : null
  }
  canUse(): boolean {
    return !!this.who
  }
  override canContinue(): boolean {
    return !!this.who && this.left > 0
  }
  override start(): void {
    this.left = this.wait(40 + Math.floor(this.r * 40))
  }
  override tick(): void {
    this.left--
    if (this.who) this.m.watch(this.who)
  }
}
/** 看看边上的生物（原版 LookAtPlayerGoal(Mob, 8)） */
class Peer extends CritterGoal<Trader> {
  readonly uses = LOOK
  private left = 0
  private at: Mob | null = null
  canUse(): boolean {
    this.at = this.r < 0.02 ? this.m.nearest(8, () => true, 3) : null
    return !!this.at
  }
  override canContinue(): boolean {
    return !!this.at && !this.at.dead && !this.at.removed && dist2(this.at.pos, this.m.pos) <= 64 && this.left > 0
  }
  override start(): void {
    this.left = this.wait(40 + Math.floor(this.r * 40))
  }
  override tick(): void {
    this.left--
    this.m.watch(this.m.being(this.at!)!)
  }
}
/** 往人那边走（原版 WanderToPositionGoal）：远的话一段一段走 */
class Wander extends CritterGoal<Trader> {
  readonly uses = MOVE
  constructor(
    m: Trader,
    private readonly stop2: number,
    private readonly speed: number
  ) {
    super(m)
  }
  canUse(): boolean {
    const { m } = this
    return !!m.to && dist2(m.to, m.pos) > this.stop2 ** 2
  }
  override stop(): void {
    this.m.to = null
    this.m.halt()
  }
  override tick(): void {
    const { m } = this
    if (!m.to || m.moving) return
    const [p, t] = [m.pos, m.to]
    const d = Math.sqrt(dist2(p, t))
    const k = d > 10 ? 10 / d : 1
    m.walkTo({ x: p.x + (t.x - p.x) * k, y: p.y + (t.y - p.y) * k, z: p.z + (t.z - p.z) * k }, this.speed)
  }
}
/** 走远了就回来（原版 MoveTowardsRestrictionGoal） */
class Return extends CritterGoal<Trader> {
  readonly uses = MOVE
  canUse(): boolean {
    const { m } = this
    if (!m.near || dist2(m.near.at, m.pos) < m.near.r ** 2) return false
    const [p, t] = [m.pos, m.near.at]
    const d = Math.sqrt(dist2(p, t))
    const k = Math.min(1, 12 / d)
    return m.walkTo({ x: p.x + (t.x - p.x) * k, y: p.y + (t.y - p.y) * k, z: p.z + (t.z - p.z) * k }, this.speed)
  }
  constructor(
    m: Trader,
    private readonly speed: number
  ) {
    super(m)
  }
  override canContinue(): boolean {
    return this.m.moving
  }
}
