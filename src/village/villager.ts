import type { MoveInput } from '../control/movement'
import { AABB, type Vec3 } from '../control/physics'
import { BrainMob } from '../entity/brainMob'
import type { Foe } from '../entity/brain'
import { senseHurt, senseItems, senseMobs, sensePlayer } from '../entity/brainParts'
import type { HurtBy, Mob, MobSave, MobWorld } from '../entity/mob'
import { findPath, standable, type PathNode } from '../entity/path'
import { sameItem, withCount } from '../items/inventory'
import { attributeValue } from '../items/enchant'
import { maxStack, type ItemStack } from '../items/items'
import { withState } from '../terrain/blocks'
import { Gossip, type GossipSave } from './gossip'
import './modTrades'
import { FOOD, sawGolem, SENSORS, wire } from './life'
import type { Spot3 } from './poi'
import { NONE, professionOf, typeOfBiome, type VillagerType } from './professions'
import { price, Shop, soldOut, type ShopSave } from './shop'
import type { Offer } from './trades'
import { judge, plan, type Deed } from './village'

export interface VillagerSave {
  type: VillagerType
  job: string
  level: number
  shop?: ShopSave
  /** 肚子里的、兜里的 */
  food?: number
  bag?: ItemStack[]
  gossip?: GossipSave
  /** 记着的地方 */
  home?: [number, number, number]
  site?: [number, number, number]
  meet?: [number, number, number]
  /** 离上次睡着、上次起来多久了 */
  slept?: number
  woke?: number
  /** 正躺在哪张床上 */
  bed?: [number, number, number]
}

/** 捡起来自己留着的（原版 #villager_picks_up：种子和吃的） */
const SEEDS = ['minecraft:wheat_seeds', 'minecraft:potato', 'minecraft:carrot', 'minecraft:beetroot_seeds', 'minecraft:torchflower_seeds', 'minecraft:pitcher_pod']
const PICKS = new Set([...SEEDS, 'minecraft:bread', 'minecraft:wheat', 'minecraft:beetroot'])
const SLOTS = 8
const DAY = 24000

/**
 * 村民（v40，原版 Villager）：每天干什么在 life.ts，卖什么在 shop.ts、trades.ts，名声在 gossip.ts。这里是他这个人：
 * 哪里人、干什么的、几级，兜里有什么，记着谁，睡没睡，正在和谁做买卖。
 *
 * 玩家一律用名字记（customer、gossip），不默认世界上只有一个玩家。
 */
export class Villager extends BrainMob {
  type_: VillagerType = 'plains'
  job: string = NONE
  level = 1
  readonly shop = new Shop()
  readonly gossip = new Gossip()
  /** 肚子里还有几分饱 */
  food = 0
  bag: ItemStack[] = []
  /** 正在和谁做买卖 */
  customer: string | null = null
  /** 躺着 */
  asleep = false
  /** 哪张床 */
  bed: Spot3 | null = null
  /** 举给人看的 */
  showing: string | null = null
  /** 摇头（原版 unhappyCounter） */
  unhappy = 0
  /** 结构里刚放下来的：不用走到工作方块跟前就有工作（原版 assignProfessionWhenSpawned） */
  fresh = false
  protected override readonly opensDoors = true

  private levelUpIn = 0
  /** 还不知道自己是哪里人 */
  undressed = false
  private levelUp = false
  /** 刚和谁做成一笔 */
  private dealt: string | null = null
  private lastGossip = -Infinity
  private lastDecay = 0
  private wasBaby = false
  private settled = false

  constructor(kind: 'villager', x: number, y: number, z: number, yaw = 0) {
    super(kind as never, x, y, z, yaw)
    this.brain.sense(senseMobs).sense(sensePlayer).sense(senseItems<Villager>((v, st) => v.wants(st))).sense(senseHurt)
    for (const [s, every] of SENSORS) this.brain.sense(s, every)
    wire(this)
  }

  // ---------------------------------------------------------------- 是什么人

  override get name(): string {
    return professionOf(this.job).name
  }
  override get evil(): boolean {
    return false
  }
  /** 会长大、能生 */
  override get loves(): boolean {
    return true
  }
  override get persistent(): boolean {
    return true
  }
  override get peaceable(): boolean {
    return true
  }
  override get movementSpeed(): number {
    return Math.max(0, attributeValue(this.vitals.effectMods, 'movement_speed', this.type.attributes!.movement_speed))
  }
  protected override get pathRange(): number {
    return 48
  }
  override get sightRange(): number {
    return 16
  }
  override get mood(): string | null {
    return this.asleep ? null : this.customer ? 'villager.trade' : 'villager.ambient'
  }
  /** 走路不挑草地 */
  protected override walkValue(): number {
    return 0
  }

