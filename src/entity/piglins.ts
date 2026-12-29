import { sound, within } from '../sound/bus'
import type { MoveInput } from '../control/movement'
import { AABB, type Vec3 } from '../control/physics'
import { ARMOR, armorSlotOf, armorStats } from '../items/armor'
import type { ItemEntity } from '../items/entities'
import { sameItem, withCount } from '../items/inventory'
import { maxStack, type ItemStack } from '../items/items'
import { weaponStats } from './combat'
import { NAME_BY_STATE, propOfStateId } from '../terrain/blocks'
import { LegacyRandomSource } from '../terrain/worldgen/random/LegacyRandomSource'
import { Arrow } from './arrow'
import { kindOf, lasting, once, oneOf, rest, seen, when, type Behavior, type Foe, type Sensor, type Tick } from './brain'
import { BrainMob } from './brainMob'
import { awayFrom, chase, dodge, forgetIf, inRange, look, lookAtSomeone, melee, seconds, senseHurt, senseItems, senseMobs, sensePlayer, startAttacking, stopAttacking, stroll, strollAround, strollHome, visit, walk, walkTo, walkWhereLooking } from './brainParts'
import { approachDeg, emptyGear, type Gear, type Mob, type MobSave, type MobWorld } from './mob'
import { mobTarget, type HostileWorld } from './monster'

/**
 * 猪灵和猪灵蛮兵（v31，原版 Piglin / PiglinBrute / PiglinAi，1.21.4）。
 *
 * 猪灵：血 16。一半拿金剑（近战 5 + 3），一半拿弩（8 格内射，伤害 4）；20% 是小的；每件金盔甲各 10%。
 *   看见没穿金盔甲的玩家就打，追 16 格；穿着一件就不打。
 *   喜欢金子：地上有金子的东西就去捡，拿在左手看 6 秒（119 tick）。是金锭的话，看完扔回来一样东西（以物易物）；别的收进自己背包。
 *   开箱子、挖金子方块：16 格内闲着的都会生气，穿着金子也没用。
 *   打猎：看见大疣猪兽就叫上附近的一起打，打完 30..120 秒不再打猎；打赢了有 1/10 的机会一起跳舞。疣猪兽比自己人多就跑。
 *   怕灵魂火（火把、灯笼、营火），怕僵尸猪灵和僵尸疣猪兽。
 *   离开下界 15 秒（300 tick）变成僵尸猪灵。
 * 小猪灵：不打人不交易，看见凋灵骷髅就跑，跑得快 1/5。
 * 蛮兵：血 50，拿金斧（7 + 6）。只管打：金盔甲没用，不捡东西，不怕灵魂火，不打猎。守着自己站的地方（v32）。
 *
 * 和原版对过（tests/fixtures/piglin31.json）。
 */

const M = (s: string) => s.split(' ').map((x) => `minecraft:${x}`)
/** 原版物品标签 piglin_loved */
export const LOVED = new Set(M('gold_ore nether_gold_ore deepslate_gold_ore gold_block gilded_blackstone light_weighted_pressure_plate gold_ingot bell clock golden_carrot glistering_melon_slice golden_apple enchanted_golden_apple golden_helmet golden_chestplate golden_leggings golden_boots golden_horse_armor golden_sword golden_pickaxe golden_shovel golden_axe golden_hoe raw_gold raw_gold_block'))
/** 拿来换东西的 */
export const CURRENCY = 'minecraft:gold_ingot'
/** 原版物品标签 piglin_safe_armor：穿着一件就不挨打 */
export const SAFE_ARMOR = new Set(M('golden_helmet golden_chestplate golden_leggings golden_boots'))
/** 原版物品标签 piglin_repellents：掉在地上的也不捡 */
const SCARY_ITEMS = new Set(M('soul_torch soul_lantern soul_campfire'))
const FOOD = new Set(M('porkchop cooked_porkchop'))
/** 原版方块标签 piglin_repellents */
const SCARY = new Set(M('soul_fire soul_torch soul_lantern soul_wall_torch soul_campfire'))
/** 原版方块标签 guarded_by_piglins：动它们猪灵会生气 */
export const guarded = (block: string): boolean => /^minecraft:(gold_block|barrel|chest|ender_chest|gilded_blackstone|trapped_chest|raw_gold_block|(\w+_)?shulker_box|(nether_|deepslate_)?gold_ore)$/.test(block)
export const isLoved = (item: string): boolean => LOVED.has(item)

const f32 = Math.fround
const isPiglin = (f: Foe): f is Piglin => f instanceof Piglin
const zombified = (f: Foe) => /^(zombified_piglin|zoglin)$/.test(kindOf(f))

// ---------------------------------------------------------------- 两种共用的

export abstract class PiglinKin extends BrainMob {
  /** 在外面待了多少 tick（到 300 就变） */
  away = 0
  /** 永远不会变（原版 IsImmuneToZombification） */
  immune = false
  override gear: Gear = emptyGear()

  /** 会不会打疣猪兽 */
  abstract get hunts(): boolean

  protected override ai(world: MobWorld, input: MoveInput): void {
    super.ai(world, input)
    this.away = this.converting(world) ? this.away + 1 : 0
    if (this.away > 300) this.turnInto('zombified_piglin')
  }
  /** 正在发抖：不在下界 */
  converting(world: Pick<MobWorld, 'piglinSafe'>): boolean {
    return world.piglinSafe === false && !this.immune
  }
  get shaking(): boolean {
    return this.away > 0
  }
  override stay(): void {
    super.stay()
    this.away = 0
  }

