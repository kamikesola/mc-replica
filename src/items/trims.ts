import DATA from './smithing.json'
import { modData } from '../mod/content'
import type { ItemStack } from './items'

/**
 * 盔甲纹饰（v33，原版 1.21.4 的 ArmorTrim / TrimPattern / TrimMaterial）：样式 × 材料，记在盔甲上，只影响长相。
 *
 * 样式 18 种，材料 11 种（src/items/smithing.json，tools/vanilla/gen-smithing.py 生成）。mod 能加：
 *   data/<ns>/trim_pattern/<名字>.json、trim_material/<名字>.json，格式和原版一样
 * 材料和盔甲是同一种东西时（铁甲上镶铁）颜色换成深一点的，不然看不出来（原版 override_armor_assets）。
 * 画在盔甲上、图标上的样子见 entity/trimArt.ts。
 */

export interface Trim {
  pattern: string
  material: string
}

export interface TrimPattern {
  /** 贴图叫什么（原版 asset_id） */
  asset: string
  /** 用哪种锻造模板 */
  template: string
  name: string
}
export interface TrimMaterial {
  asset: string
  ingredient: string
  name: string
  color: string
  /** 哪种盔甲（"minecraft:iron"）上换成哪个颜色 */
  overrides: Record<string, string>
}

const PATTERN_NAMES: Record<string, string> = { bolt: '镶铆', coast: '海岸', dune: '沙丘', eye: '眼眸', flow: '涡流', host: '雇主', raiser: '牧民', rib: '肋骨', sentry: '哨兵', shaper: '塑造', silence: '幽静', snout: '猪鼻', spire: '尖塔', tide: '潮汐', vex: '恼鬼', ward: '监守', wayfinder: '向导', wild: '荒野' }
const MATERIAL_NAMES: Record<string, string> = { quartz: '石英', iron: '铁', netherite: '下界合金', redstone: '红石', copper: '铜', gold: '金', emerald: '绿宝石', diamond: '钻石', lapis: '青金石', amethyst: '紫水晶', resin: '树脂' }

interface RawPattern {
  asset_id: string
  template_item: string
  description?: unknown
}
interface RawMaterial {
  asset_name: string
  ingredient: string
  description?: unknown
  override_armor_assets?: Record<string, string>
}
const RAW = DATA as unknown as { patterns: Record<string, RawPattern>; materials: Record<string, RawMaterial> }

const ns = (id: string): string => (id.includes(':') ? id : `minecraft:${id}`)
const text = (d: unknown): { text?: string; color?: string } => (typeof d === 'string' ? { text: d } : ((d ?? {}) as { text?: string; color?: string }))
/** 原版 ResourceLocation 的顺序：先比路径，再比命名空间 */
export const byId = (a: string, b: string): number => {
  const [x, y] = [a.split(':'), b.split(':')]
  return x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0
}
function table<T>(own: Record<string, T>, dir: string, need: string[]): [string, T][] {
  const all = new Map(Object.entries(own))
  for (const [id, json] of modData(dir)) {
    const miss = need.filter((k) => typeof (json as Record<string, unknown>)?.[k] !== 'string')
    if (miss.length) console.warn(`${dir} ${id}：没写 ${miss.join('、')}`)
    else all.set(id, json as T)
  }
  return [...all].sort(([a], [b]) => byId(a, b))
}

export const TRIM_PATTERNS = new Map<string, TrimPattern>(
  table(RAW.patterns, 'trim_pattern', ['asset_id', 'template_item']).map(([id, p]) => [id, { asset: ns(p.asset_id), template: ns(p.template_item), name: text(p.description).text ?? (PATTERN_NAMES[id.replace('minecraft:', '')] ? `${PATTERN_NAMES[id.replace('minecraft:', '')]}盔甲纹饰` : id) }])
)
export const TRIM_MATERIALS = new Map<string, TrimMaterial>(
  table(RAW.materials, 'trim_material', ['asset_name', 'ingredient']).map(([id, m]) => [
    id,
    { asset: m.asset_name, ingredient: ns(m.ingredient), name: text(m.description).text ?? (MATERIAL_NAMES[id.replace('minecraft:', '')] ? `${MATERIAL_NAMES[id.replace('minecraft:', '')]}质` : id), color: /^#[0-9a-f]{6}$/i.test(text(m.description).color ?? '') ? text(m.description).color! : '#ffffff', overrides: m.override_armor_assets ?? {} }
  ])
)

/** 这种材料能镶成什么（原版 TrimMaterials.getFromIngredient） */
export const materialOf = (item: string): string | undefined => [...TRIM_MATERIALS].find(([, m]) => m.ingredient === item)?.[0]
/** 这种模板是什么样式（原版 TrimPatterns.getFromTemplate） */
export const patternOf = (item: string): string | undefined => [...TRIM_PATTERNS].find(([, p]) => p.template === item)?.[0]

export const sameTrim = (a: Trim | undefined, b: Trim | undefined): boolean => a === b || (!!a && !!b && a.pattern === b.pattern && a.material === b.material)

/** 盔甲是什么做的（原版 equipment 资源名：golden_helmet → minecraft:gold） */
export function armorAsset(item: string): string | null {
  const m = /^minecraft:(leather|chainmail|iron|golden|diamond|netherite|turtle)_(boots|leggings|chestplate|helmet)$/.exec(item)
  return m && `minecraft:${{ golden: 'gold', turtle: 'turtle_scute' }[m[1]] ?? m[1]}`
}
/** 这件盔甲上的纹饰用哪套颜色：[颜色名, 说明里的颜色, 要不要深一点] */
export function trimPalette(st: ItemStack): { asset: string; color: string; dark: boolean } | null {
  const m = st.trim && TRIM_MATERIALS.get(st.trim.material)
  if (!m) return null
  const swap = m.overrides[armorAsset(st.item) ?? '']
  return { asset: swap ?? m.asset, color: m.color, dark: !!swap }
}
/** 说明里的两行（原版 ArmorTrim.addToTooltip）：“肋骨盔甲纹饰”“金质” */
export const trimLines = (t: Trim): { text: string; color: string }[] => {
  const color = TRIM_MATERIALS.get(t.material)?.color ?? '#aaaaaa'
  return [
    { text: TRIM_PATTERNS.get(t.pattern)?.name ?? t.pattern, color },
    { text: TRIM_MATERIALS.get(t.material)?.name ?? t.material, color }
  ]
}

/** 看得懂的纹饰才留（存档里、/give 里写的） */
export function parseTrim(pattern: unknown, material: unknown): Trim | null {
  const t = { pattern: ns(String(pattern)), material: ns(String(material)) }
  return TRIM_PATTERNS.has(t.pattern) && TRIM_MATERIALS.has(t.material) ? t : null
}
