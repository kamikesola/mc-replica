import type { MoveInput } from '../control/movement'
import type { Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'
import { cos, sin } from '../terrain/worldgen/math/Mth'
import type { Foe } from './brain'
import { Bronco, Buck, rollHealth, type BroncoSave, type Meal } from './bronco'
import { Breed, type Critter, CritterGoal, dist2, Float, FollowParent, Hunt, LookAround, Nearest, Panic, Stroll, Tempt, Watch, type Hand, type Used } from './critter'
import { LOOK, MOVE } from './goals'
import { byMob, knotOf } from './leash'
import type { Mob, MobPlayer, MobSave, MobWorld } from './mob'
import { mobTarget } from './monster'
import { ThrownItem } from './thrown'
import { Wolf } from './wolf'

/**
 * 羊驼（v51，原版 Llama、TraderLlama）：能背东西，不能装鞍，骑上去也不听人的。
 *
 * 力气 1 到 5，背的箱子每一点力气 3 格。背上铺地毯。
 * 谁打它，它朝谁吐一口；野狼靠近也吐，狼见了力气大的绕着走。
 * 牵着一只，边上 9 格里没人牵的自己排到后面，一只跟一只，最多十只。
 * 流浪商人的羊驼（trader_llama）：牵着它的商人走了，它也走；你把它牵走了，它就留下来。
 */

export const LLAMA_COATS = ['creamy', 'white', 'brown', 'gray'] as const
const MEALS: Record<string, Meal> = { 'minecraft:wheat': [2, 10, 3], 'minecraft:hay_block': [10, 90, 6, true] }
const HAY = 'minecraft:hay_block'
const CARPET = /^minecraft:(\w+)_carpet$/
/** 地毯是什么颜色；不是染色地毯的（苔藓地毯）null */
export const carpetOf = (item: string | undefined): string | null => {
  const c = CARPET.exec(item ?? '')?.[1]
  return c && !/moss/.test(c) ? c : null
}
const f32 = Math.fround

export interface LlamaSave extends BroncoSave {
  coat: number
  strength: number
  carpet?: ItemStack
  /** 商人的羊驼：还待多久 */
  stay?: number
}

export class Llama extends Bronco {
  coat = 0
  strength = 1
  override readonly temperMax = 30
  protected readonly meals = MEALS
  protected override readonly heelPace = 2
  /** 落地没有马蹄那一声 */
  protected override readonly landing = null
  /** 排队：前面是谁、后面是谁 */
  lead: Llama | null = null
  tail: Llama | null = null
  /** 吐过一口了，消气 */
  spat = false

  constructor(...a: ConstructorParameters<typeof Bronco>) {
    super(...a)
    this.goals
      .add(0, new Float(this))
      .add(1, new Buck(this, 1.2))
      .add(2, new Caravan(this))
      .add(3, new Spit(this, 1.25, 40, 20, (p) => this.spit(p)))
      .add(3, new Panic(this, 1.2))
      .add(4, new Breed(this, 1))
      .add(5, new Tempt(this, 1.25, (i) => i === HAY))
      .add(6, new FollowParent(this, 1))
      .add(7, new Stroll(this, 0.7))
      .add(8, new Watch(this, 6))
      .add(9, new LookAround(this))
    this.targets.add(1, new Huff(this)).add(2, new Nearest(this, (r) => this.nearest(r * 0.25, (m) => m instanceof Wolf && !m.tame)))
  }

  // ---------------------------------------------------------------- 生下来是什么样

  /** coat：一群一个颜色 */
  override outfit(_random?: () => number, coat?: number): void {
    const d = this.dice
    this.strength = 1 + d.nextInt(d.nextFloat() < f32(0.04) ? 5 : 3)
    this.coat = coat ?? d.nextInt(LLAMA_COATS.length)
    this.become({ ...this.stats, health: rollHealth(d) })
  }
  override foal(o: Mob, baby: Mob): void {
    if (!(o instanceof Llama) || !(baby instanceof Llama)) return
    const d = this.dice
    this.raise(o, baby)
    let n = d.nextInt(Math.max(this.strength, o.strength)) + 1
    if (d.nextFloat() < f32(0.03)) n++
    baby.strength = Math.min(5, n)
    baby.coat = d.nextBoolean() ? this.coat : o.coat
  }
  override matches(o: Mob): boolean {
    return o !== this && o instanceof Llama && this.fit && o.fit
  }

  // ---------------------------------------------------------------- 身上的东西

  override get canSaddle(): boolean {
    return false
  }
  override get canChest(): boolean {
    return true
  }
  protected override get room(): number {
    return 3 * this.strength
  }
  /** 穿的地方铺地毯 */
  override wears(item: string): boolean {
    return !!carpetOf(item)
  }
  override putArmor(st: ItemStack | null): void {
    if (st && this.ticks > 20 && st.item !== this.armor?.item) this.noise.at('llama.swag', 0.5)
    this.armor = st
  }

  // ---------------------------------------------------------------- 右键

  override use(world: MobWorld, hand: Hand): Used | null {
    this.world = world
    const { item } = hand
    if (this.riders.length) return this.nibble(hand)
    if (!this.isBaby && this.tamed && hand.sneaking) return { open: true }
    if (item) {
      if (this.likes(item)) return this.meal(item) ? { take: 1 } : null
      if (!this.tamed) {
        this.angry()
        return {}
      }
      if (item === 'minecraft:chest' && !this.chested) {
        this.putChest()
        return { take: 1 }
      }
      if (!this.isBaby && this.wears(item) && !this.armor) {
        this.putArmor({ item, count: 1 })
        return { take: 1 }
      }
    }
    if (this.isBaby) return null
    this.eating = false
    return { ride: true }
  }
  /** 骑上去也不听话，客人那边等主人说 */
  ready(): boolean {
    return false
  }
  override heeds(): boolean {
    return false
  }
  override angry(): void {
    this.noise.call('llama.angry')
  }

  // ---------------------------------------------------------------- 吐口水

  spit(p: MobPlayer): void {
    const { x, z } = this.pos
    const w = this.body.body.width
    const a = f32(this.yaw * f32(Math.PI / 180))
    const from = { x: x - (w + 1) * 0.5 * sin(a), y: this.pos.y + this.body.body.eye - f32(0.1), z: z + (w + 1) * 0.5 * cos(a) }
    const [dx, dz] = [p.x - x, p.z - z]
    const dy = p.y + (p.height ?? 1.8) / 3 - from.y
    const s = new ThrownItem('llama_spit', from.x, from.y, from.z, mobTarget(this))
    s.shoot(dx, dy + Math.sqrt(dx * dx + dz * dz) * 0.20000000298023224, dz, 1.5, 10, this.world.random)
    this.world.hostile?.throwItem?.(s)
    this.noise.at('llama.spit', 1, 1 + (Math.random() - Math.random()) * 0.2)
    this.spat = true
  }

  // ---------------------------------------------------------------- 排队

  /** 跟到 o 后面 */
  join(o: Llama): void {
    this.lead = o
    o.tail = this
  }
  quit(): void {
    if (this.lead) this.lead.tail = null
    this.lead = null
  }
  protected override get clingy(): boolean {
    return !this.lead && super.clingy
  }

  protected override think(world: MobWorld, input: MoveInput): void {
    super.think(world, input)
    if (this.frozen) this.halt()
  }

  /** 踩什么都是软软的一下 */
  tread(): { id: string; volume: number } {
    return { id: 'entity.llama.step', volume: 0.15 }
  }

  // ---------------------------------------------------------------- 坐在背上（原版 getPassengerAttachmentPoint）

  seat(attach: number): Vec3 {
    const s = this.scale
    const a = f32(this.yaw * f32(Math.PI / 180))
    const back = -0.3 * s
    return { x: this.pos.x - back * sin(a), y: this.pos.y + (this.age < 0 ? (1.87 - 0.8125) * s : 1.37) - attach, z: this.pos.z + back * cos(a) }
  }

  // ---------------------------------------------------------------- 存档

  protected keep(): LlamaSave {
    const s: LlamaSave = { ...this.pack(), coat: this.coat, strength: this.strength }
    if (this.armor) s.carpet = this.armor
    return s
  }
  override toJSON(): MobSave {
    return { ...super.toJSON(), llama: this.keep() }
  }
  protected override restore(s: MobSave): void {
    const h = s.llama
    if (!h) return
    this.unpack(h)
    this.coat = h.coat
    this.strength = h.strength
    this.armor = h.carpet ?? null
  }
}

/** 商人牵着的羊驼（原版 TraderLlama） */
export class TraderLlama extends Llama {
  /** 没人要的话还待多久 */
  despawn = 47999

  constructor(...a: ConstructorParameters<typeof Llama>) {
    super(...a)
    this.goals.add(1, new Panic(this, 2))
    this.targets.add(1, new Guard(this))
  }
  /** 牵着它的商人 */
  private get master(): (Mob & { despawn: number }) | null {
    const m = this.tie?.startsWith('m:') ? (this.world?.nearMobs?.(this.box.inflate(12, 12, 12)) ?? []).find((o) => o.tag && byMob(o.tag) === this.tie) : null
    return m && 'despawn' in m ? (m as Mob & { despawn: number }) : null
  }
  get boss(): Critter | null {
    return this.master as unknown as Critter | null
  }
  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    // 有主人了、被别人牵着、背上有人：不走
    const boss = this.master
    if (this.dead || this.tamed || (this.tie && !boss) || this.riders.length) return
    this.despawn = boss ? boss.despawn - 1 : this.despawn - 1
    if (this.despawn > 0) return
    this.tie = null
    this.removed = true
  }
  protected override keep(): LlamaSave {
    return { ...super.keep(), stay: this.despawn }
  }
  protected override restore(s: MobSave): void {
    super.restore(s)
    this.despawn = s.llama?.stay ?? this.despawn
  }
}

