import { newBeacon, type BeaconEntity } from '../beacon/beacon'
import type { Moving } from '../terrain/piston'
import { maxStack, type ItemStack } from './items'
import { sameItem, withCount } from './inventory'
import { brew, GLASS_BOTTLE, isBottle, isIngredient } from './potions'
import { isBox } from './shulkerBox'
import { cookingRecipe, fuelTicks, type CookingKind } from './smelting'

/**
 * 方块实体（v10.3）：箱子、木桶、熔炉 / 高炉 / 烟熏炉里装的东西。
 *
 * 原版里这些方块除了方块状态，还带一份“方块实体”数据（BlockEntity）：箱子的 27 格、熔炉的 3 格和燃烧进度。
 * 这里只放数据和规则，不碰 three.js 和界面：
 *   - BlockEntity               数据，存档时原样存（WorldSave）
 *   - moveItemStackTo           原版 AbstractContainerMenu.moveItemStackTo（Shift + 点）
 *   - ContainerMenu             箱子 / 木桶 / 熔炉界面的格子规则和 Shift + 点
 *   - furnaceTick               原版 AbstractFurnaceBlockEntity.serverTick
 *   - brewTick                  原版 BrewingStandBlockEntity.serverTick（v26）
 * 方块实体放在哪、什么时候 tick、怎么存，见 terrain/blockEntities.ts。
 */

/** 箱子、陷阱箱、木桶、潜影盒、末影箱：27 格；发射器、投掷器：9 格 */
export interface ChestEntity {
  kind: 'chest'
  items: (ItemStack | null)[]
  /** v29：还没打开过的战利品箱：哪张表、种子（64 位整数写成十进制）。第一次打开、挖掉、被漏斗碰到时才摇 */
  loot?: { table: string; seed: string }
  /** v36：是潜影盒：里面不能再放潜影盒 */
  box?: true
}

/**
 * 熔炉、高炉、烟熏炉：0 原料、1 燃料、2 产物（原版 AbstractFurnaceBlockEntity）。
 * 四个计时都是 tick，名字和 1.21.4 存档里的一样（lit_time_remaining……）
 */
export interface FurnaceEntity {
  kind: 'furnace'
  cooking: CookingKind
  items: (ItemStack | null)[]
  /** 这一块燃料还能烧多少 tick（> 0 就是“点着”） */
  litTimeRemaining: number
  /** 这一块燃料一共能烧多少 tick（界面上火苗的高度 = remaining / total） */
  litTotalTime: number
  /** 当前这个原料烧了多少 tick */
  cookingTimeSpent: number
  /** 当前这个原料一共要烧多少 tick（配方的 cookingtime） */
  cookingTotalTime: number
  /** v18：烧好了还没拿走的：原料 → 几个（原版 RecipesUsed）。拿产物、挖掉熔炉时按配方给经验 */
  used?: Record<string, number>
}

/** 漏斗（v22）：5 格；cooldown 还要歇几 tick；ticked 上一次轮到它是第几 tick（不用存档） */
export interface HopperEntity {
  kind: 'hopper'
  items: (ItemStack | null)[]
  cooldown: number
  ticked?: number
}

/** 比较器（v23）：现在输出多少。方块状态里只有亮不亮，强度存在这里（原版也是） */
export interface ComparatorEntity {
  kind: 'comparator'
  items: never[]
  output: number
}

/**
 * 酿造台（v26）：0..2 三个瓶子、3 材料、4 烈焰粉（原版 BrewingStandBlockEntity）。
 * brewTime：还要酿多少 tick（400 → 0）；fuel：烈焰粉还能酿几次（一个 20 次）；ingredient：正在酿的是什么，换掉就停
 */
export interface BrewingEntity {
  kind: 'brewing'
  items: (ItemStack | null)[]
  brewTime: number
  fuel: number
  ingredient: string | null
}

/** 刷怪笼（v29），规则在 entity/spawner.ts。mob：刷什么；delay：还有多少 tick 刷下一批（−1 = 还没开始数） */
export interface SpawnerEntity {
  kind: 'spawner'
  items: never[]
  mob: string
  delay: number
}

/** 正在被活塞推着走的方块（v24），见 terrain/piston.ts */
export type BlockEntity = BeaconEntity | SpawnerEntity | ChestEntity | FurnaceEntity | HopperEntity | ComparatorEntity | BrewingEntity | Moving