  /** 盯上谁，记 30 秒（原版 setAngerTarget） */
  angerAt(world: MobWorld, f: Foe): void {
    if (!this.canTarget(world, f, { combat: true, sight: false })) return
    this.brain.forget('cant_reach_walk_target_since')
    this.brain.set('angry_at', f, 600)
    if (kindOf(f) === 'hoglin' && this.hunts) this.restHunting(world.random)
  }
  override provoke(world: MobWorld): void {
    this.angerAt(world, 'player')
  }
  /** 比现在恨的那个近才换（原版 setAngerTargetIfCloserThanCurrent） */
  angerIfCloser(world: MobWorld, f: Foe): void {
    const now = this.brain.get('angry_at')
    const to = this.nearer(world, now, f)
    if (now !== to) this.angerAt(world, to)
  }
  /** 叫上附近的大猪灵（看不看得见都行）。打疣猪兽只叫会打猎的，还得是能打的疣猪兽 */
  callUp(world: MobWorld, f: Foe): void {
    for (const o of (this.brain.get('nearby_adult_piglins') ?? []) as PiglinKin[])
      if (kindOf(f) !== 'hoglin' || (o.hunts && !(f as Mob).isBaby)) o.angerIfCloser(world, f)
  }
  /** 30..120 秒不打猎 */
  restHunting(r: () => number): void {
    this.brain.set('hunted_recently', true, seconds(r, 30, 120))
  }
  /** 已经在打别人了，新来的远得多就不理（原版 isOtherTargetMuchFurtherAwayThanCurrentAttackTarget） */
  protected farther(world: MobWorld, f: Foe): boolean {
    const now = this.brain.get('attack_target')
    if (!now) return false
    return this.dist2To(seen(world, f)!) > this.dist2To(seen(world, now)!) + 16
  }
  /** 还手（原版 maybeRetaliate） */
  protected retaliate(world: MobWorld, f: Foe): void {
    if (this.brain.activity === 'avoid' || !this.canTarget(world, f, { combat: true, sight: false }) || this.farther(world, f)) return
    this.angerAt(world, f)
    this.callUp(world, f)
  }
  /** 找谁打：先是恨着的 */
  protected grudge(world: MobWorld): Foe | undefined {
    const f = this.brain.get('angry_at')
    return f && this.canTarget(world, f, { combat: true, sight: false }) ? f : undefined
  }

  override toJSON(): MobSave {
    const out: MobSave = { ...super.toJSON(), gear: this.gear }
    if (this.away) out.away = this.away
    if (this.immune) out.immune = true
    const mind: Record<string, number> = {}
    for (const m of KEEP) if (this.brain.has(m) && (m !== 'angry_at' || this.brain.get(m) === 'player')) mind[m] = Math.min(this.brain.ttl(m), 1e9)
    if (Object.keys(mind).length) out.mind = mind
    return out
  }
  protected override restore(s: MobSave): void {
    if (s.gear) this.gear = s.gear
    this.away = s.away ?? 0
    this.immune = s.immune ?? false
    for (const m of KEEP) if (s.mind?.[m]) this.brain.set(m, m === 'angry_at' ? 'player' : true, s.mind[m])
  }
}
/** 存档时记得的事 */
const KEEP = ['angry_at', 'hunted_recently', 'admiring_disabled', 'ate_recently'] as const

// ---------------------------------------------------------------- 猪灵

export type PiglinPose = 'melee' | 'crossbow_hold' | 'crossbow_charge' | 'admire' | 'dance' | 'default'

export class Piglin extends PiglinKin {
  /** 自己的背包（8 格）：捡来的金子，死了全掉 */
  bag: ItemStack[] = []
  /** 弩拉了多少 tick；-1 没在拉 */
  pulling = -1
  loaded = false
  cannotHunt = false

  constructor(...args: ConstructorParameters<typeof BrainMob>) {
    super(...args)
    setUpPiglin(this)
  }

  get hunts(): boolean {
    return !this.cannotHunt
  }
  /** 和平模式也在，只是不打人 */
  override get peaceable(): boolean {
    return true
  }
  override get movementSpeed(): number {
    const s = f32(super.movementSpeed)
    return this.isBaby ? f32((s / 1.5) * 1.2) : s
  }
  override xpReward(): number {
    return 5
  }

  /** 刚刷出来的：大的小的、拿什么、穿什么（原版 finalizeSpawn）。random 抽的先后和原版一样 */
  outfit(r: () => number, structure = false): void {
    if (!structure) {
      if (f32(r()) < f32(0.2)) {
        this.age = -1
        this.syncBody()
      } else this.gear.main = { item: r() < 0.5 ? CROSSBOW : 'minecraft:golden_sword', count: 1 }
    }
    this.restHunting(r)
    if (!this.isBaby) for (const i of [3, 2, 1, 0]) if (f32(r()) < f32(0.1)) this.gear.armor[i] = { item: ['golden_boots', 'golden_leggings', 'golden_chestplate', 'golden_helmet'].map((x) => `minecraft:${x}`)[i], count: 1 }
  }