  /** 换职业 */
  hire(job: string, world: MobWorld | null): void {
    if (job === this.job) return
    this.job = job
    this.shop.offers = null
    wire(this)
    if (world && job !== NONE) world.village?.hired?.(this, job)
  }

  // ---------------------------------------------------------------- 每 tick

  protected override ai(world: MobWorld, input: MoveInput): void {
    if (!world.hostile) return
    if (this.body.inWater && this.body.waterHeight > 0.4 && world.random() < 0.8) input.jump = true
    this.settle(world)
    if (this.undressed) dress(this, world.village?.biome(this.pos))
    if (this.unhappy > 0) this.unhappy--
    super.ai(world, input)
    // 躺着的不动
    if (this.asleep) {
      input.forward = 0
      input.jump = false
      this.halt()
    }
    if (this.isBaby !== this.wasBaby) {
      this.wasBaby = this.isBaby
      wire(this)
    }
    this.trade(world)
    if (world.griefing !== false) this.pickUp(world)
  }
  protected override decide(): void {}

  /** 刚来（新放的、区块回来了）：把记着的床、工作方块重新占上 */
  private settle(world: MobWorld): void {
    if (this.settled) return
    this.settled = true
    const poi = world.village?.poi
    for (const k of ['home', 'job_site', 'meeting_point'] as const) {
      const p = this.brain.get(k)
      if (p) poi?.take(p)
    }
    // 存的是“多久以前”，世界的 tick 每次进来都从头数，所以这时候才换算
    const s = this.saved
    const n = world.village?.now ?? 0
    this.brain.become(plan(world.village?.day ?? 0, this.isBaby))
    if (!s) return
    this.saved = null
    this.shop.load(s.shop ?? {}, n)
    if (s.slept !== undefined) this.brain.set('last_slept', n - s.slept)
    if (s.woke !== undefined) this.brain.set('last_woken', n - s.woke)
    if (s.bed) this.lieDown(world, { x: s.bed[0], y: s.bed[1], z: s.bed[2] })
  }

  // ---------------------------------------------------------------- 做买卖

  /** 挂着的买卖 */
  offers(random: () => number = Math.random): Offer[] {
    return this.shop.list(this.job, this.level, { type: this.type_ }, dice(random))
  }
  /** 有人右键：开张了返回 true；没东西卖就摇头 */
  serve(who: string, hero: number | null): boolean {
    if (this.dead || this.asleep || this.customer) return false
    if (this.isBaby || !this.offers().length) {
      this.shake()
      return false
    }
    this.shop.farewell()
    this.shop.greet(this.gossip.reputation(who), hero)
    this.customer = who
    return true
  }
  shake(): void {
    this.unhappy = 40
    this.noise.call('villager.no')
  }
  stopTrading(): void {
    this.customer = null
    this.shop.farewell()
  }
  /** 做成一笔 */
  sold(o: Offer, world: MobWorld): void {
    const got = this.shop.sold(o, this.level, dice(world.random))
    this.dealt = this.customer
    if (got.up) {
      this.levelUpIn = 40
      this.levelUp = true
    }
    if (got.orbs) world.village?.xp({ x: this.pos.x, y: this.pos.y + 0.5, z: this.pos.z }, got.orbs)
    this.noise.call('villager.yes')
  }
  private trade(world: MobWorld): void {
    if (!this.customer && this.levelUpIn > 0 && --this.levelUpIn <= 0) {
      if (this.levelUp) {
        this.level++
        this.shop.stock(this.job, this.level, { type: this.type_ }, dice(world.random))
        this.levelUp = false
      }
      this.vitals.addEffect('regeneration', 0, 200)
    }
    if (this.dealt) {
      judge(this.gossip, this.dealt, 'trade')
      this.show(world, 'happy')
      this.dealt = null
    }
    if (this.job === NONE && this.customer) this.stopTrading()
  }
  /** 你手里这样东西，能和我换什么（原版 ShowTradesToPlayer） */
  goods(item: string): string[] {
    if (!this.shop.offers) return []
    return this.shop.offers.filter((o) => !soldOut(o) && (o.a.item === item || o.b?.item === item) && price(o) > 0).map((o) => o.sell.item)
  }

  // ---------------------------------------------------------------- 名声、闲话

