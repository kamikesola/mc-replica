import { armorSlotOf } from '../items/armor'
import { chargeTicks } from '../items/crossbow'
import { OFFHAND } from '../items/inventory'
import type { ItemStack } from '../items/items'
import type { FoodInfo } from '../player/vitals'
import { munch, swallowed } from '../sound/things'
import type { Archery } from './archery'
import { SHIELD } from './guard'
import type { Me } from './me'
import { AIM, TRIDENT, type Spear } from './spear'

const BOW = 'minecraft:bow'
export const CROSSBOW = 'minecraft:crossbow'

/**
 * 正在用的东西（按住右键）：吃（v10.4）、拉弓（v12）、上弩（v31）、举盾、举三叉戟（v38）。
 * remaining / total 给 HUD 画进度；弓、弩、盾、三叉戟没有用完的时候，ticks 是用了多少 tick（原版 getTicksUsingItem）
 */
export interface Using {
  slot: number
  item: string
  remaining: number
  total: number
  kind?: 'eat' | 'bow' | 'crossbow' | 'block' | 'trident'
  ticks?: number
}

export interface HandsHost {
  readonly archery: Archery
  readonly spear: Spear
  /** 右键还按着（并且鼠标锁着、人活着） */
  holding(): boolean
  /** 没对着方块（对着方块按住不放，只有吃的、弓这些会接着用） */
  idle(): boolean
  /** 点一下就完的：桶、鱼竿、瓶子、船、扔出去的……；fresh 是刚按下去，不是一直按着 */
  instant(fresh: boolean): boolean
  /** 按住不放会一直扔的 */
  repeats(st: ItemStack): boolean
  edible(st: ItemStack | null): FoodInfo | undefined
  cooling(item: string): boolean
  /** 吃完了：效果、传送、少一个 */
  eaten(st: ItemStack, food: FoodInfo, slot: number): void
  /** 临时把手上换成那一格（副手） */
  withHand<T>(slot: number, f: () => T): T
}

/**
 * 两只手（v38 从 Control 里搬出来，加上副手）：右键先问主手，主手没事做再问副手（原版 Minecraft.startUseItem）；
 * 按住不放的东西每 tick 走一步，松手的时候射出去、扔出去、放下来
 */
export class Hands {
  using: Using | null = null

  constructor(
    private readonly me: Me,
    private readonly h: HandsHost
  ) {}

  /** 先主手，后副手 */
  both(f: () => boolean): boolean {
    if (f()) return true
    return !!this.me.inventory.offhand && this.h.withHand(OFFHAND, f)
  }

  /** 开始用手上的东西；用上了返回 true */
  start(fresh = true): boolean {
    const me = this.me
    if (this.using) return false
    const held = me.held
    if (held && this.h.cooling(held.item)) return false
    // v12：拿着盔甲右键 → 穿上（和身上那件交换）
    if (held && armorSlotOf(held.item) >= 0) {
      if (me.useDelay > 0 || !me.inventory.equipFromHand(me.slot)) return false
      me.useDelay = 4
      return true
    }
    if (this.h.instant(fresh)) return true
    if (!held || me.useDelay > 0) return false
    // v31：弩：上好弦了就射
    if (held.item === CROSSBOW && held.charged) {
      this.h.archery.shootCrossbow(held)
      return true
    }
    this.using = this.grip(held)
    return !!this.using
  }

  /** 按住右键会怎么用它：拉弓、上弩、举盾、举三叉戟、吃；用不了是 null */
  private grip(held: ItemStack): Using | null {
    const me = this.me
    const hold = (kind: Using['kind'], total: number): Using => ({ slot: me.slot, item: held.item, remaining: total, total, kind, ticks: 0 })
    const armed = me.mode === 'creative' || this.h.archery.arrowSlot() >= 0
    // v12：弓（原版 BowItem.use）：背包里有箭（创造模式不用箭）才能拉
    if (held.item === BOW) return armed ? hold('bow', 20) : null
    // v31：弩：没上好弦的开始拉（也要有箭）
    if (held.item === CROSSBOW) return armed ? hold('crossbow', chargeTicks(held)) : null
    if (held.item === SHIELD) return hold('block', 1)
    if (held.item === TRIDENT) return this.h.spear.ready(held) ? hold('trident', AIM) : null
    const food = this.h.edible(held)
    return food && me.vitals.canEat(food) ? { slot: me.slot, item: held.item, remaining: food.ticks, total: food.ticks } : null
  }

  /** 按住不放、对着方块也接着用的 */
  private repeats(st: ItemStack | null): boolean {
    return !!st && (!!this.h.edible(st) || [BOW, CROSSBOW, SHIELD, TRIDENT].includes(st.item) || this.h.repeats(st))
  }

  /** 每 tick：按着右键就一直用；换了格子、松开右键就停下 */
  tick(): void {
    const u = this.using
    if (!u) {
      if (!this.h.holding()) return
      this.both(() => (this.h.idle() || this.repeats(this.me.held)) && this.start(false))
      return
    }
    if (u.slot === OFFHAND) this.h.withHand(OFFHAND, () => this.step(u))
    else this.step(u)
  }

  private step(u: Using): void {
    const me = this.me
    const held = me.held
    const same = !me.vitals.dead && me.slot === u.slot && held?.item === u.item
    if (!same) {
      this.using = null
      return
    }
    if (!this.h.holding()) {
      this.using = null
      // 松手（原版 releaseUsing）：弓射出去；弩拉满了才算上好弦；三叉戟扔出去；盾放下、吃到一半的不算
      if (u.kind === 'bow') this.h.archery.releaseBow(u.ticks!)
      else if (u.kind === 'crossbow' && u.ticks! >= u.total) this.h.archery.loadCrossbow()
      else if (u.kind === 'trident') this.h.spear.release(held!, u.ticks!)
      return
    }
    if (u.kind) {
      u.ticks!++
      u.remaining = Math.max(0, u.total - u.ticks!)
      if (u.kind === 'crossbow') this.h.archery.charging(held!, u.ticks!)
      return
    }
    // 剩余 tick 减到 0 吃完（原版 updateUsingItem → completeUsingItem）
    munch(u.item, u.total - u.remaining, u.total, me.player.pos) // v37
    if (--u.remaining > 0) return
    swallowed(u.item, me.player.pos)
    this.using = null
    me.useDelay = 4
    this.h.eaten(held!, this.h.edible(held)!, u.slot)
  }

  /** F：两只手换一下 */
  swap(): void {
    this.using = null
    this.me.inventory.swapHands(this.me.slot)
  }
}