  override get shooter(): boolean {
    return this.gear.main?.item === CROSSBOW
  }
  get dancing(): boolean {
    return this.brain.has('dancing')
  }
  get pose(): PiglinPose {
    if (this.dancing) return 'dance'
    if (this.gear.off && isLoved(this.gear.off.item)) return 'admire'
    if (this.aggressive && this.gear.main && weaponStats(this.gear.main.item).damage > 1 && !this.shooter) return 'melee'
    if (this.pulling >= 0) return 'crossbow_charge'
    return this.shooter && this.loaded ? 'crossbow_hold' : 'default'
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    if (this.pulling >= 0) this.pulling++
    super.ai(world, input)
    if (!this.dead && world.griefing !== false) this.pickUp(world)
  }
  protected override decide(): void {
    const b = this.brain
    if (b.choose(['admire_item', 'fight', 'avoid', 'celebrate', 'idle'])) this.noise.call(this.mood) // v37：换了主意就叫一声
    this.aggressive = b.has('attack_target')
    if (!b.has('celebrate_location')) b.forget('dancing')
  }
  /** v37（原版 PiglinAi.getSoundForActivity） */
  override get mood(): string {
    const b = this.brain
    const p = b.get('nearest_player_holding_wanted_item')
    const of = (): string => {
      if (b.activity === 'fight') return 'angry'
      if (this.shaking || b.activity === 'avoid') return 'retreat'
      if (b.activity === 'admire_item') return 'admiring_item'
      if (b.activity === 'celebrate') return 'celebrate'
      return p ? 'jealous' : b.has('nearest_repellent') ? 'retreat' : 'ambient'
    }
    return `piglin.${of()}`
  }
  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    const a = armorStats(this.gear.armor, this.type.attributes!.armor ?? 0)
    this.vitals.armor = a.armor
    this.vitals.toughness = a.toughness
  }

  // -------- 金子

  /** 正看着金子 */
  get admiring(): boolean {
    return this.brain.has('admiring_item')
  }
  /** 想不想捡（原版 PiglinAi.wantsToPickup） */
  wants(st: ItemStack): boolean {
    const b = this.brain
    const { item } = st
    if (this.isBaby && item === 'minecraft:leather') return false
    if (SCARY_ITEMS.has(item)) return false
    if (b.has('admiring_disabled') && b.has('attack_target')) return false
    const free = !this.gear.off || !isLoved(this.gear.off.item)
    if (item === CURRENCY) return free
    const room = this.hasRoom(st)
    if (item === 'minecraft:gold_nugget') return room
    if (FOOD.has(item)) return !b.has('ate_recently') && room
    if (isLoved(item)) return free && room
    return this.wouldWield(st)
  }
  private hasRoom(st: ItemStack): boolean {
    return this.bag.length < 8 || this.bag.some((o) => sameItem(o, st) && o.count < maxStack(o.item))
  }
  private stash(st: ItemStack): ItemStack | null {
    let n = st.count
    for (const o of this.bag)
      if (n > 0 && sameItem(o, st)) {
        const k = Math.min(n, maxStack(o.item) - o.count)
        o.count += k
        n -= k
      }
    if (n > 0 && this.bag.length < 8) {
      this.bag.push(withCount(st, n))
      n = 0
    }
    return n > 0 ? withCount(st, n) : null
  }

  /** 碰到地上想要的东西就捡（原版 Mob.aiStep：身边水平 1 格） */
  private pickUp(world: MobWorld): void {
    const b = AABB.body(this.pos, this.body.body.width, this.body.body.height)
    for (const e of world.items?.(new AABB(b.minX - 1, b.minY, b.minZ - 1, b.maxX + 1, b.maxY, b.maxZ + 1)) ?? [])
      if (!e.removed && e.pickupDelay <= 0 && this.wants(e.stack)) this.take(world, e)
  }
  /** 捡起来（原版 PiglinAi.pickUpItem）：金粒整堆拿，别的一次一个 */
  private take(world: MobWorld, e: ItemEntity): void {
    this.brain.forget('walk_target')
    this.halt()
    const n = e.stack.item === 'minecraft:gold_nugget' ? e.stack.count : 1
    const st = withCount(e.stack, n)
    if (e.stack.count === n) e.removed = true
    else e.stack = withCount(e.stack, e.stack.count - n)
    if (isLoved(st.item)) {
      this.brain.forget('time_trying_to_reach_admire_item')
      this.admire(world, st)
    } else if (FOOD.has(st.item) && !this.brain.has('ate_recently')) this.brain.set('ate_recently', true, 200)
    else if (!this.wield(world, st)) this.keep(world, st)
  }
  /** 拿在左手看 */
  private admire(world: MobWorld, st: ItemStack): void {
    if (this.gear.off) world.spill?.(this.gear.off, this.pos)
    this.gear.off = st
    this.gear.sure.off = true
    this.brain.set('admiring_item', true, 119)
  }
  /** 收进背包，收不下的扔出去 */
  private keep(world: MobWorld, st: ItemStack): void {
    const left = this.stash(st)
    if (left) this.toss(world, [left], null)
  }

  /** 玩家递过来一个金锭（原版 mobInteract）：收了返回 true */
  offer(world: MobWorld, st: ItemStack): boolean {
    if (this.isBaby || this.dead || this.admiring || this.brain.has('admiring_disabled') || st.item !== CURRENCY) return false
    this.admire(world, withCount(st, 1))
    this.brain.forget('walk_target')
    this.halt()
    return true
  }
  /** 看完了（原版 stopHoldingOffHandItem）：金锭 → 扔回来东西；barter = false（被打断了）就收起来 */
  finishAdmiring(world: MobWorld, barter: boolean): void {
    const st = this.gear.off
    if (!st) return
    this.gear.off = null
    const coin = st.item === CURRENCY
    if (!this.isBaby) {
      if (barter && coin) {
        const got = world.barter?.(this, st) ?? []
        if (got.length) this.toss(world, got, 'player')
      } else if (!coin && !this.wield(world, st)) this.keep(world, st)
      return
    }
    if (this.wield(world, st)) return
    const main = this.gear.main
    if (main && isLoved(main.item)) this.keep(world, main)
    else if (main) this.toss(world, [main], null)
    this.gear.main = st
    this.gear.sure.main = true
  }
  /** 朝玩家扔（看得见的话），不然随便扔（原版 throwItems） */
  private toss(world: MobWorld, list: ItemStack[], to: 'player' | null): void {
    const p = to && this.brain.get('nearest_visible_player') ? world.player : null
    const at: Vec3 = p ?? this.somewhere(world, 4, 2) ?? this.pos
    this.swing()
    for (const st of list) {
      const from = { x: this.pos.x, y: this.pos.y + this.body.body.eye - f32(0.3), z: this.pos.z }
      const [dx, dy, dz] = [at.x - this.pos.x, at.y + 1 - this.pos.y, at.z - this.pos.z]
      const l = Math.hypot(dx, dy, dz) || 1
      const k = f32(0.3) / l
      world.toss?.(st, from, { x: dx * k, y: dy * k, z: dz * k })
    }
  }

  // -------- 换装备（原版 Mob.equipItemIfPossible + Piglin.canReplaceCurrentItem）

  private slotOf(item: string): number {
    return armorSlotOf(item)
  }
  private better(st: ItemStack, now: ItemStack | null, slot: number): boolean {
    if (now?.ench?.['minecraft:binding_curse']) return false
    const gold = (s: ItemStack | null) => !!s && (isLoved(s.item) || (!this.isBaby && s.item === CROSSBOW))
    if (gold(st) !== gold(now)) return gold(st)
    if (!now) return true
    if (slot >= 0) {
      const [a, b] = [ARMOR.get(st.item), ARMOR.get(now.item)]
      if ((a?.armor ?? 0) !== (b?.armor ?? 0)) return (a?.armor ?? 0) > (b?.armor ?? 0)
      if ((a?.toughness ?? 0) !== (b?.toughness ?? 0)) return (a?.toughness ?? 0) > (b?.toughness ?? 0)
    } else {
      if (!this.isBaby && (st.item === CROSSBOW) !== (now.item === CROSSBOW)) return st.item === CROSSBOW
      const [a, b] = [weaponStats(st.item).damage, weaponStats(now.item).damage]
      if (a !== b) return a > b
    }
    const levels = (s: ItemStack) => Object.keys(s.ench ?? {}).length
    if (levels(st) !== levels(now)) return levels(st) > levels(now)
    if ((st.damage ?? 0) !== (now.damage ?? 0)) return (st.damage ?? 0) < (now.damage ?? 0)
    return !!st.name && !now.name
  }
  private wouldWield(st: ItemStack): boolean {
    const slot = this.slotOf(st.item)
    return this.better(st, slot >= 0 ? this.gear.armor[slot] : this.gear.main, slot)
  }
  private wield(world: MobWorld, st: ItemStack): boolean {
    let slot = this.slotOf(st.item)
    const get = () => (slot >= 0 ? this.gear.armor[slot] : this.gear.main)
    let ok = this.better(st, get(), slot)
    if (slot >= 0 && !ok) {
      slot = -1
      ok = !this.gear.main
    }
    if (!ok) return false
    const old = get()
    const key = slot >= 0 ? slot : 'main'
    if (old && Math.max(f32(world.random() - 0.1), 0) < (this.gear.sure[key] ? 2 : 0.085)) world.spill?.(old, this.pos)
    if (slot >= 0) this.gear.armor[slot] = st
    else this.gear.main = st
    this.gear.sure[key] = true
    return true
  }

  // -------- 挨打、逃跑

  protected override attackedBy(world: MobWorld, by: Foe): void {
    const b = this.brain
    if (isPiglin(by)) return
    if (this.gear.off && !this.dead) this.finishAdmiring(world, false) // 死了的话留着，等会儿掉出来
    b.forget('celebrate_location', 'dancing', 'admiring_item')
    if (by === 'player') b.set('admiring_disabled', true, 400)
    const flee = b.get('avoid_target')
    if (flee && kindOf(flee) !== kindOf(by)) b.forget('avoid_target')
    if (this.isBaby) {
      b.set('avoid_target', by, 100)
      if (this.canTarget(world, by, { combat: true, sight: false })) this.callUp(world, by)
    } else if (kindOf(by) === 'hoglin' && this.outnumbered) {
      this.runFrom(world, by)
      for (const o of b.get('nearest_visible_adult_piglins') ?? []) if (isPiglin(o)) o.runFromNearest(world, by)
    } else this.retaliate(world, by)
  }
  /** 看得见的疣猪兽比猪灵多（算上自己） */
  get outnumbered(): boolean {
    return (this.brain.get('visible_adult_hoglin_count') ?? 0) > (this.brain.get('visible_adult_piglin_count') ?? 0) + 1
  }
  runFrom(world: MobWorld, f: Foe): void {
    this.brain.forget('angry_at', 'attack_target', 'walk_target')
    this.brain.set('avoid_target', f, seconds(world.random, 5, 20))
    this.restHunting(world.random)
  }
  runFromNearest(world: MobWorld, f: Foe): void {
    const a = this.nearer(world, this.brain.get('avoid_target'), f)
    this.runFrom(world, this.nearer(world, this.brain.get('attack_target'), a))
  }
  /** 旁边（6 格）有僵尸化了的 */
  nearZombified(world: MobWorld): boolean {
    const z = this.brain.get('nearest_visible_zombified')
    return !!z && this.within(world, z, 6)
  }
  /** 找谁打（原版 findNearestValidAttackTarget） */
  prey(world: MobWorld): Foe | undefined {
    if (this.nearZombified(world)) return undefined
    const p = this.brain.get('nearest_targetable_player_not_wearing_gold')
    return this.grudge(world) ?? this.brain.get('nearest_visible_nemesis') ?? (p && this.canTarget(world, p, { combat: true, sight: true }) ? p : undefined)
  }

  // -------- 弩

  shoot(world: MobWorld, h: HostileWorld, f: Foe): void {
    const p = seen(world, f)
    if (!p) return
    const diff = { peaceful: 0, easy: 1, normal: 2, hard: 3 }[h.difficulty]
    const a = new Arrow(this.pos.x, this.pos.y + this.body.body.eye - 0.1, this.pos.z, mobTarget(this), 2, this.name)
    const [dx, dy, dz] = [p.x - this.pos.x, p.y + (p.height ?? 1.8) / 3 - a.pos.y, p.z - this.pos.z]
    a.shoot(dx, dy + Math.sqrt(dx * dx + dz * dz) * f32(0.2), dz, 1.6, 14 - diff * 4, world.random)
    sound('item.crossbow.shoot', this.pos, 1, 1, 'hostile')
    h.shoot(a)
  }
  /** 一边往后退一边对着他（原版 BackUpIfTooClose） */
  backUp(world: MobWorld, f: Foe, input: MoveInput): void {
    const p = seen(world, f)!
    this.path = null
    const yaw = (Math.atan2(p.z - this.pos.z, p.x - this.pos.x) * 180) / Math.PI - 90
    this.headYaw = approachDeg(this.headYaw, yaw, 30)
    this.yaw = this.headYaw
    this.strafe(world, -0.75, 0, input)
  }

  /** 变成僵尸猪灵、死了：身上的都留下 */
  override get belongings(): ItemStack[] {
    return this.bag
  }
  override toJSON(): MobSave {
    const out = super.toJSON()
    if (this.bag.length) out.bag = this.bag
    if (this.cannotHunt) out.cannotHunt = true
    return out
  }
  protected override restore(s: MobSave): void {
    super.restore(s)
    this.bag = s.bag ?? []
    this.cannotHunt = s.cannotHunt ?? false
  }
}
export const CROSSBOW = 'minecraft:crossbow'

