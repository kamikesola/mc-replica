import type { Villager } from '../village/villager'
import { satisfied, soldOut, take, type Offer } from '../village/trades'
import { clickMenuSlot, moveItemStackTo, type MenuSlot } from './containers'
import { sameItem, withCount } from './inventory'
import { maxStack, type ItemStack } from './items'

/**
 * 和村民做买卖的界面（v40，原版 MerchantMenu、MerchantContainer）：0、1 放钱，2 出货，3..38 是玩家的背包和快捷栏。
 * 选中左边一条（pick），会先把放着的收回去，再从背包里凑够那一条要的；两样放反了也认。
 */
export class TradeMenu {
  readonly kind = 'trade' as const
  readonly slots: MenuSlot[] = []
  readonly size = 3
  /** 选中的是第几条 */
  chosen = 0
  /** 现在成交的话是哪一条 */
  active: Offer | null = null
  private readonly pay: (ItemStack | null)[] = [null, null, null]

  constructor(
    readonly villager: Villager,
    private readonly inventory: (ItemStack | null)[],
    private readonly onSold: (o: Offer) => void
  ) {
    const any = { mayPlace: () => true, maxStack: (s: ItemStack) => maxStack(s.item) }
    this.slots.push({ items: this.pay, index: 0, ...any }, { items: this.pay, index: 1, ...any }, { items: this.pay, index: 2, mayPlace: () => false, maxStack: (s) => maxStack(s.item) })
    for (let i = 9; i < 36; i++) this.slots.push({ items: inventory, index: i, ...any })
    for (let i = 0; i < 9; i++) this.slots.push({ items: inventory, index: i, ...any })
  }

  get offers(): Offer[] {
    return this.villager.shop.offers ?? []
  }
  menuIndexOfInventory(i: number): number {
    return i >= 9 ? 3 + (i - 9) : 30 + i
  }
  /** 还能接着做吗：他还活着、还在接待我（走远了由界面管） */
  get valid(): boolean {
    return !this.villager.dead && !this.villager.removed && !!this.villager.customer
  }

  /** 看看放上来的够换什么（原版 updateSellItem）：先看选中的那一条，两样换个位置再看一遍 */
  update(): void {
    const [x, y] = this.pay
    const [a, b] = x ? [x, y] : [y, null]
    this.active = null
    this.pay[2] = null
    if (!a) return
    let o = this.match(a, b)
    if (!o || soldOut(o)) {
      this.active = o
      o = this.match(b, a)
    }
    if (!o || soldOut(o)) return
    this.active = o
    this.pay[2] = withCount(o.sell, o.sell.count)
  }
  /** 选的不是第一条，就只看选的那一条（原版 getRecipeFor） */
  private match(a: ItemStack | null, b: ItemStack | null): Offer | null {
    const list = this.offers
    if (this.chosen > 0 && this.chosen < list.length) return satisfied(list[this.chosen], a, b) ? list[this.chosen] : null
    return list.find((o) => satisfied(o, a, b)) ?? null
  }

  /** 点左边第 i 条（原版 setSelectionHint + tryMoveItems） */
  pick(i: number): void {
    const o = this.offers[i]
    this.chosen = i
    if (!o) return
    for (const k of [0, 1]) if (this.pay[k] && !this.putBack(k)) return this.update()
    this.fill(0, o.a.item)
    if (o.b) this.fill(1, o.b.item)
    this.update()
  }
  private putBack(k: number): boolean {
    const st = { ...this.pay[k]! }
    moveItemStackTo(st, this.slots, 3, 39, true)
    this.pay[k] = st.count > 0 ? st : null
    return st.count <= 0
  }
  /** 从背包里拿这种东西，凑满一叠 */
  private fill(k: number, item: string): void {
    for (let i = 3; i < 39; i++) {
      const s = this.slots[i]
      const st = s.items[s.index]
      const now = this.pay[k]
      if (st?.item !== item || (now && !sameItem(st, now))) continue
      const max = maxStack(item)
      const n = Math.min(max - (now?.count ?? 0), st.count)
      this.pay[k] = withCount(st, (now?.count ?? 0) + n)
      s.items[s.index] = st.count > n ? withCount(st, st.count - n) : null
      if (this.pay[k]!.count >= max) return
    }
  }

  /** 拿走一份：扣钱、记一次、给经验 */
  private deal(): void {
    const o = this.active
    if (!o) return
    const [a, b] = this.pay
    if (take(o, a, b) || take(o, b, a)) {
      this.onSold(o)
      for (const k of [0, 1]) if (this.pay[k] && this.pay[k]!.count <= 0) this.pay[k] = null
    }
    this.update()
  }

  click(m: number, cursor: ItemStack | null, right: boolean): ItemStack | null {
    if (m !== 2) {
      const out = clickMenuSlot(this.slots[m], cursor, right)
      if (m < 2) this.update()
      return out
    }
    const got = this.pay[2]
    if (!got || (cursor && !(sameItem(cursor, got) && cursor.count + got.count <= maxStack(got.item)))) return cursor
    const out = withCount(got, (cursor?.count ?? 0) + got.count)
    this.deal()
    return out
  }
  /** Shift + 点（原版 quickMoveStack）：出货口一直换到换不动为止；背包和快捷栏之间挪 */
  quickMove(m: number): void {
    const s = this.slots[m]
    if (m === 2) {
      for (let i = 0; i < 64 && this.pay[2]; i++) {
        const st = { ...this.pay[2]! }
        const copy = this.inventory.map((x) => x && { ...x })
        moveItemStackTo(st, this.slots, 3, 39, true)
        if (st.count > 0) {
          // 放不下一整份：不换
          copy.forEach((x, k) => (this.inventory[k] = x))
          return
        }
        this.deal()
      }
      return
    }
    const it = s.items[s.index]
    if (!it) return
    const st = { ...it }
    if (m < 2) moveItemStackTo(st, this.slots, 3, 39, false)
    else if (m < 30) moveItemStackTo(st, this.slots, 30, 39, false)
    else moveItemStackTo(st, this.slots, 3, 30, false)
    s.items[s.index] = st.count > 0 ? withCount(it, st.count) : null
    if (m < 2) this.update()
  }
  /** 关上：放着的还给玩家，放不下的返回来扔掉 */
  close(): ItemStack[] {
    const out: ItemStack[] = []
    for (const k of [0, 1])
      if (this.pay[k] && !this.putBack(k)) {
        out.push(this.pay[k]!)
        this.pay[k] = null
      }
    this.pay[2] = null
    this.villager.stopTrading()
    return out
  }
}
