import { armorSlotOf } from './armor'
import { maxStack, type ItemStack } from './items'

/** 两组东西能不能叠在一起：同一种物品，耐久也一样（v10.1：工具用过以后就不一样了）；v19：附魔、名字、修理费也要一样；v26：药水的种类也是；v33：纹饰 */
export const sameItem = (a: ItemStack, b: ItemStack) =>
  a.item === b.item && a.potion === b.potion && a.charged?.item === b.charged?.item && a.charged?.potion === b.charged?.potion && (a.damage ?? 0) === (b.damage ?? 0) && a.name === b.name && (a.repairCost ?? 0) === (b.repairCost ?? 0) && sameEnchants(a.ench, b.ench) && a.trim?.pattern === b.trim?.pattern && a.trim?.material === b.trim?.material && (a.flight ?? 1) === (b.flight ?? 1) && a.dye === b.dye && a.stew?.join() === b.stew?.join() && sameContents(a.contents, b.contents)

function sameContents(a: ItemStack['contents'], b: ItemStack['contents']): boolean {
  return a === b || (!!a && !!b && a.length === b.length && a.every((s, i) => s === b[i] || (!!s && !!b[i] && s.count === b[i]!.count && sameItem(s, b[i]!))))
}

function sameEnchants(a: ItemStack['ench'], b: ItemStack['ench']): boolean {
  if (a === b) return true
  const [x, y] = [a ?? {}, b ?? {}]
  const k = Object.keys(x)
  return k.length === Object.keys(y).length && k.every((id) => x[id] === y[id])
}

/** 复制一组，改个数 */
export function withCount(s: ItemStack, count: number): ItemStack {
  const out: ItemStack = { item: s.item, count }
  if (s.damage) out.damage = s.damage
  if (s.ench && Object.keys(s.ench).length) out.ench = s.ench
  if (s.name !== undefined) out.name = s.name
  if (s.repairCost) out.repairCost = s.repairCost
  if (s.potion) out.potion = s.potion
  if (s.charged) out.charged = s.charged
  if (s.trim) out.trim = s.trim
  if (s.contents) out.contents = s.contents
  if (s.flight && s.flight !== 1) out.flight = s.flight
  if (s.dye !== undefined) out.dye = s.dye // v40
  if (s.stew) out.stew = s.stew
  return out
}

/**
 * 在界面里点一格（原版 AbstractContainerMenu 的左键 / 右键 PICKUP）：
 *   手上空：左键拿起整组，右键拿起一半（向上取整）
 *   手上有：格子空或同种 → 左键放下全部（放不下的留在手上），右键放一个；不同种 → 交换
 * 返回点完以后手上的东西。v10.1 起背包、合成格子都用它
 */
export function clickSlot(slots: (ItemStack | null)[], i: number, cursor: ItemStack | null, right = false): ItemStack | null {
  const s = slots[i]
  if (!cursor) {
    if (!s) return null
    const k = right ? Math.ceil(s.count / 2) : s.count
    slots[i] = s.count - k > 0 ? withCount(s, s.count - k) : null
    return withCount(s, k)
  }
  if (!s || sameItem(s, cursor)) {
    const max = maxStack(cursor.item)
    const have = s?.count ?? 0
    const n = Math.min(right ? 1 : cursor.count, max - have)
    if (n <= 0) return cursor
    slots[i] = withCount(cursor, have + n)
    const left = cursor.count - n
    return left > 0 ? withCount(cursor, left) : null
  }
  slots[i] = cursor
  return s
}

/** 背包的格子数；副手（v38）接在后面 */
export const MAIN = 36
export const OFFHAND = 36
/** 默认放在副手的（原版 equippable 的 slot = offhand） */
export const forOffhand = (item: string | undefined): boolean => item === 'minecraft:shield'

/**
 * 背包（v10，原版 Inventory 的物品部分）：36 格，0..8 是物品栏（屏幕底下那一排），9..35 是背包里的三排；第 36 格是副手（v38）。
 *
 * 捡东西时（原版 Inventory.add）：先往已经有同种物品、还没满的格子里塞（从物品栏开始），再放进第一个空格，
 * 还放不下的留在地上。
 */
export class Inventory {
  readonly slots: (ItemStack | null)[] = new Array(MAIN + 1).fill(null)
  /** 身上穿的（v12，原版 Inventory.armor）：0 脚、1 腿、2 胸、3 头 */
  readonly armor: (ItemStack | null)[] = new Array(4).fill(null)
  /** v19：脱不下来的（绑定诅咒；创造模式能脱），control/person.ts 设 */
  stuckOn: (st: ItemStack) => boolean = () => false

  get offhand(): ItemStack | null {
    return this.slots[OFFHAND]
  }

  /** 放进去，返回放不下的个数 */
  add(item: string, count: number): number {
    return this.addStack({ item, count })
  }

  /** 同上，v10.1：带耐久的工具也能放；v38：捡起来的先往副手里同样的那组上叠（原版 getSlotWithRemainingSpace） */
  addStack(st: ItemStack, from = 0, to = MAIN): number {
    const max = maxStack(st.item)
    let count = st.count
    const off = this.slots[OFFHAND]
    if (from === 0 && to === MAIN && off && sameItem(off, st) && off.count < max) {
      const n = Math.min(count, max - off.count)
      off.count += n
      count -= n
    }
    for (let i = from; i < to && count > 0; i++) {
      const s = this.slots[i]
      if (s && sameItem(s, st) && s.count < max) {
        const n = Math.min(count, max - s.count)
        s.count += n
        count -= n
      }
    }
    for (let i = from; i < to && count > 0; i++) {
      if (this.slots[i]) continue
      const n = Math.min(count, max)
      this.slots[i] = withCount(st, n)
      count -= n
    }
    return count
  }