// ---------------------------------------------------------------- 猪灵的感觉

/** 离得最近的那种方块（原版 BlockPos.findClosestMatch：水平 8、上下 4，按三个方向加起来的距离） */
export function nearestBlock(world: Pick<MobWorld, 'block'>, at: Vec3, ok: (s: number) => boolean): Vec3 | undefined {
  const [x0, y0, z0] = [Math.floor(at.x), Math.floor(at.y), Math.floor(at.z)]
  let best: Vec3 | undefined
  let bd = Infinity
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -8; dx <= 8; dx++)
      for (let dz = -8; dz <= 8; dz++) {
        const d = Math.abs(dx) + Math.abs(dy) + Math.abs(dz)
        if (d < bd && ok(world.block(x0 + dx, y0 + dy, z0 + dz))) {
          bd = d
          best = { x: x0 + dx, y: y0 + dy, z: z0 + dz }
        }
      }
  return best
}
const scary = (s: number): boolean => {
  const n = NAME_BY_STATE[s]
  return SCARY.has(n) && (n !== 'minecraft:soul_campfire' || propOfStateId(s, 'lit') === 'true')
}
/** 玩家手里拿着喜欢的东西 */
const holdingLoved = (t: Tick<Mob>, f: Foe): boolean => f === 'player' && [t.world.player?.held, t.world.player?.off].some((item) => !!item && isLoved(item))