/** 哪些方块有方块实体（按方块名，不带 minecraft:） */
const FURNACE_KIND: Record<string, CookingKind> = { furnace: 'smelting', blast_furnace: 'blasting', smoker: 'smoking' }
const CHESTS = new Set(['chest', 'trapped_chest', 'barrel'])
/** 发射器、投掷器（v22）：9 格，里面和箱子一样，所以也是 kind: 'chest' */
const DISPENSERS = new Set(['dispenser', 'dropper'])

/** 能右键打开、能装东西的 */
export const isContainer = (blockName: string) => CHESTS.has(strip(blockName)) || isBox(blockName) || DISPENSERS.has(strip(blockName)) || strip(blockName) === 'hopper' || strip(blockName) === 'brewing_stand' || strip(blockName) in FURNACE_KIND
const strip = (n: string) => n.replace(/^minecraft:/, '')

/** 新放下的方块的方块实体（空的） */
export function createBlockEntity(blockName: string): BlockEntity | null {
  const n = strip(blockName)
  if (isBox(n)) return { kind: 'chest', items: new Array(27).fill(null), box: true }
  if (CHESTS.has(n)) return { kind: 'chest', items: new Array(27).fill(null) }
  if (DISPENSERS.has(n)) return { kind: 'chest', items: new Array(9).fill(null) }
  if (n === 'hopper') return { kind: 'hopper', items: new Array(5).fill(null), cooldown: -1 }
  if (n === 'spawner') return { kind: 'spawner', items: [], mob: '', delay: 20 }
  if (n === 'beacon') return newBeacon() // v41
  if (n === 'comparator') return { kind: 'comparator', items: [], output: 0 }
  if (n === 'brewing_stand') return { kind: 'brewing', items: new Array(5).fill(null), brewTime: 0, fuel: 0, ingredient: null }
  const cooking = FURNACE_KIND[n]
  if (cooking) return { kind: 'furnace', cooking, items: [null, null, null], litTimeRemaining: 0, litTotalTime: 0, cookingTimeSpent: 0, cookingTotalTime: 0 }
  return null
}

// ---------------------------------------------------------------- 熔炉

/**
 * 燃料能烧多久（原版 AbstractFurnaceBlockEntity.getBurnDuration）：燃料表里的值；高炉、烟熏炉是一半（BlastFurnaceBlockEntity / SmokerBlockEntity）
 */
export function burnDuration(kind: CookingKind, item: string): number {
  const t = fuelTicks(item)
  return kind === 'smelting' ? t : Math.floor(t / 2)
}

/** 这个原料要烧多久（原版 getTotalCookTime：配方的 cookingtime，没有配方 200） */
function totalCookTime(be: FurnaceEntity): number {
  const input = be.items[0]
  const r = input ? cookingRecipe(be.cooking, input.item) : null
  return r ? r.time : 200
}

/**
 * 能不能烧（原版 canBurn）：有原料、有配方、产物格放得下。
 * 产物格：空的可以；不同的东西不行；同样的东西没满（同时看格子上限 64 和这种物品的上限）可以
 */
function canBurn(be: FurnaceEntity): boolean {
  const input = be.items[0]
  if (!input) return false
  const r = cookingRecipe(be.cooking, input.item)
  if (!r) return false
  const out = be.items[2]
  if (!out) return true
  if (out.item !== r.result) return false
  if (out.count < 64 && out.count < maxStack(out.item)) return true
  return out.count < maxStack(r.result)
}

/** 烧好一个（原版 burn）：产物 + 1（或配方的个数），原料 − 1；湿海绵 + 燃料格的空桶 → 水桶 */
function burn(be: FurnaceEntity): void {
  const input = be.items[0]!
  const r = cookingRecipe(be.cooking, input.item)!
  const out = be.items[2]
  be.items[2] = out ? withCount(out, out.count + r.count) : { item: r.result, count: r.count }
  const used = (be.used ??= {})
  used[input.item] = (used[input.item] ?? 0) + 1
  if (input.item === 'minecraft:wet_sponge' && be.items[1]?.item === 'minecraft:bucket') be.items[1] = { item: 'minecraft:water_bucket', count: 1 }
  be.items[0] = input.count > 1 ? withCount(input, input.count - 1) : null
}

