/**
 * 群系修改器（v14）：mod 往已有的群系里加地物，不用把原版的群系文件整个复制一份改。
 *
 * 原版数据包只能整个覆盖一个群系的 JSON（两个数据包都改同一个群系，后加载的赢）；NeoForge 有 biome_modifier，
 * 我们照这个思路做一个最小的版本，放在 data/<命名空间>/worldgen/biome_modifier/<名字>.json：
 *
 *   { "type": "add_features",
 *     "biomes": "#minecraft:is_overworld",        群系 id、id 的列表、"*"（所有群系），或者 #minecraft:is_overworld / is_nether / is_end
 *     "features": ["rubies:ore_ruby"],            placed_feature
 *     "step": "underground_ores" }               生成阶段（原版 GenerationStep.Decoration 的名字）
 *
 * 加在那个阶段列表的最后面。原版按所有群系的列表排出每个阶段的地物顺序（decorate.ts 的 buildFeaturesPerStep），
 * 每个群系都加在最后，原来的地物的顺序和下标不变——所以装了 mod 以后原版矿石、树的位置一点都不变，只是多了 mod 的地物。
 *
 * 群系标签没有读进来（原版的 tags/worldgen/biome），is_overworld / is_nether / is_end 按维度判断：
 * 正在生成的 noise_settings 名字里有 nether 的是下界、有 end 的是末地，其余（主世界、放大化、巨型群系……）是主世界。
 */
export interface BiomeModifier {
  type: string
  biomes: string | string[]
  features: string | string[]
  step: string
}

/** 原版 GenerationStep.Decoration 的顺序 */
export const DECORATION_STEPS = [
  'raw_generation',
  'lakes',
  'local_modifications',
  'underground_structures',
  'surface_structures',
  'strongholds',
  'underground_ores',
  'underground_decoration',
  'fluid_springs',
  'vegetal_decoration',
  'top_layer_modification'
]

const ns = (id: string) => (id.includes(':') ? id : `minecraft:${id}`)

/** 群系选择器对不对得上这个群系 */
export function biomeMatches(sel: string | string[], biome: string, settingsId: string): boolean {
  if (Array.isArray(sel)) return sel.some((s) => biomeMatches(s, biome, settingsId))
  if (sel === '*') return true
  const nether = /nether/.test(settingsId)
  const end = /end/.test(settingsId)
  if (sel === '#minecraft:is_overworld') return !nether && !end
  if (sel === '#minecraft:is_nether') return nether
  if (sel === '#minecraft:is_end') return end
  return ns(sel) === ns(biome)
}

/** 一个群系的地物列表（每个阶段一个列表）加上修改器以后的样子；不改原来的数组 */
export function applyBiomeModifiers(biome: string, lists: string[][], modifiers: BiomeModifier[], settingsId: string): string[][] {
  let out = lists
  for (const m of modifiers) {
    if (m.type.replace(/^[a-z0-9_.-]+:/, '') !== 'add_features') throw new Error(`不认识的群系修改器：${m.type}`)
    if (!biomeMatches(m.biomes, biome, settingsId)) continue
    const step = DECORATION_STEPS.indexOf(m.step)
    if (step < 0) throw new Error(`不认识的生成阶段：${m.step}`)
    if (out === lists) out = lists.map((l) => [...l])
    while (out.length <= step) out.push([])
    for (const f of (Array.isArray(m.features) ? m.features : [m.features]).map(ns)) if (!out[step].includes(f)) out[step].push(f)
  }
  return out
}