// ---------------------------------------------------------------- 想干什么

/** 排队（原版 LlamaFollowCaravanGoal）：9 格里有牵着的、后面还没人的，就跟上去 */
class Caravan extends CritterGoal<Llama> {
  readonly uses = MOVE
  private speed = 2.1
  private hurry = 0
  canUse(): boolean {
    const { m } = this
    if (m.tie || m.lead) return false
    const near = m.around(9, 4).filter((o): o is Llama => o instanceof Llama)
    const pick = (ok: (o: Llama) => boolean) => near.filter(ok).sort((a, b) => dist2(a.pos, m.pos) - dist2(b.pos, m.pos))[0]
    // 先接在别人后面，没有队伍就跟着牵着的那只
    const o = pick((l) => !!l.lead && !l.tail) ?? pick((l) => !!l.tie && !l.tail)
    if (!o || dist2(o.pos, m.pos) < 4 || (!o.tie && !this.led(o, 1))) return false
    m.join(o)
    return true
  }
  /** 往前数，8 只以内有牵着的 */
  private led(o: Llama, n: number): boolean {
    for (let l: Llama = o; n <= 8 && l.lead; l = l.lead, n++) if (l.lead.tie) return true
    return false
  }
  override canContinue(): boolean {
    const { m } = this
    if (!m.lead || m.lead.dead || m.lead.removed || !this.led(m, 0)) return false
    if (dist2(m.lead.pos, m.pos) > 676) {
      if (this.speed <= 3) {
        this.speed *= 1.2
        this.hurry = this.wait(40)
        return true
      }
      if (this.hurry === 0) return false
    }
    if (this.hurry > 0) this.hurry--
    return true
  }
  override stop(): void {
    this.m.quit()
    this.speed = 2.1
  }
  override tick(): void {
    const { m } = this
    if (!m.lead || knotOf(m.tie)) return
    const [p, o] = [m.pos, m.lead.pos]
    const d = Math.sqrt(dist2(p, o))
    const k = Math.max(d - 2, 0) / (d || 1)
    if (k > 0) m.walkTo({ x: p.x + (o.x - p.x) * k, y: p.y + (o.y - p.y) * k, z: p.z + (o.z - p.z) * k }, this.speed)
    else m.halt()
  }
}

