import type { Ridden } from '../entity/ridden'
import { SADDLE } from '../entity/mount'
import { clickMenuSlot, moveItemStackTo, type MenuSlot } from './containers'
import { maxStack, type ItemStack } from './items'

/**
 * 马背上的东西（v39，原版 HorseInventoryMenu；骆驼也用它）：0 鞍、1 马铠（只有马能穿）、2 起是驴骡背的箱子 15 格，后面是玩家的背包。
 * 鞍和马铠不是箱子里的，放上去马就变了样子，所以格子直接读写马自己
 */
export class HorseMenu {
  readonly kind = 'horse' as const
  readonly slots: MenuSlot[] = []
  readonly size: number

  constructor(
    readonly horse: Ridden,
    private readonly inventory: (ItemStack | null)[]
  ) {
    const own = (get: () => ItemStack | null, set: (s: ItemStack | null) => void, ok: (s: ItemStack) => boolean): MenuSlot => ({
      items: Object.defineProperty([null] as (ItemStack | null)[], 0, { get, set }),
      index: 0,
      mayPlace: ok,
      maxStack: () => 1
    })
    this.slots.push(
      own(() => horse.saddle, (s) => horse.putSaddle(s), (s) => s.item === SADDLE && !horse.saddle && horse.canSaddle),
      own(() => horse.armor, (s) => horse.putArmor(s), (s) => horse.wears(s.item) && !horse.isBaby)
    )
    const any = { mayPlace: () => true, maxStack: (s: ItemStack) => maxStack(s.item) }
    for (let i = 0; i < horse.items.length; i++) this.slots.push({ items: horse.items, index: i, ...any })
    this.size = this.slots.length
    for (let i = 9; i < 36; i++) this.slots.push({ items: this.inventory, index: i, ...any })
    for (let i = 0; i < 9; i++) this.slots.push({ items: this.inventory, index: i, ...any })
  }
  /** 有没有穿东西的那一格，放什么：马铠、羊驼的地毯 */
  get wears(): 'armor' | 'carpet' | null {
    return this.horse.wears('minecraft:iron_horse_armor') ? 'armor' : this.horse.wears('minecraft:white_carpet') ? 'carpet' : null
  }

  menuIndexOfInventory(i: number): number {
    return i >= 9 ? this.size + (i - 9) : this.size + 27 + i
  }
  click(m: number, cursor: ItemStack | null, right: boolean): ItemStack | null {
    return clickMenuSlot(this.slots[m], cursor, right)
  }
  /** Shift + 点（原版 quickMoveStack）：马铠、鞍先去自己的格子，不然进箱子，都不行就在背包和快捷栏之间挪 */
  quickMove(m: number): void {
    const s = this.slots[m]
    const it = s.items[s.index]
    if (!it) return
    const st = { ...it }
    const n = this.slots.length
    const [bar, end] = [this.size + 27, n]
    const go = (a: number, b: number, back = false) => moveItemStackTo(st, this.slots, a, b, back)
    if (m < this.size) go(this.size, n, true)
    else if (this.slots[1].mayPlace(st) && !this.horse.armor) go(1, 2)
    else if (this.slots[0].mayPlace(st)) go(0, 1)
    else if (this.size <= 2 || !go(2, this.size)) m < bar ? go(bar, end) : go(this.size, bar)
    s.items[s.index] = st.count > 0 ? { ...it, count: st.count } : null
  }
}
