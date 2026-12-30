import { gifts, isPayment, TIERS, type BeaconEntity } from '../beacon/beacon'
import { clickMenuSlot, moveItemStackTo, type MenuSlot } from './containers'
import { withCount } from './inventory'
import { maxStack, type ItemStack } from './items'

/** 这么多层、第一个选了 primary，够不够选这个 */
export function allows(levels: number, primary: string | null, effect: string, second: boolean): boolean {
  if (second) return levels >= 4 && !!primary && (effect === primary || TIERS[3].includes(effect))
  const tier = TIERS.slice(0, 3).findIndex((t) => t.includes(effect))
  return tier >= 0 && levels > tier
}

/**
 * 信标的界面（v41，原版 BeaconMenu、BeaconScreen）：0 付钱的（只放得下一个），1..36 是背包和快捷栏。
 * 先在左边挑一个，4 层的时候右边还能再要一个，点勾才真的付钱、换上。
 */
export class BeaconMenu {
  readonly kind = 'beacon' as const
  readonly slots: MenuSlot[] = []
  readonly size = 1
  primary: string | null
  secondary: string | null
  private readonly pay: (ItemStack | null)[] = [null]

  constructor(
    readonly be: BeaconEntity,
    inventory: (ItemStack | null)[],
    private readonly onPaid: (primary: string | null, secondary: string | null, paid: ItemStack) => boolean
  ) {
    this.primary = be.primary
    this.secondary = be.secondary
    const any = { mayPlace: () => true, maxStack: (s: ItemStack) => maxStack(s.item) }
    this.slots.push({ items: this.pay, index: 0, mayPlace: (s) => isPayment(s.item), maxStack: () => 1 })
    for (let i = 9; i < 36; i++) this.slots.push({ items: inventory, index: i, ...any })
    for (let i = 0; i < 9; i++) this.slots.push({ items: inventory, index: i, ...any })
  }
  menuIndexOfInventory(i: number): number {
    return i >= 9 ? 1 + (i - 9) : 28 + i
  }

  /** 够不够层数选这个 */
  allows(effect: string, second = false): boolean {
    return allows(this.be.levels, this.primary, effect, second)
  }
  pick(effect: string, second = false): void {
    if (!this.allows(effect, second)) return
    if (second) this.secondary = effect
    else {
      // “升到 II”跟着第一个走
      if (this.secondary === this.primary) this.secondary = this.secondary && effect
      this.primary = effect
    }
  }
  get ready(): boolean {
    return !!this.pay[0] && !!this.primary
  }
  /** 点勾：付一个，换上。返回换了没有 */
  confirm(): boolean {
    const paid = this.pay[0]
    if (!this.ready || !paid || !this.onPaid(this.primary, this.secondary, paid)) return false
    this.pay[0] = null
    this.be.primary = this.primary
    this.be.secondary = this.secondary
    return true
  }
  /** 现在选的会给什么 */
  get preview() {
    return gifts(this.be.levels, this.primary, this.secondary)
  }

  click(m: number, cursor: ItemStack | null, right: boolean): ItemStack | null {
    return clickMenuSlot(this.slots[m], cursor, right)
  }
  /** 原版 quickMoveStack：只有一个的矿锭直接去付钱那一格，别的在背包和快捷栏之间挪 */
  quickMove(m: number): void {
    const s = this.slots[m]
    const it = s.items[s.index]
    if (!it) return
    const st = { ...it }
    if (m === 0) moveItemStackTo(st, this.slots, 1, 37, true)
    else if (!this.pay[0] && isPayment(st.item) && st.count === 1) moveItemStackTo(st, this.slots, 0, 1, false)
    else if (m < 28) moveItemStackTo(st, this.slots, 28, 37, false)
    else moveItemStackTo(st, this.slots, 1, 28, false)
    s.items[s.index] = st.count > 0 ? withCount(it, st.count) : null
  }
  /** 关上：没付出去的扔在地上（原版也是扔出来） */
  close(): ItemStack[] {
    const st = this.pay[0]
    this.pay[0] = null
    return st ? [st] : []
  }
}