/**
 * 攒着的经验一次给完（v18，原版 getRecipesToAwardAndPopExperience → createExperience）：每种配方 个数 × 经验，
 * 小数部分按概率多给 1 点。返回一份一份的，每份各自拆成经验球
 */
export function takeFurnaceXp(be: FurnaceEntity, random: () => number = Math.random): number[] {
  const out: number[] = []
  for (const [item, n] of Object.entries(be.used ?? {})) {
    const x = Math.fround(n * Math.fround(cookingRecipe(be.cooking, item)?.experience ?? 0))
    let i = Math.floor(x)
    const f = x - i
    if (f !== 0 && random() < f) i++
    if (i > 0) out.push(i)
  }
  delete be.used
  return out
}

/** 燃料用掉一个以后剩下什么（原版 Item.getCraftingRemainder：岩浆桶 → 空桶） */
const FUEL_REMAINDER: Record<string, string> = { 'minecraft:lava_bucket': 'minecraft:bucket' }

/**
 * 熔炉的一个 tick（原版 AbstractFurnaceBlockEntity.serverTick，逐行对应）。
 * 返回“点着”的状态有没有变（变了要改方块状态 lit，原版在这里 setBlock）；改了内容返回 changed（要存档）
 */
export function furnaceTick(be: FurnaceEntity): { litChanged: boolean; changed: boolean } {
  const wasLit = be.litTimeRemaining > 0
  let changed = false
  if (wasLit) be.litTimeRemaining--
  const fuel = be.items[1]
  const hasInput = !!be.items[0]
  const hasFuel = !!fuel
  if (be.litTimeRemaining > 0 || (hasFuel && hasInput)) {
    const burnable = canBurn(be)
    // 没点着、能烧：点一块新燃料
    if (!(be.litTimeRemaining > 0) && burnable) {
      be.litTimeRemaining = fuel ? burnDuration(be.cooking, fuel.item) : 0
      be.litTotalTime = be.litTimeRemaining
      if (be.litTimeRemaining > 0) {
        changed = true
        if (fuel) {
          const rest = fuel.count - 1
          be.items[1] = rest > 0 ? withCount(fuel, rest) : FUEL_REMAINDER[fuel.item] ? { item: FUEL_REMAINDER[fuel.item], count: 1 } : null
        }
      }
    }
    if (be.litTimeRemaining > 0 && burnable) {
      be.cookingTimeSpent++
      if (be.cookingTimeSpent === be.cookingTotalTime) {
        be.cookingTimeSpent = 0
        be.cookingTotalTime = totalCookTime(be)
        burn(be)
        changed = true
      }
    } else be.cookingTimeSpent = 0
  } else if (!(be.litTimeRemaining > 0) && be.cookingTimeSpent > 0) {
    // 灭了：进度每 tick 退 2
    be.cookingTimeSpent = Math.min(Math.max(be.cookingTimeSpent - 2, 0), be.cookingTotalTime)
  }
  const isLit = be.litTimeRemaining > 0
  if (wasLit !== isLit) changed = true
  return { litChanged: wasLit !== isLit, changed: changed || wasLit || be.cookingTimeSpent > 0 }
}

/**
 * 原料格放进了别的东西（原版 AbstractFurnaceBlockEntity.setItem，slot 0 且不是同一种）：重新取配方的时间，进度清零。
 * 原版拿走原料走的是 tryRemove（原地减少，不调 setItem），所以拿空了不清零；放进空格、换成别的东西才清零
 */
export function furnaceInputChanged(be: FurnaceEntity, before: ItemStack | null): void {
  const now = be.items[0]
  if (now && !(before && sameItem(now, before))) {
    be.cookingTotalTime = totalCookTime(be)
    be.cookingTimeSpent = 0
  }
}

// ---------------------------------------------------------------- 酿造台（v26）

/** 酿一次要多少 tick、一个烈焰粉能酿几次 */
export const BREW_TICKS = 400
export const BREW_FUEL = 20
const BLAZE_POWDER = 'minecraft:blaze_powder'
const DRAGON_BREATH = 'minecraft:dragon_breath'

/** 三个瓶子的格子里能放什么；材料、燃料的格子（原版 canPlaceItem） */
export function brewingAccepts(i: number, item: string): boolean {
  if (i === 3) return isIngredient(item)
  if (i === 4) return item === BLAZE_POWDER
  return isBottle(item) || item === GLASS_BOTTLE
}