  /** 能不能全放进去（v10.1：Shift 点合成结果时，放不下就不做） */
  canAdd(st: ItemStack): boolean {
    const max = maxStack(st.item)
    let room = 0
    this.slots.forEach((s, i) => (room += !s ? (i < MAIN ? max : 0) : sameItem(s, st) ? max - s.count : 0))
    return room >= st.count
  }

  /** 从第 i 格拿走 n 个，返回拿到的 */
  take(i: number, n = 1): ItemStack | null {
    const s = this.slots[i]
    if (!s) return null
    const k = Math.min(n, s.count)
    s.count -= k
    if (s.count === 0) this.slots[i] = null
    return withCount(s, k)
  }

  /** 背包界面里点一格，见 clickSlot */
  click(i: number, cursor: ItemStack | null, right = false): ItemStack | null {
    return clickSlot(this.slots, i, cursor, right)
  }

  /**
   * Shift + 点一格（原版 InventoryMenu.quickMoveStack）：物品栏的挪到背包里，背包里的挪到物品栏，挪不完的留在原地
   */
  quickMove(i: number): void {
    const s = this.slots[i]
    if (!s) return
    // v12：能穿的、那个部位还空着 → 直接穿上（原版 InventoryMenu.quickMoveStack 先看盔甲格）
    const a = armorSlotOf(s.item)
    if (a >= 0 && !this.armor[a]) {
      this.armor[a] = withCount(s, 1)
      this.slots[i] = s.count > 1 ? withCount(s, s.count - 1) : null
      return
    }
    // v38：盾牌先去副手；副手里的挪回背包
    if (forOffhand(s.item) && !this.slots[OFFHAND]) {
      this.slots[OFFHAND] = s
      this.slots[i] = null
      return
    }
    this.slots[i] = null
    if (i === OFFHAND) {
      let left = this.addStack(s, 9, MAIN)
      if (left) left = this.addStack(withCount(s, left), 0, 9)
      if (left) this.slots[i] = withCount(s, left)
      return
    }
    const left = i < 9 ? this.addStack(s, 9, 36) : this.addStack(s, 0, 9)
    if (left) this.slots[i] = withCount(s, left)
  }

  /**
   * 背包界面里点盔甲格（v12，原版 ArmorSlot：只放得进这个部位的东西，一格只放一件）。
   * 手上空：拿下来；手上是这个部位的：放上去（手上原来那件换回手上）；别的东西：点了没反应
   */
  clickArmor(a: number, cursor: ItemStack | null): ItemStack | null {
    const worn = this.armor[a]
    if (worn && this.stuckOn(worn)) return cursor
    if (!cursor) {
      this.armor[a] = null
      return worn
    }
    if (armorSlotOf(cursor.item) !== a) return cursor
    if (worn && cursor.count > 1) return cursor // 手上一组、格子里有东西：换不了
    this.armor[a] = withCount(cursor, 1)
    if (cursor.count > 1) return withCount(cursor, cursor.count - 1)
    return worn
  }

  /** Shift + 点盔甲格：脱下来放进背包（先背包三排，再物品栏），放不下就不动 */
  quickMoveArmor(a: number): void {
    const s = this.armor[a]
    if (!s || this.stuckOn(s)) return
    this.armor[a] = null
    let left = this.addStack(s, 9, 36)
    if (left) left = this.addStack(withCount(s, left), 0, 9)
    if (left) this.armor[a] = s
  }

  /**
   * 右键拿着盔甲（原版 Equippable.swapWithEquipmentSlot）：穿上；那个部位已经有了就和手上的交换。
   * 返回有没有穿上
   */
  equipFromHand(i: number): boolean {
    const s = this.slots[i]
    const a = armorSlotOf(s?.item)
    if (!s || a < 0) return false
    const worn = this.armor[a]
    if (worn && (s.count > 1 || sameItem(worn, s) || this.stuckOn(worn))) return false
    this.armor[a] = withCount(s, 1)
    this.slots[i] = s.count > 1 ? withCount(s, s.count - 1) : worn
    return true
  }

  /** 两只手换一下（原版 F 键，SWAP_ITEM_WITH_OFFHAND） */
  swapHands(slot: number): void {
    const s = this.slots
    ;[s[slot], s[OFFHAND]] = [s[OFFHAND], s[slot]]
  }

  /** 存档用：前 36 个是背包，接着 4 个是身上穿的（v12；以前的存档只有 36 个），最后是副手（v38） */
  toJSON(): (ItemStack | null)[] {
    return [...this.slots.slice(0, MAIN), ...this.armor, this.slots[OFFHAND]].map((s) => (s ? { ...s } : null))
  }

  load(slots: (ItemStack | null)[] | undefined): void {
    for (let i = 0; i < 36; i++) this.slots[i] = slots?.[i] ? { ...slots[i]! } : null
    for (let i = 0; i < 4; i++) this.armor[i] = slots?.[36 + i] ? { ...slots[36 + i]! } : null
    this.slots[OFFHAND] = slots?.[40] ? { ...slots[40]! } : null
  }
}