  /** 玩家做了什么 */
  hears(who: string, deed: Deed): void {
    judge(this.gossip, who, deed)
  }
  /** 碰头聊两句（原版 gossip）：一分钟一次；顺便看看要不要叫个铁傀儡 */
  gossipWith(world: MobWorld, o: Villager): void {
    const n = world.village?.now ?? 0
    if (n - this.lastGossip < 1200 || n - o.lastGossip < 1200) return
    this.gossip.hear(o.gossip, (k) => Math.floor(world.random() * k), 10)
    this.lastGossip = o.lastGossip = n
    this.callGolem(world, 5)
  }
  /** 过一天忘一点 */
  private fade(n: number): void {
    if (this.lastDecay === 0) this.lastDecay = n
    else if (n >= this.lastDecay + DAY) {
      this.gossip.decay()
      this.lastDecay = n
    }
  }

  // ---------------------------------------------------------------- 铁傀儡

  /** 想不想要一只铁傀儡：昨晚睡过觉，最近又没看见过（原版 wantsToSpawnGolem） */
  wantsGolem(n: number): boolean {
    const slept = this.brain.get('last_slept')
    return slept !== undefined && n - slept < DAY && !this.brain.has('golem_detected_recently')
  }
  /** 身边 10 格想要的够 need 个人，就来一只（原版 spawnGolemIfNeeded） */
  callGolem(world: MobWorld, need: number): void {
    const v = world.village
    if (!v || !this.wantsGolem(v.now)) return
    const near = [this, ...(world.nearMobs?.(this.boxAround(this.pos, 10)) ?? [])].filter((m, i, l): m is Villager => m instanceof Villager && l.indexOf(m) === i)
    if (near.filter((m) => m.wantsGolem(v.now)).slice(0, 5).length < need || !v.golem(this.pos)) return
    near.forEach(sawGolem)
  }

  // ---------------------------------------------------------------- 吃的、兜里的

  count(item: string): number {
    return this.bag.reduce((n, s) => n + (s.item === item ? s.count : 0), 0)
  }
  /** 去掉几个，返回真去掉的 */
  drop(item: string, n: number): number {
    let left = n
    for (let i = this.bag.length - 1; i >= 0 && left > 0; i--) {
      const s = this.bag[i]
      if (s.item !== item) continue
      const k = Math.min(left, s.count)
      s.count -= k
      left -= k
      if (s.count <= 0) this.bag.splice(i, 1)
    }
    return n - left
  }
  /** 收起来，返回放不下的 */
  stash(st: ItemStack): ItemStack | null {
    let n = st.count
    const max = maxStack(st.item)
    for (const s of this.bag) if (n > 0 && sameItem(s, st) && s.count < max) {
      const k = Math.min(n, max - s.count)
      s.count += k
      n -= k
    }
    while (n > 0 && this.bag.length < SLOTS) {
      const k = Math.min(n, max)
      this.bag.push(withCount(st, k))
      n -= k
    }
    return n > 0 ? withCount(st, n) : null
  }
  /** 这样东西捡不捡 */
  wants(st: ItemStack): boolean {
    if (!PICKS.has(st.item) && !professionOf(this.job).wants?.includes(st.item)) return false
    return this.bag.length < SLOTS || this.bag.some((s) => sameItem(s, st) && s.count < maxStack(s.item))
  }
  private pickUp(world: MobWorld): void {
    if (this.dead) return
    const b = this.box
    for (const e of world.items?.(new AABB(b.minX - 1, b.minY, b.minZ - 1, b.maxX + 1, b.maxY, b.maxZ + 1)) ?? []) {
      if (e.removed || e.pickupDelay > 0 || !this.wants(e.stack)) continue
      const left = this.stash(e.stack)
      if (left) e.stack = left
      else e.removed = true
    }
  }
  /** 兜里的够顶几分饱 */
  get foodPoints(): number {
    return this.bag.reduce((n, s) => n + (FOOD[s.item] ?? 0) * s.count, 0)
  }
  /** 能生孩子：大的、醒着、没在冷却、吃的够 12 分 */
  get canBreed(): boolean {
    return this.food + this.foodPoints >= 12 && !this.asleep && this.age === 0
  }
  eatAndDigest(): void {
    if (this.food < 12)
      for (const s of [...this.bag])
        for (let n = FOOD[s.item] ? s.count : 0; n > 0 && this.food < 12; n--) {
          this.food += FOOD[s.item]
          this.drop(s.item, 1)
        }
    this.food -= 12
  }
  /** 农民拿 3 个麦子做 1 个面包，一次最多 3 个；够 36 个就不做了 */
  bakeBread(world: MobWorld): void {
    if (this.count('minecraft:bread') > 36) return
    const n = Math.min(3, Math.floor(this.count('minecraft:wheat') / 3))
    if (!n) return
    this.drop('minecraft:wheat', n * 3)
    const left = this.stash({ item: 'minecraft:bread', count: n })
    if (left) world.spill?.(left, this.pos)
  }
  takeSeed(): string | null {
    const s = this.bag.find((x) => SEEDS.includes(x.item))
    if (!s) return null
    const { item } = s
    this.drop(item, 1)
    return item
  }
  /** 分给他一半（原版 throwHalfStack）：第一样拿得出手的 */
  share(world: MobWorld, items: string[], to: Villager): void {
    for (const s of this.bag) {
      if (!items.includes(s.item)) continue
      const n = s.count > maxStack(s.item) / 2 ? Math.floor(s.count / 2) : s.count > 24 ? s.count - 24 : 0
      if (!n) continue
      this.throwTo(world, withCount(s, n), to.pos)
      this.drop(s.item, n)
      return
    }
  }
  private throwTo(world: MobWorld, st: ItemStack, at: Vec3): void {
    const y = this.pos.y + this.body.body.eye - Math.fround(0.3)
    const d = { x: at.x - this.pos.x, y: at.y - this.pos.y, z: at.z - this.pos.z }
    const l = Math.hypot(d.x, d.y, d.z) || 1
    const k = Math.fround(0.3) / l
    world.toss?.(st, { x: this.pos.x, y, z: this.pos.z }, { x: d.x * k, y: d.y * k, z: d.z * k })
  }