/**
 * 酿造台的一个 tick（原版 BrewingStandBlockEntity.serverTick，逐行对应）。
 * bottles：三个瓶子的格子里有没有东西（方块状态 has_bottle_0..2，看得见瓶子）；done：刚酿好；
 * left：材料用剩下的（龙息的玻璃瓶），掉在地上。最后一瓶龙息用完什么都不剩：原版先把它减到 0 个，再问“空气”用完剩什么
 */
export function brewTick(be: BrewingEntity): { changed: boolean; done: boolean; left: ItemStack | null; bottles: [boolean, boolean, boolean] } {
  let changed = false
  let done = false
  let left: ItemStack | null = null
  const use = (i: number) => {
    const st = be.items[i]!
    be.items[i] = st.count > 1 ? withCount(st, st.count - 1) : null
  }
  if (be.fuel <= 0 && be.items[4]?.item === BLAZE_POWDER) {
    be.fuel = BREW_FUEL
    use(4)
    changed = true
  }
  const ing = be.items[3]?.item
  const can = !!ing && [0, 1, 2].some((i) => brew(be.items[i], ing))
  if (be.brewTime > 0) {
    be.brewTime--
    changed = true
    if (be.brewTime === 0 && can) {
      for (let i = 0; i < 3; i++) be.items[i] = brew(be.items[i], ing!) ?? be.items[i]
      use(3)
      if (ing === DRAGON_BREATH && be.items[3]) left = { item: GLASS_BOTTLE, count: 1 }
      done = true
    } else if (!can || be.ingredient !== ing) be.brewTime = 0
  } else if (can && be.fuel > 0) {
    be.fuel--
    be.brewTime = BREW_TICKS
    be.ingredient = ing!
    changed = true
  }
  return { changed, done, left, bottles: [!!be.items[0], !!be.items[1], !!be.items[2]] }
}

// ---------------------------------------------------------------- 界面：格子规则

/** 界面里的一格：属于哪个数组的第几个，能放什么、最多放几个 */
export interface MenuSlot {
  items: (ItemStack | null)[]
  index: number
  mayPlace: (st: ItemStack) => boolean
  maxStack: (st: ItemStack) => number
}

const anything = () => true
const vanillaMax = (st: ItemStack) => maxStack(st.item)

/**
 * 原版 AbstractContainerMenu.moveItemStackTo：把 stack 挪进 slots[start..end)（reverse 时倒着找）。
 * 先往同种、没满的格子里塞，再放进第一个空格（只放一个格子）。stack 会被改小；返回有没有挪动
 */
export function moveItemStackTo(stack: ItemStack, slots: MenuSlot[], start: number, end: number, reverse: boolean): boolean {
  let moved = false
  const order = (f: (s: MenuSlot) => boolean) => {
    for (let k = 0; k < end - start; k++) if (f(slots[reverse ? end - 1 - k : start + k])) return
  }
  if (maxStack(stack.item) > 1) {
    order((s) => {
      if (stack.count <= 0) return true
      const it = s.items[s.index]
      if (it && sameItem(it, stack)) {
        const max = Math.min(s.maxStack(it), maxStack(it.item))
        const total = it.count + stack.count
        if (total <= max) {
          s.items[s.index] = withCount(it, total)
          stack.count = 0
          moved = true
        } else if (it.count < max) {
          stack.count -= max - it.count
          s.items[s.index] = withCount(it, max)
          moved = true
        }
      }
      return false
    })
  }
  if (stack.count > 0) {
    order((s) => {
      if (!s.items[s.index] && s.mayPlace(stack)) {
        const n = Math.min(stack.count, s.maxStack(stack))
        s.items[s.index] = withCount(stack, n)
        stack.count -= n
        moved = true
        return true
      }
      return false
    })
  }
  return moved
}

/**
 * 在界面里点一格（原版 AbstractContainerMenu 的 PICKUP），和 inventory.clickSlot 一样，多了格子的限制：
 * 放不进去的格子（熔炉的产物格）只能拿：手上有同种的东西时，左键 / 右键都是把格子里的拿到手上（放得下的部分）
 */
