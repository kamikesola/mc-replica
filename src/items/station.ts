import { anvilResult, canGrind, grindResult, grindXp, type AnvilResult } from './anvil'
import { clickMenuSlot, moveItemStackTo, type MenuSlot } from './containers'
import { applyTable, canEnchant, tableOptions, type TableOption, type TableRandom } from './enchant'
import { maxStack, stackName, type ItemStack } from './items'
import { smithingAccepts, smithingResult } from './smithing'

/**
 * 附魔台、铁砧、砂轮的界面（v19，原版 EnchantmentMenu / AnvilMenu / GrindstoneMenu）；v33 锻造台（SmithingMenu）。
 *
 * 和箱子、熔炉不一样：东西不存在方块里，关掉界面就还给玩家。格子的顺序和原版一样：
 *   附魔台  0 要附魔的（只放一个）、1 青金石
 *   铁砧、砂轮  0 左、1 右、2 结果（只能拿）
 *   锻造台  0 模板、1 底子、2 材料、3 结果；每个格子只收用得上的
 * 然后是玩家背包。经验、方块、随机数都通过 StationWorld，测试里可以用假的。
 */
export type StationKind = 'enchanting_table' | 'anvil' | 'grindstone' | 'smithing_table'

export interface StationWorld {
  creative(): boolean
  level(): number
  /** 花掉几级 */
  spendLevels(n: number): void
  /** 附魔种子（原版 enchantmentSeed）：附一次换一个，没附之前选项不会变 */
  seed(): number
  newSeed(): void
  /** 附魔台周围的书架数 */
  bookshelves(): number
  /** 铁砧用了一次（可能变旧） */
  anvilUsed(): void
  /** 砂轮还的经验 */
  dropXp(n: number): void
  /** v33：锻造好了一件 */
  /** v37：砂轮磨了一下 */
  ground?(): void
  smithed?(used: (ItemStack | null)[], result: ItemStack): void
}

const LAPIS = 'minecraft:lapis_lazuli'

export class StationMenu {
  readonly slots: MenuSlot[] = []
  readonly size: number
  readonly items: (ItemStack | null)[]
  /** 结果是第几格；附魔台没有 */
  readonly result: number
  /** 铁砧上填的名字；null = 不改 */
  name: string | null = null
  private anvil: AnvilResult = { result: null, cost: 0, materials: 0 }
  options: TableOption[] = []

  constructor(
    readonly kind: StationKind,
    inventory: (ItemStack | null)[],
    private readonly world: StationWorld,
    private readonly random: TableRandom
  ) {
    const table = kind === 'enchanting_table'
    const smith = kind === 'smithing_table'
    this.size = table ? 2 : smith ? 4 : 3
    this.result = table ? -1 : this.size - 1
    this.items = new Array(this.size).fill(null)
    const max = (st: ItemStack) => maxStack(st.item)
    const input = kind === 'grindstone' ? canGrind : () => true
    if (smith) for (let i = 0; i < 3; i++) this.slots.push({ items: this.items, index: i, mayPlace: (st) => smithingAccepts(i, st.item), maxStack: max })
    else this.slots.push(
      { items: this.items, index: 0, mayPlace: input, maxStack: table ? () => 1 : max },
      { items: this.items, index: 1, mayPlace: table ? (st) => st.item === LAPIS : input, maxStack: max }
    )
    if (!table) this.slots.push({ items: this.items, index: this.result, mayPlace: () => false, maxStack: max })
    for (let i = 9; i < 36; i++) this.slots.push({ items: inventory, index: i, mayPlace: () => true, maxStack: max })
    for (let i = 0; i < 9; i++) this.slots.push({ items: inventory, index: i, mayPlace: () => true, maxStack: max })
    this.update()
  }

  menuIndexOfInventory(i: number): number {
    return i >= 9 ? this.size + (i - 9) : this.size + 27 + i
  }

  /** 要花多少级（铁砧） */
  get cost(): number {
    return this.anvil.cost
  }
  /** 铁砧：“过于昂贵” */
  get tooExpensive(): boolean {
    return this.kind === 'anvil' && this.anvil.cost >= 40 && !this.anvil.result
  }

  /** 格子里的东西变了：重新算 */
  update(): void {
    const [a, b] = this.items
    if (this.kind === 'enchanting_table') this.options = tableOptions(this.random, this.world.seed(), a, this.world.bookshelves())
    else if (this.kind === 'anvil') {
      this.anvil = anvilResult(a, b, this.name ?? (a ? (a.name ?? stackName(a)) : null), this.world.creative())
      this.items[2] = this.anvil.result
    } else if (this.kind === 'smithing_table') this.items[3] = smithingResult(a, b, this.items[2])
    else this.items[2] = grindResult(a, b)
  }

  rename(name: string): void {
    this.name = name
    this.update()
  }

  /** 结果能不能拿（铁砧要够等级） */
  get canTake(): boolean {
    if (!this.items[this.result]) return false
    return this.kind !== 'anvil' || ((this.world.creative() || this.world.level() >= this.anvil.cost) && this.anvil.cost > 0)
  }

