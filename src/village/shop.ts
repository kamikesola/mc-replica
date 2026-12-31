import type { Mob, MobWorld } from '../entity/mob'
import { canLevelUp, NITWIT, NONE } from './professions'
import { discount, loadOffers, newOffers, price, saveOffers, soldOut, updateDemand, type Offer, type OfferSave, type TradeRandom, type Trader } from './trades'

/** 开着铺子、能右键做买卖的（v51）：村民、流浪商人 */
export interface Seller extends Mob {
  readonly shop: Shop
  /** 正在和谁做买卖 */
  customer: string | null
  readonly job: string
  /** 几级；流浪商人不分级 */
  readonly level: number | null
  /** 挂着的买卖 */
  offers(random?: () => number): Offer[]
  /** 有人右键：开张了返回 true；没东西卖就不理他 */
  serve(who: string, hero: number | null): boolean
  stopTrading(): void
  /** 做成一笔 */
  sold(o: Offer, world: MobWorld): void
}
export const isSeller = (m: Mob): m is Seller => 'shop' in m && 'customer' in m

export interface ShopSave {
  offers?: OfferSave[]
  xp?: number
  /** 离上次补货多久了（tick）、今天补了几次、上次看表是第几 tick */
  since?: number
  times?: number
  day?: number
}

/**
 * 一个村民的铺子（v40，原版 Villager 里和买卖有关的那一半）：挂着什么、升级、补货。不知道世界长什么样，时间都是传进来的。
 *
 *   一条卖到上限就停了，要在工作方块旁边补货：一天最多 2 次，两次隔 2 分钟；半天没补过、或者天亮了，次数清零
 *   隔了一天才来，中间没补的几次也照样算进抢手程度（不然没人来的铺子永远不降价）
 */
export class Shop {
  offers: Offer[] | null = null
  /** 村民自己的经验 */
  xp = 0
  private last = 0
  times = 0
  private day = 0

  /** 挂着的；第一次问的时候才挑 */
  list(job: string, level: number, who: Trader, r: TradeRandom): Offer[] {
    if (!this.offers) {
      this.offers = []
      this.stock(job, level, who, r)
    }
    return this.offers
  }
  /** 到了这一级，再挂 2 条 */
  stock(job: string, level: number, who: Trader, r: TradeRandom): void {
    if (job === NONE || job === NITWIT) return
    ;(this.offers ??= []).push(...newOffers(job, level, who, r))
  }
  /** 做成一笔：给玩家多少经验；够升级了吗 */
  sold(o: Offer, level: number, r: TradeRandom): { orbs: number; up: boolean } {
    o.uses++
    this.xp += o.xp
    const up = canLevelUp(level, this.xp)
    const orbs = 3 + r.nextInt(4) + (up ? 5 : 0)
    return { orbs: o.gives ? orbs : 0, up }
  }

  // ---------------------------------------------------------------- 补货

  /** 该补货了吗（原版 shouldRestock）。now：世界第几 tick；day：太阳走到哪了（/time 改得动的那个） */
  wants(now: number, day: number): boolean {
    let fresh = now > this.last + 12000
    if (this.day > 0 && Math.floor(day / 24000) > Math.floor(this.day / 24000)) fresh = true
    this.day = day
    if (fresh) {
      this.last = now
      this.catchUp()
      this.times = 0
    }
    return (this.times === 0 || (this.times < 2 && now > this.last + 2400)) && (this.offers ?? []).some((o) => o.uses > 0)
  }
  restock(now: number): void {
    for (const o of this.offers ?? []) updateDemand(o)
    for (const o of this.offers ?? []) o.uses = 0
    this.last = now
    this.times++
  }
  private catchUp(): void {
    const n = 2 - this.times
    if (n > 0) for (const o of this.offers ?? []) o.uses = 0
    for (let i = 0; i < n; i++) for (const o of this.offers ?? []) updateDemand(o)
  }

  // ---------------------------------------------------------------- 看人下菜

  /** 有人来了：按他的名声、是不是村庄英雄（几级，不是写 null）改价（原版 updateSpecialPrices） */
  greet(reputation: number, hero: number | null): void {
    for (const o of this.offers ?? []) {
      if (reputation !== 0) discount(o, -Math.floor(Math.fround(reputation * o.mult)))
      if (hero !== null) discount(o, -Math.max(Math.floor((0.3 + 0.0625 * hero) * o.a.count), 1))
    }
  }
  /** 他走了 */
  farewell(): void {
    for (const o of this.offers ?? []) o.special = 0
  }

  get open(): boolean {
    return !!this.offers?.length
  }

  save(now: number): ShopSave {
    return { offers: this.offers ? saveOffers(this.offers) : undefined, xp: this.xp, since: now - this.last, times: this.times, day: this.day }
  }
  load(s: ShopSave, now: number): void {
    this.offers = s.offers ? loadOffers(s.offers) : null
    this.xp = s.xp ?? 0
    this.last = now - (s.since ?? 0)
    this.times = s.times ?? 0
    this.day = s.day ?? 0
  }
}
export { price, soldOut }