/** 原版 PiglinSpecificSensor */
const sensePiglin: Sensor<Piglin> = (t) => {
  const { brain: b, world, mob } = t
  b.set('nearest_repellent', nearestBlock(world, mob.pos, scary))
  let nemesis: Mob | undefined
  let game: Mob | undefined
  let piggy: Mob | undefined
  let undead: Mob | undefined
  let stranger: 'player' | undefined
  let trader: 'player' | undefined
  let hogs = 0
  const kin: Mob[] = []
  for (const f of b.get('visible_mobs')?.all() ?? []) {
    const k = kindOf(f)
    if (f === 'player') {
      if (!world.player!.gold && world.player!.targetable !== false) stranger ??= f
      if (holdingLoved(t, f)) trader ??= f
    } else if (k === 'hoglin') {
      if (f.isBaby) piggy ??= f
      else {
        hogs++
        if (!(f as Mob & { cannotBeHunted?: boolean }).cannotBeHunted) game ??= f
      }
    } else if (k === 'piglin_brute') kin.push(f)
    else if (k === 'piglin') {
      if (!f.isBaby) kin.push(f)
    } else if (isNemesis(k)) nemesis ??= f
    else if (zombified(f)) undead ??= f
  }
  b.set('nearest_visible_nemesis', nemesis)
  b.set('nearest_visible_huntable_hoglin', game)
  b.set('nearest_visible_baby_hoglin', piggy)
  b.set('nearest_visible_zombified', undead)
  b.set('nearest_targetable_player_not_wearing_gold', stranger)
  b.set('nearest_player_holding_wanted_item', trader)
  b.set('nearby_adult_piglins', adultsNear(b.get('mobs') ?? []))
  b.set('nearest_visible_adult_piglins', kin)
  b.set('visible_adult_piglin_count', kin.length)
  b.set('visible_adult_hoglin_count', hogs)
}
/** 见了就打：凋灵骷髅、凋灵（v41） */
const isNemesis = (k: string): boolean => k === 'wither_skeleton' || k === 'wither'
const adultsNear = (list: readonly Foe[]): Mob[] => list.filter((f): f is PiglinKin => f instanceof PiglinKin && !f.isBaby)