  // ---------------------------------------------------------------- 生孩子

  /** 和 o 生一个（原版 getBreedOffspring）：一半是出生地的人，两成五随爸，两成五随妈 */
  child(o: Villager, world: MobWorld): Villager {
    const { x, y, z } = this.pos
    const baby = new Villager('villager', x, y, z)
    const r = world.random()
    const home = world.village?.biome(this.pos)
    baby.type_ = r < 0.5 && home ? typeOfBiome(home) : r < 0.75 ? this.type_ : o.type_
    baby.age = -DAY
    baby.syncBody()
    return baby
  }

  // ---------------------------------------------------------------- 睡觉

  lieDown(world: MobWorld, bed: Spot3): void {
    this.occupy(world, bed, true)
    this.asleep = true
    this.bed = { x: bed.x, y: bed.y, z: bed.z }
    this.body.pos.x = bed.x + 0.5
    this.body.pos.y = Math.max(this.body.pos.y, bed.y + 0.5625)
    this.body.pos.z = bed.z + 0.5
    this.body.velocity = { x: 0, y: 0, z: 0 }
    this.halt()
    this.brain.forget('walk_target', 'cant_reach_walk_target_since')
    if (this.customer) this.stopTrading()
  }
  getUp(world: MobWorld | null): void {
    if (!this.asleep) return
    this.asleep = false
    if (this.bed && world) this.occupy(world, this.bed, false)
    this.bed = null
    if (world?.village) this.brain.set('last_woken', world.village.now)
  }
  private occupy(world: MobWorld, p: Spot3, on: boolean): void {
    const s = world.block(p.x, p.y, p.z)
    const now = withState(s, { occupied: on })
    if (now !== s) world.setBlock(p.x, p.y, p.z, now)
  }

  // ---------------------------------------------------------------- 路

  /** 前面要走的几格 */
  get ahead(): readonly PathNode[] {
    return this.path ?? []
  }
  stands(world: MobWorld, x: number, y: number, z: number): boolean {
    return standable(world, x, y, z, this.body.body.height, true)
  }
  /** 走得到吗：离它 close 格以内算到 */
  canReach(world: MobWorld, to: Spot3, close: number): boolean {
    const p = this.pos
    const from = { x: Math.floor(p.x), y: Math.floor(p.y + 0.01), z: Math.floor(p.z) }
    const far = (n: PathNode) => Math.abs(n.x - to.x) + Math.abs(n.y - to.y) + Math.abs(n.z - to.z)
    if (far(from) <= close) return true
    const path = findPath(world, from, to, this.body.body.height, 1500, { doors: true, close })
    return !!path?.length && far(path[path.length - 1]) <= close
  }
  boxAround(p: Spot3, r = 1): AABB {
    return new AABB(p.x - r, p.y - r, p.z - r, p.x + r + 1, p.y + r + 1, p.z + r + 1)
  }

  // ---------------------------------------------------------------- 挨打、死