/**
 * 隔着一段扔东西（原版 RangedAttackGoal）：够得着、看见他有一会儿了就站住，隔 every tick 扔一个。羊驼、雪傀儡用
 */
export class Spit extends CritterGoal {
  readonly uses = MOVE | LOOK
  override readonly everyTick = true
  private at = -1
  private seen = 0
  constructor(
    m: Critter,
    private readonly speed: number,
    private readonly every: number,
    private readonly range: number,
    private readonly shoot: (p: MobPlayer) => void
  ) {
    super(m)
  }
  private get prey(): MobPlayer | null {
    const p = this.m.foe && this.m.being(this.m.foe)
    return p?.alive ? p : null
  }
  canUse(): boolean {
    return !!this.prey
  }
  override canContinue(): boolean {
    return this.canUse()
  }
  override stop(): void {
    this.at = -1
    this.seen = 0
  }
  override tick(): void {
    const { m, prey: p } = this
    if (!p) return
    const d2 = dist2(p, m.pos)
    const sees = m.canSee(p)
    this.seen = sees ? this.seen + 1 : 0
    if (d2 > this.range ** 2 || this.seen < 5) m.walkTo(p, this.speed)
    else m.halt()
    m.watch(p, 30, 30)
    if (--this.at === 0) {
      if (!sees) return
      this.shoot(p)
      this.at = this.every
    } else if (this.at < 0) this.at = this.every
  }
}

/** 谁打它它吐谁（原版 LlamaHurtByTargetGoal）：吐过一口就算了 */
class Huff extends Hunt {
  private done = -1
  constructor(private readonly llama: Llama) {
    super(llama, false)
  }
  canUse(): boolean {
    const { m } = this
    if (!m.hurtWho || m.hurtAt === this.done) return false
    this.prey = m.hurtWho
    return this.fair(this.prey)
  }
  override start(): void {
    this.done = this.m.hurtAt
    super.start()
  }
  override canContinue(): boolean {
    if (!this.llama.spat) return super.canContinue()
    this.llama.spat = false
    return false
  }
}

/** 谁打了牵着它的商人，它吐谁（原版 TraderLlamaDefendWanderingTraderGoal） */
class Guard extends Hunt {
  private done = -1
  constructor(private readonly llama: TraderLlama) {
    super(llama, false)
  }
  canUse(): boolean {
    const boss = this.llama.boss
    if (!boss) return false
    this.prey = boss.hurtWho as Foe | null
    return !!this.prey && boss.hurtAt !== this.done && this.fair(this.prey)
  }
  override start(): void {
    this.done = this.llama.boss?.hurtAt ?? -1
    super.start()
  }
}