export function clickMenuSlot(s: MenuSlot, cursor: ItemStack | null, right: boolean): ItemStack | null {
  const it = s.items[s.index]
  if (!cursor) {
    if (!it) return null
    const k = right ? Math.ceil(it.count / 2) : it.count
    s.items[s.index] = it.count - k > 0 ? withCount(it, it.count - k) : null
    return withCount(it, k)
  }
  if (s.mayPlace(cursor)) {
    if (!it || sameItem(it, cursor)) {
      const max = Math.min(s.maxStack(cursor), maxStack(cursor.item))
      const have = it?.count ?? 0
      const n = Math.min(right ? 1 : cursor.count, max - have)
      if (n <= 0) return cursor
      s.items[s.index] = withCount(cursor, have + n)
      const left = cursor.count - n
      return left > 0 ? withCount(cursor, left) : null
    }
    // 不同种：手上的放得下才交换
    if (cursor.count <= Math.min(s.maxStack(cursor), maxStack(cursor.item))) {
      s.items[s.index] = cursor
      return it
    }
    return cursor
  }
  // 只能拿的格子：同种的拿到手上（不超过手上这种物品的上限）
  if (it && sameItem(it, cursor)) {
    const n = Math.min(it.count, maxStack(cursor.item) - cursor.count)
    if (n <= 0) return cursor
    s.items[s.index] = it.count - n > 0 ? withCount(it, it.count - n) : null
    return withCount(cursor, cursor.count + n)
  }
  return cursor
}

/**
 * 一个打开着的界面：容器的格子 + 玩家背包（原版菜单的格子顺序：容器、背包三排（背包 9..35）、物品栏（0..8））
 */
export class ContainerMenu {
  readonly slots: MenuSlot[] = []
  /** 容器部分有几格（箱子 27 / 大箱子 54 / 熔炉 3） */
  readonly size: number
  /** 熔炉的种类（熔炉 / 高炉 / 烟熏炉），箱子为 null */
  readonly cooking: CookingKind | null

  /**
   * parts：容器的各个部分（大箱子是两个箱子，上半是“右”的那个，原版 ChestBlock.combine 的 FIRST）
   */
  constructor(
    readonly kind: 'chest' | 'furnace' | 'brewing',
    parts: BlockEntity[],
    inventory: (ItemStack | null)[],
    private readonly onFurnaceInput?: (before: ItemStack | null) => void,
    /** v18：从产物格拿走了东西（不管拿了几个）：给经验 */
    private readonly onFurnaceTake?: () => void
  ) {
    this.cooking = kind === 'furnace' ? (parts[0] as FurnaceEntity).cooking : null
    if (kind === 'furnace') {
      const f = parts[0] as FurnaceEntity
      this.slots.push(
        { items: f.items, index: 0, mayPlace: anything, maxStack: vanillaMax },
        // 原版 FurnaceFuelSlot：燃料或空桶（空桶最多 1 个，给湿海绵换水桶用）
        { items: f.items, index: 1, mayPlace: (st) => isFuel(f.cooking, st.item) || st.item === 'minecraft:bucket', maxStack: (st) => (st.item === 'minecraft:bucket' ? 1 : maxStack(st.item)) },
        // 原版 FurnaceResultSlot：只能拿
        { items: f.items, index: 2, mayPlace: () => false, maxStack: vanillaMax }
      )
    } else if (kind === 'brewing') {
      // 原版 BrewingStandMenu：瓶子一格只放一个
      for (let i = 0; i < 5; i++) this.slots.push({ items: parts[0].items, index: i, mayPlace: (st) => brewingAccepts(i, st.item), maxStack: i < 3 ? () => 1 : vanillaMax })
    } else for (const p of parts) for (let i = 0; i < p.items.length; i++) this.slots.push({ items: p.items, index: i, mayPlace: p.kind === 'chest' && p.box ? (st) => !isBox(st.item) : anything, maxStack: vanillaMax })
    this.size = this.slots.length
    for (let i = 9; i < 36; i++) this.slots.push({ items: inventory, index: i, mayPlace: anything, maxStack: vanillaMax })
    for (let i = 0; i < 9; i++) this.slots.push({ items: inventory, index: i, mayPlace: anything, maxStack: vanillaMax })
  }

  /** 菜单里第 m 格对应背包的第几格（容器部分返回 -1） */
  inventoryIndex(m: number): number {
    if (m < this.size) return -1
    const k = m - this.size
    return k < 27 ? 9 + k : k - 27
  }
  /** 背包的第 i 格是菜单里的第几格 */
  menuIndexOfInventory(i: number): number {
    return i >= 9 ? this.size + (i - 9) : this.size + 27 + i
  }

