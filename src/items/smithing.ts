import DATA from './smithing.json'
import { modData } from '../mod/content'
import { withCount } from './inventory'
import { isItem, type ItemStack } from './items'
import { ITEM_TAGS } from './recipes'
import { maxDamage } from './tools'
import { byId, materialOf, patternOf, sameTrim } from './trims'

/**
 * 锻造台（v33，原版 1.21.4 的 SmithingTransformRecipe / SmithingTrimRecipe）。纯计算，格子怎么点在 station.ts。
 *
 * 三样东西：锻造模板、底子、材料。两种配方：
 *   升级（smithing_transform）  换成另一种物品，附魔、名字、耐久、纹饰都留着。钻石装备 → 下界合金装备
 *   纹饰（smithing_trim）       底子还是它，记上“样式 × 材料”。已经是一样的纹饰就不行
 * 每次各用掉一个。模板、材料可以不写（mod），那一格就得空着。
 * mod 的配方和原版的格式一样：data/<ns>/recipe/*.json，type 写 minecraft:smithing_transform / smithing_trim。
 */

type RawIngredient = string | string[]
interface RawSmithing {
  type: string
  template?: RawIngredient
  base?: RawIngredient
  addition?: RawIngredient
  result?: { id: string; count?: number }
}
/** null = 这一格得空着 */
type Slot = Set<string> | null
interface SmithingRecipe {
  id: string
  trim: boolean
  slots: [Slot, Slot, Slot]
  result?: { item: string; count: number }
}

export const smithingRecipes: SmithingRecipe[] = (() => {
  const all = new Map(Object.entries(DATA.recipes as unknown as Record<string, RawSmithing>))
  for (const [id, json] of modData('recipe')) {
    const r = json as RawSmithing
    // 换掉原版同名的配方，哪怕换成了别的种类
    if (/^(minecraft:)?smithing_(transform|trim)$/.test(r.type ?? '')) all.set(id, r)
    else all.delete(id)
  }
  const slot = (x: RawIngredient | undefined): Slot => (x === undefined ? null : new Set((Array.isArray(x) ? x : [x]).flatMap((v) => (v.startsWith('#') ? (ITEM_TAGS[v.slice(1)] ?? []) : [v]))))
  const out: SmithingRecipe[] = []
  for (const [id, r] of [...all].sort(([a], [b]) => byId(a, b))) {
    const trim = r.type.endsWith('trim')
    if (!trim && !isItem(r.result?.id ?? '')) {
      console.warn(`锻造配方 ${id}：没有 ${r.result?.id ?? 'result'} 这种物品`)
      continue
    }
    out.push({ id, trim, slots: [slot(r.template), slot(r.base), slot(r.addition)], ...(!trim && { result: { item: r.result!.id, count: r.result!.count ?? 1 } }) })
  }
  return out
})()

/** 三个格子各收什么（原版 RecipePropertySet）：有配方用得上的才放得进去 */
const ACCEPTS = [0, 1, 2].map((i) => new Set(smithingRecipes.flatMap((r) => [...(r.slots[i] ?? [])])))
export const smithingAccepts = (slot: number, item: string): boolean => ACCEPTS[slot].has(item)

/** 摆上这三样能做出什么；对不上配方、或者已经是一样的纹饰，返回 null */
export function smithingResult(template: ItemStack | null, base: ItemStack | null, addition: ItemStack | null): ItemStack | null {
  const put = [template, base, addition]
  const r = smithingRecipes.find((x) => x.slots.every((s, i) => (s ? !!put[i] && s.has(put[i].item) : !put[i])))
  if (!r) return null
  if (!r.trim) {
    const out: ItemStack = { ...(base ? withCount(base, 1) : {}), ...r.result! }
    if (out.damage) out.damage = Math.min(out.damage, maxDamage(out.item)) // 换成了更不耐用的（mod 的配方才会）
    if (!out.damage) delete out.damage
    return out
  }
  const material = addition && materialOf(addition.item)
  const pattern = template && patternOf(template.item)
  if (!base || !material || !pattern) return null
  const trim = { pattern, material }
  return sameTrim(base.trim, trim) ? null : { ...withCount(base, 1), trim }
}