/** 原版 PiglinBruteSpecificSensor */
const senseBrute: Sensor<PiglinBrute> = ({ brain: b }) => {
  b.set('nearest_visible_nemesis', b.get('visible_mobs')?.find((f) => isNemesis(kindOf(f))) as Mob | undefined)
  b.set('nearby_adult_piglins', adultsNear(b.get('mobs') ?? []))
}

// ---------------------------------------------------------------- 猪灵的行为

type P = Piglin

/** 左手没拿喜欢的东西 */
const handFree = (m: P) => !m.gear.off || !isLoved(m.gear.off.item)

/** 走过去捡（原版 GoToWantedItem）：9 格以内；正往别处走也改 */
const fetch = (): Behavior<P> =>
  once((t) => {
    const item = t.brain.get('nearest_visible_wanted_item')
    if (!item || !handFree(t.mob) || t.mob.dist2To(item.pos) >= 81) return false
    walkTo(t, { item }, 1, 0, true)
    return true
  })
/** 看见喜欢的就开始惦记（StartAdmiringItemIfSeen） */
const startAdmiring = (): Behavior<P> =>
  once((t) => {
    const b = t.brain
    const item = b.get('nearest_visible_wanted_item')
    if (!item || b.has('admiring_item') || b.has('admiring_disabled') || b.has('disable_walk_to_admire_item') || !isLoved(item.stack.item)) return false
    b.set('admiring_item', true, 119)
    return true
  })
/** 手里没拿着、地上的又远了：算了（StopAdmiringIfItemTooFarAway） */
const giveUpFar = (): Behavior<P> =>
  once((t) => {
    if (t.mob.gear.off) return false
    const item = t.brain.get('nearest_visible_wanted_item')
    if (item && t.mob.dist2To(item.pos) < 81) return false
    t.brain.forget('admiring_item')
    return true
  })
/** 走了 200 tick 还没拿到：10 秒内不惦记了（StopAdmiringIfTiredOfTryingToReachItem） */
const giveUpTired = (): Behavior<P> =>
  once((t) => {
    const b = t.brain
    if (!b.has('admiring_item') || !b.has('nearest_visible_wanted_item') || t.mob.gear.off) return false
    const n = b.get('time_trying_to_reach_admire_item')
    if (n === undefined) b.set('time_trying_to_reach_admire_item', 0)
    else if (n > 200) {
      b.forget('admiring_item', 'time_trying_to_reach_admire_item')
      b.set('disable_walk_to_admire_item', true, 200)
    } else b.set('time_trying_to_reach_admire_item', n + 1)
    return true
  })
/** 惦记够了，手里的放下（StopHoldingItemIfNoLongerAdmiring） */
const putDown = (): Behavior<P> =>
  once((t) => {
    if (t.brain.has('admiring_item') || !t.mob.gear.off) return false
    t.mob.finishAdmiring(t.world, true)
    return true
  })
/**
 * 打猎（StartHuntingHoglin）。本来的意思是“看得见的大猪灵里有人刚打过猎就不打”，但是原版写错了一步
 * （对 Optional<Boolean> 问的是“有没有”，不是“是不是”），结果是：只要看得见别的大猪灵就不会带头打。照它的来。
 */
const hunt = (): Behavior<P> =>
  once((t) => {
    const b = t.brain
    const pig = b.get('nearest_visible_huntable_hoglin')
    if (!pig || b.has('angry_at') || b.has('hunted_recently')) return false
    if (t.mob.isBaby || b.has('nearest_visible_adult_piglins')) return false
    t.mob.angerAt(t.world, pig)
    t.mob.restHunting(t.random)
    t.mob.callUp(t.world, pig)
    return true
  })
/** 打死了：庆祝 300 tick。疣猪兽有 1/10 的机会跳舞——看的是世界时间，所以同一 tick 大家一起跳（StartCelebratingIfTargetDead） */
const celebrate = (): Behavior<P> =>
  once((t) => {
    const b = t.brain
    const foe = b.get('attack_target')
    if (!foe || b.has('celebrate_location')) return false
    const p = seen(t.world, foe)
    if (!p || p.alive) return false
    if (kindOf(foe) === 'hoglin' && dances(t.world.gameTime ?? t.now)) b.set('dancing', true, 300)
    b.set('celebrate_location', { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) }, 300)
    b.forget('attack_target', 'angry_at')
    return true
  })