  click(m: number, cursor: ItemStack | null, right: boolean): ItemStack | null {
    const before = this.kind === 'furnace' && (m === 0 || m === 2) ? this.copy(m) : null
    const r = clickMenuSlot(this.slots[m], cursor, right)
    if (m === 2) this.checkTaken(before)
    if (this.kind === 'furnace' && m === 0) this.onFurnaceInput?.(before)
    return r
  }

  private checkTaken(before: ItemStack | null): void {
    if (this.kind === 'furnace' && before && (this.copy(2)?.count ?? 0) < before.count) this.onFurnaceTake?.()
  }

  private copy(m: number): ItemStack | null {
    const s = this.slots[m]
    const it = s.items[s.index]
    return it ? { ...it } : null
  }

  /**
   * Shift + 点（原版 ChestMenu / AbstractFurnaceMenu.quickMoveStack）。原版点一次会一直挪到挪不动为止（doClick 里的循环），这里也一样
   */
  quickMove(m: number): void {
    const before = this.kind === 'furnace' ? this.copy(0) : null
    const result = m === 2 ? this.copy(2) : null
    for (let guard = 0; guard < 64; guard++) {
      const s = this.slots[m]
      const it = s.items[s.index]
      if (!it) break
      const stack = { ...it }
      const moved = this.kind === 'chest' ? this.quickChest(m, stack) : this.kind === 'brewing' ? this.quickBrewing(m, stack) : this.quickFurnace(m, stack)
      if (!moved) break
      s.items[s.index] = stack.count > 0 ? withCount(it, stack.count) : null
      if (stack.count <= 0 || this.kind === 'brewing') break
    }
    if (this.kind === 'furnace') this.onFurnaceInput?.(before)
    if (m === 2) this.checkTaken(result)
  }

  private quickChest(m: number, stack: ItemStack): boolean {
    const n = this.slots.length
    return m < this.size ? moveItemStackTo(stack, this.slots, this.size, n, true) : moveItemStackTo(stack, this.slots, 0, this.size, false)
  }

  /** 原版 BrewingStandMenu.quickMoveStack：烈焰粉先当燃料，满了才当材料；材料、瓶子的格子满了就不动 */
  private quickBrewing(m: number, stack: ItemStack): boolean {
    const [inv0, hotbar0, end] = [5, 32, 41]
    if (m < 5) return moveItemStackTo(stack, this.slots, inv0, end, true)
    if (brewingAccepts(4, stack.item) && moveItemStackTo(stack, this.slots, 4, 5, false)) return true
    if (brewingAccepts(3, stack.item)) return moveItemStackTo(stack, this.slots, 3, 4, false)
    if (brewingAccepts(0, stack.item)) return moveItemStackTo(stack, this.slots, 0, 3, false)
    return m < hotbar0 ? moveItemStackTo(stack, this.slots, hotbar0, end, false) : moveItemStackTo(stack, this.slots, inv0, hotbar0, false)
  }

  private quickFurnace(m: number, stack: ItemStack): boolean {
    const inv0 = 3
    const hotbar0 = 30
    const end = 39
    if (m === 2) return moveItemStackTo(stack, this.slots, inv0, end, true)
    if (m !== 0 && m !== 1) {
      if (this.canSmelt(stack.item)) return moveItemStackTo(stack, this.slots, 0, 1, false)
      if (isFuel(this.cooking!, stack.item)) return moveItemStackTo(stack, this.slots, 1, 2, false)
      if (m >= inv0 && m < hotbar0) return moveItemStackTo(stack, this.slots, hotbar0, end, false)
      return moveItemStackTo(stack, this.slots, inv0, hotbar0, false)
    }
    return moveItemStackTo(stack, this.slots, inv0, end, false)
  }

  /** 熔炉菜单：这种熔炉能不能烧这个（原版 AbstractFurnaceMenu.canSmelt） */
  private canSmelt(item: string): boolean {
    return !!cookingRecipe(this.cooking!, item)
  }
}

/** 是不是燃料（原版 FuelValues.isFuel：燃料表里有） */
export const isFuel = (_kind: CookingKind, item: string) => fuelTicks(item) > 0