  show(world: MobWorld, kind: 'heart' | 'happy' | 'angry'): void {
    world.sparkle?.(this, kind, 5)
  }
  protected override attackedBy(world: MobWorld, by: Foe): void {
    if (by !== 'player') return
    const who = world.player?.id
    if (who) this.hears(who, 'hurt')
    if (!this.dead) this.show(world, 'angry')
  }
  override hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    const was = this.world
    if (this.asleep) this.getUp(was)
    return super.hurtBy(type, amount, opts)
  }
  /** 死了：看见的人都记着是谁干的；床和工作让出来；被僵尸咬死的会变成僵尸村民 */
  override dropsOnDeath(world: MobWorld): void {
    this.leave(world)
    const by = this.lastHurt?.by
    const who = this.killedByPlayer || by === 'player' ? world.player?.id : undefined
    if (who) for (const f of this.brain.get('visible_mobs')?.all() ?? []) if (f instanceof Villager) f.hears(who, 'killed')
    if (by && by !== 'player' && /^(zombie|zombie_villager)$/.test(by.kind)) {
      const d = world.hostile?.difficulty
      if (d === 'hard' || (d === 'normal' && world.random() < 0.5)) world.village?.turn(this, 'zombie_villager')
    }
  }
  /** 不在了：占着的都还回去 */
  leave(world: MobWorld): void {
    this.getUp(world)
    this.stopTrading()
    const poi = world.village?.poi
    for (const k of ['home', 'job_site', 'potential_job_site', 'meeting_point'] as const) {
      const p = this.brain.get(k)
      if (p) poi?.give(p)
      this.brain.forget(k)
    }
  }
  /** 被雷劈了变女巫 */
  override thunderHit(): void {
    if (this.world?.hostile?.difficulty !== 'peaceful') this.turnInto('witch')
    else super.thunderHit()
  }

  // ---------------------------------------------------------------- 生出来、存档

  /** 僵尸村民治好了：原来干什么、卖什么、记着谁的好，都还在 */
  become(s: VillagerSave): void {
    const n = this.world?.village?.now ?? 0
    this.type_ = s.type
    this.job = s.job
    this.level = s.level
    this.shop.load(s.shop ?? {}, n)
    this.gossip.load(s.gossip)
    wire(this)
  }

  override tick(world: MobWorld): void {
    super.tick(world)
    if (world.village) this.fade(world.village.now)
  }

  override toJSON(): MobSave {
    const b = this.brain
    // 刚读出来还没动过：原样存回去
    if (this.saved) return { ...super.toJSON(), villager: this.saved }
    const n = this.world?.village?.now ?? 0
    const at = (k: 'home' | 'job_site' | 'meeting_point') => {
      const p = b.get(k)
      return p ? ([p.x, p.y, p.z] as [number, number, number]) : undefined
    }
    const ago = (k: 'last_slept' | 'last_woken') => (b.has(k) ? n - b.get(k)! : undefined)
    const s: VillagerSave = { type: this.type_, job: this.job, level: this.level, shop: this.shop.save(n), food: this.food || undefined, bag: this.bag.length ? this.bag : undefined, gossip: this.gossip.save(), home: at('home'), site: at('job_site'), meet: at('meeting_point'), slept: ago('last_slept'), woke: ago('last_woken'), bed: this.asleep && this.bed ? [this.bed.x, this.bed.y, this.bed.z] : undefined }
    return { ...super.toJSON(), villager: s }
  }
  protected override restore(m: MobSave): void {
    const s = m.villager
    if (!s) return
    this.type_ = s.type
    this.job = s.job
    this.level = s.level
    this.food = s.food ?? 0
    this.bag = s.bag ?? []
    this.gossip.load(s.gossip)
    this.saved = s
    const b = this.brain
    const at = (p?: [number, number, number]) => p && { x: p[0], y: p[1], z: p[2] }
    b.set('home', at(s.home))
    b.set('job_site', at(s.site))
    b.set('meeting_point', at(s.meet))
    this.shop.load(s.shop ?? {}, 0)
    this.wasBaby = (m.age ?? 0) < 0
    this.age = m.age ?? 0
    wire(this)
  }
  private saved: VillagerSave | null = null
}
/** 穿哪里的衣服：看出生的地方是什么群系。群系要去问 Worker，刚生出来那一刻多半还不知道：先记着，知道了再换 */
export function dress(m: Mob, biome: string | null | undefined): void {
  const [f, z] = [m as Mob & { undressed?: boolean }, m as Mob & { data: VillagerSave }]
  if (!(m instanceof Villager) && m.kind !== 'zombie_villager') return
  f.undressed = !biome
  if (!biome) return
  if (m instanceof Villager) m.type_ = typeOfBiome(biome)
  else z.data.type = typeOfBiome(biome)
}


/** 只要两种数的随机数 */
const dice = (random: () => number) => ({ nextInt: (n: number) => Math.floor(random() * n), nextFloat: () => Math.fround(random()) })