/** 这一 tick 打赢了跳不跳 */
export const dances = (gameTime: number): boolean => new LegacyRandomSource(BigInt(gameTime)).nextFloat() < f32(0.1)
/** 恨的那个死了就算了（StopBeingAngryIfTargetDead） */
const calmDown = (): Behavior<PiglinKin> =>
  once((t) => {
    const foe = t.brain.get('angry_at')
    if (!foe) return false
    if (seen(t.world, foe)?.alive === false) t.brain.forget('angry_at')
    return true
  })
/** 记下打死过疣猪兽了（RememberIfHoglinWasKilled） */
const rememberHunt = (): Behavior<P> =>
  once((t) => {
    const foe = t.brain.get('attack_target')
    if (!foe) return false
    if (kindOf(foe) === 'hoglin' && (foe as Mob).dead) t.mob.restHunting(t.random)
    return true
  })
/** 往庆祝的地方凑（GoToTargetLocation） */
const gather = (close: number, speed: number): Behavior<P> =>
  once((t) => {
    const at = t.brain.get('celebrate_location')
    if (!at || t.brain.has('attack_target') || t.brain.has('walk_target')) return false
    const f = Math.floor
    const d2 = (f(t.mob.pos.x) - at.x) ** 2 + (f(t.mob.pos.y) - at.y) ** 2 + (f(t.mob.pos.z) - at.z) ** 2
    if (d2 >= close * close) {
      const r = () => Math.floor(t.random() * 3) - 1
      walkTo(t, { at: { x: at.x + r() + 0.5, y: at.y, z: at.z + r() + 0.5 } }, speed, close, true)
    }
    return true
  })
/** 弩手离得不到 5 格就往后退 */
const backUp = (): Behavior<P> =>
  once((t) => {
    const foe = t.brain.get('attack_target')
    if (!foe || t.brain.has('walk_target') || !t.mob.within(t.world, foe, 5) || !t.brain.get('visible_mobs')?.has(foe)) return false
    t.brain.set('look_target', { foe })
    t.mob.backUp(t.world, foe, t.input)
    return true
  })
/** 弩：拉 25 tick，再端着瞄 20..39 tick，射（CrossbowAttack） */
function crossbow(): Behavior<P> {
  let state: 'empty' | 'pulling' | 'loaded' | 'ready' = 'empty'
  let wait = 0
  const ok = (t: Tick<P>) => {
    const foe = t.brain.get('attack_target')
    return !!foe && t.mob.shooter && !!t.brain.get('visible_mobs')?.has(foe) && inRange(t, foe, 0)
  }
  return lasting<P>({ attack_target: true }, [1200, 1200], {
    can: ok,
    keep: ok,
    tick: (t) => {
      const foe = t.brain.get('attack_target')!
      const m = t.mob
      t.brain.set('look_target', { foe })
      if (state === 'empty') {
        m.pulling = 0
        state = 'pulling'
      } else if (state === 'pulling') {
        if (m.pulling < 0) state = 'empty'
        if (m.pulling >= 25) {
          m.pulling = -1
          m.loaded = true
          state = 'loaded'
          sound('item.crossbow.loading_end', m.pos, 1, 1 / within(1, 0.5) + 0.2, 'hostile')
          wait = 20 + Math.floor(t.random() * 20)
        }
      } else if (state === 'loaded') {
        if (--wait === 0) state = 'ready'
      } else {
        if (m.loaded) m.shoot(t.world, t.world.hostile!, foe)
        m.loaded = false
        state = 'empty'
      }
    },
    end: (t) => {
      t.mob.pulling = -1
      t.mob.loaded = false
    }
  })
}

const idleLooks = (): Behavior<BrainMob> =>
  oneOf([
    [lookAtSomeone((_t, f) => f === 'player', 8), 1],
    [lookAtSomeone((_t, f) => kindOf(f) === 'piglin', 8), 1],
    [lookAtSomeone(() => true, 8), 1],
    [rest(30, 60), 1]
  ])
const lovedLook = () => lookAtSomeone((t, f) => holdingLoved(t, f), 14)

/** 该不该停下不跑了（原版 wantsToStopFleeing） */
const brave = (m: P): boolean => {
  const foe = m.brain.get('avoid_target')
  if (!foe) return true
  if (kindOf(foe) === 'hoglin') return !m.outnumbered
  return zombified(foe) && m.brain.get('nearest_visible_zombified') !== foe
}

