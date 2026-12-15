import SMELTING from './smelting.json'

/**
 * 烧炼配方和燃料（v10.3），数据由 tools/vanilla/gen-items.py 从原版 jar 生成（smelting.json）：
 *
 *   recipes   data/minecraft/recipe/ 里 type 是 smelting（熔炉）/ blasting（高炉）/ smoking（烟熏炉）的配方，
 *             原料的物品标签展开成物品名
 *   fuels     燃料表：原版 1.21.4 写在代码里（FuelValues.vanillaBurnTimes），tools/vanilla/FuelDump.java 调原版服务端的代码导出
 *
 * 营火（campfire_cooking）不是方块实体菜单，这一版不做。
 */
export type CookingKind = 'smelting' | 'blasting' | 'smoking'

export interface CookingRecipe {
  id: string
  /** 产物 */
  result: string
  count: number
  /** 烧一个要多少 tick（配方的 cookingtime：熔炉默认 200，高炉 / 烟熏炉 100） */
  time: number
  /** 经验（这一版没有经验，先记着） */
  experience: number
}

interface SmeltingData {
  /** 种类 → [配方 id, 原料物品们, 产物, 个数, tick, 经验][]，按配方 id 排好 */
  recipes: Record<CookingKind, [string, string[], string, number, number, number][]>
  /** [物品, tick][] */
  fuels: [string, number][]
}

const DATA = SMELTING as unknown as SmeltingData

/** 原料 → 配方。原版按配方 id 的顺序找第一个对得上的（RecipeManager），这里建表时同一个原料只留第一个 */
const BY_INPUT = {} as Record<CookingKind, Map<string, CookingRecipe>>
for (const kind of ['smelting', 'blasting', 'smoking'] as CookingKind[]) {
  const m = new Map<string, CookingRecipe>()
  for (const [id, inputs, result, count, time, experience] of DATA.recipes[kind] ?? [])
    for (const item of inputs) if (!m.has(item)) m.set(item, { id, result, count, time, experience })
  BY_INPUT[kind] = m
}

const FUELS = new Map(DATA.fuels)

/** 这种炉子能把 item 烧成什么；不能烧返回 null */
export function cookingRecipe(kind: CookingKind, item: string): CookingRecipe | null {
  return BY_INPUT[kind].get(item) ?? null
}

/** 燃料能烧多少 tick（熔炉的值；高炉、烟熏炉减半见 containers.burnDuration）；不是燃料返回 0 */
export function fuelTicks(item: string): number {
  return FUELS.get(item) ?? 0
}

/** 统计（测试、F3 用） */
export const smeltingStats = () => ({
  smelting: DATA.recipes.smelting?.length ?? 0,
  blasting: DATA.recipes.blasting?.length ?? 0,
  smoking: DATA.recipes.smoking?.length ?? 0,
  fuels: DATA.fuels.length
})