  click(m: number, cursor: ItemStack | null, right: boolean): ItemStack | null {
    if (m === this.result) {
      if (!this.canTake) return cursor
      const before = this.items[m]!
      const r = clickMenuSlot(this.slots[m], cursor, false)
      // 结果不能只拿一部分
      if (this.items[m]) {
        this.items[m] = before
        return cursor
      }
      if (r !== cursor) this.taken()
      return r
    }
    const left = this.items[0]
    const r = clickMenuSlot(this.slots[m], cursor, right)
    if (m === 0 && left?.item !== this.items[0]?.item) this.name = null
    this.update()
    return r
  }

  /** Shift + 点（原版 quickMoveStack） */
  quickMove(m: number): void {
    // 原版点一次会一直挪，直到挪不动，或者格子里换了别的东西（doClick 里的循环）
    for (let guard = 0; guard < 64; guard++) {
      const s = this.slots[m]
      const it = s.items[s.index]
      if (!it || !this.quickMoveOnce(m)) return
      const next = s.items[s.index]
      if (!next || next.item !== it.item) return
    }
  }

  private quickMoveOnce(m: number): boolean {
    const s = this.slots[m]
    const it = s.items[s.index]!
    const n = this.slots.length
    const stack = { ...it }
    if (m === this.result) {
      if (!this.canTake || !moveItemStackTo(stack, this.slots, this.size, n, true)) return false
      this.taken()
      return true
    }
    if (m < this.size) moveItemStackTo(stack, this.slots, this.size, n, this.kind === 'enchanting_table')
    else if (this.kind === 'enchanting_table') {
      if (stack.item === LAPIS) moveItemStackTo(stack, this.slots, 1, 2, true)
      else moveItemStackTo(stack, this.slots, 0, 1, false)
    } else if (this.kind !== 'smithing_table' || this.goesIn(it)) moveItemStackTo(stack, this.slots, 0, this.size - 1, false)
    // 没放进上面的格子：有的台子就不动了，有的在背包和物品栏之间挪
    const full = !!this.items[0] && !!this.items[1]
    const stay = { enchanting_table: true, anvil: true, grindstone: !full, smithing_table: false }[this.kind]
    if (stay) void 0
    else if (m < this.size + 27 && m >= this.size && stack.count === it.count) moveItemStackTo(stack, this.slots, this.size + 27, n, false)
    else if (m >= this.size + 27 && stack.count === it.count) moveItemStackTo(stack, this.slots, this.size, this.size + 27, false)
    if (stack.count === it.count) return false
    s.items[s.index] = stack.count > 0 ? { ...it, count: stack.count } : null
    if (m === 0) this.name = null
    this.update()
    return true
  }

  /** 锻造台：有空着的格子收它（原版 SmithingMenu.canMoveIntoInputSlots） */
  private goesIn(st: ItemStack): boolean {
    return [0, 1, 2].some((i) => !this.items[i] && smithingAccepts(i, st.item))
  }

  /** 拿走了结果 */
  private taken(): void {
    const [a, b] = this.items
    if (this.kind === 'smithing_table') {
      const used = this.items.slice(0, 3)
      const made = smithingResult(a, b, this.items[2])
      for (let i = 0; i < 3; i++) this.items[i] = used[i] && used[i]!.count > 1 ? { ...used[i]!, count: used[i]!.count - 1 } : null
      this.items[3] = null
      if (made) this.world.smithed?.(used, made)
    } else if (this.kind === 'grindstone') {
      const xp = grindXp([a, b])
      this.items[0] = this.items[1] = this.items[2] = null
      if (xp > 0) this.world.dropXp(xp)
      this.world.ground?.()
    } else {
      const { cost, materials } = this.anvil
      if (!this.world.creative()) this.world.spendLevels(cost)
      this.items[0] = null
      this.items[1] = b && materials > 0 && b.count > materials ? { ...b, count: b.count - materials } : null
      this.items[2] = null
      this.name = null
      this.world.anvilUsed()
    }
    this.update()
  }

  /** 第 i 个附魔选项现在能不能选：要 i + 1 个青金石、等级够 */
  canChoose(i: number): boolean {
    const o = this.options[i]
    if (!o?.cost || !canEnchant(this.items[0])) return false
    if (this.world.creative()) return true
    return (this.items[1]?.count ?? 0) >= i + 1 && this.world.level() >= Math.max(o.cost, i + 1)
  }

  /** 附魔（原版 clickMenuButton）：等级要够 cost，但只花 i + 1 级 */
  choose(i: number): boolean {
    if (!this.canChoose(i)) return false
    const o = this.options[i]
    if (!o.result.length) return false
    this.items[0] = applyTable(this.items[0]!, o.result)
    if (!this.world.creative()) {
      const l = this.items[1]!
      this.items[1] = l.count > i + 1 ? { ...l, count: l.count - (i + 1) } : null
    }
    this.world.spendLevels(i + 1) // 创造模式也扣（原版 onEnchantmentPerformed 不看模式）
    this.world.newSeed()
    this.update()
    return true
  }

  /** 关掉：格子里的东西（结果不算） */
  leftovers(): ItemStack[] {
    const out = this.items.slice(0, this.result < 0 ? this.size : this.result).filter((x): x is ItemStack => !!x)
    this.items.fill(null)
    return out
  }
}