function setUpPiglin(m: P): void {
  const wander = (): Behavior<BrainMob> =>
    oneOf([
      [stroll(0.6), 2],
      [visit('piglin', 8, 0.6, 2), 2],
      [when((t) => !t.brain.has('nearest_player_holding_wanted_item'), walkWhereLooking(0.6, 3)), 2],
      [rest(30, 60), 1]
    ])
  const attack = () => startAttacking<P>((t) => t.mob.prey(t.world), (t) => !t.mob.isBaby)
  const shy = () => awayFrom('nearest_repellent', 1, 8, false)
  m.brain
    .sense(senseMobs)
    .sense(sensePlayer)
    .sense(senseItems<P>((mob, st) => mob.wants(st)))
    .sense(senseHurt)
    .sense(sensePiglin)
    .when('core', 0, [look(), walk(), dodge<P>((t) => t.mob.isBaby, 'nearest_visible_nemesis', 5, 7), dodge<P>((t) => t.mob.nearZombified(t.world), 'nearest_visible_zombified', 5, 7), putDown(), startAdmiring(), celebrate(), calmDown()])
    .when('idle', 10, [lovedLook(), attack(), when<P>((t) => t.mob.hunts, hunt()), shy(), idleLooks(), wander(), interact(4)])
    .when(
      'fight',
      10,
      [stopAttacking<P>((t, f) => t.mob.prey(t.world) !== f), when<P>((t) => t.mob.shooter, backUp()), chase(1), melee(20), crossbow(), rememberHunt(), forgetIf<P>((t) => t.mob.nearZombified(t.world), 'attack_target')],
      'attack_target'
    )
    .when('celebrate', 10, [shy(), lovedLook(), attack(), when<P>((t) => !t.mob.dancing, gather(2, 1)), when<P>((t) => t.mob.dancing, gather(4, 0.6)), oneOf<BrainMob>([[lookAtSomeone((_t, f) => kindOf(f) === 'piglin', 8), 1], [stroll(0.6, 2, 1), 1], [rest(10, 20), 1]])], 'celebrate_location')
    .when('admire_item', 10, [fetch(), giveUpFar(), giveUpTired()], 'admiring_item')
    .when('avoid', 10, [awayFrom('avoid_target', 1, 12, true), idleLooks(), wander(), forgetIf<P>((t) => brave(t.mob), 'avoid_target')], 'avoid_target')
}
/** 玩家凑近了就看他（SetLookAndInteract） */
const interact = (range: number): Behavior<BrainMob> =>
  once((t) => {
    if (t.brain.has('interaction_target')) return false
    const foe = t.brain.get('visible_mobs')?.find((f) => f === 'player' && t.mob.dist2To(seen(t.world, f)!) <= range * range)
    if (!foe) return false
    t.brain.set('interaction_target', foe)
    t.brain.set('look_target', { foe })
    return true
  })

/** 16 格以内闲着的猪灵都生玩家的气（原版 angerNearbyPiglins）：开箱子要看得见才算，挖金子不用 */
export function angerNearby(world: MobWorld, mobs: readonly Mob[], needSight: boolean): void {
  const p = world.player
  if (!p) return
  const w = (p.width ?? 0.6) / 2
  const box = new AABB(p.x - w - 16, p.y - 16, p.z - w - 16, p.x + w + 16, p.y + (p.height ?? 1.8) + 16, p.z + w + 16)
  for (const m of mobs) if (isPiglin(m) && !m.dead && m.brain.activity === 'idle' && box.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height)) && (!needSight || m.brain.get('visible_mobs')?.has('player'))) m.angerAt(world, 'player')
}

// ---------------------------------------------------------------- 蛮兵

export class PiglinBrute extends PiglinKin {
  constructor(...args: ConstructorParameters<typeof BrainMob>) {
    super(...args)
    this.gear.main = { item: 'minecraft:golden_axe', count: 1 }
    this.brain
      .sense(senseMobs)
      .sense(sensePlayer)
      .sense(senseHurt)
      .sense(senseBrute)
      .when('core', 0, [look(), walk(), calmDown()])
      .when('idle', 10, [
        startAttacking<PiglinBrute>((t) => t.mob.prey(t.world)),
        oneOf<BrainMob>([
          [lookAtSomeone((_t, f) => f === 'player', 8), 1],
          [lookAtSomeone((_t, f) => kindOf(f) === 'piglin', 8), 1],
          [lookAtSomeone((_t, f) => kindOf(f) === 'piglin_brute', 8), 1],
          [lookAtSomeone(() => true, 8), 1],
          [rest(30, 60), 1]
        ]),
        oneOf<BrainMob>([[stroll(0.6), 2], [visit('piglin', 8, 0.6, 2), 2], [visit('piglin_brute', 8, 0.6, 2), 2], [strollHome(0.6, 2, 100), 2], [strollAround(0.6, 5), 2], [rest(30, 60), 1]]),
        interact(4)
      ])
      .when('fight', 10, [stopAttacking<PiglinBrute>((t, f) => t.mob.prey(t.world) !== f), chase(1), melee(20)], 'attack_target')
  }
  get hunts(): boolean {
    return false
  }
  /** 刚放下的地方就是家（原版 PiglinBruteAi.initMemories）：站岗的蛮兵追完人会走回来 */
  override outfit(): void {
    const { x, y, z } = this.pos
    this.brain.set('home', { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) })
  }
  override toJSON(): MobSave {
    const h = this.brain.get('home')
    return { ...super.toJSON(), ...(h && { home: [h.x, h.y, h.z] as [number, number, number] }) }
  }
  protected override restore(s: MobSave): void {
    super.restore(s)
    if (s.home) this.brain.set('home', { x: s.home[0], y: s.home[1], z: s.home[2] })
  }
  override xpReward(): number {
    return 20
  }
  protected override decide(): void {
    const b = this.brain
    // v37：开打的时候吼，打着打着偶尔再吼
    if ((b.choose(['fight', 'idle']) || Math.random() < 0.0125) && b.activity === 'fight') this.noise.call('piglin_brute.angry')
    this.aggressive = this.brain.has('attack_target')
  }
  prey(world: MobWorld): Foe | undefined {
    return this.grudge(world) ?? this.brain.get('nearest_visible_targetable_player') ?? this.brain.get('nearest_visible_nemesis')
  }
  protected override attackedBy(world: MobWorld, by: Foe): void {
    if (!(by instanceof PiglinKin)) this.retaliate(world, by)
  }
}
