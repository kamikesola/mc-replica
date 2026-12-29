import { BLOCK_BY_NAME, BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import ITEM_LIST from './itemList.json'
import { modItems, modName, splitId } from '../mod/content'
import { potionName } from './potions'

/**
 * 物品（v10）。原版的物品和方块是两套东西：
 *   方块在世界里（状态、碰撞箱、模型），物品在背包里（名字、能叠多少个、图标）
 * 大部分方块有一个同名的物品（石头 → 石头），也有不同名的（红石粉放下去是红石线，小麦种子放下去是小麦）；
 * 很多物品放不下去（木棍、钻石、生肉……）。
 *
 * 物品就用原版的名字（"minecraft:stone"）表示，背包里一格是 { item, count }。
 */

export interface ItemStack {
  item: string
  count: number
  /** 用掉了多少耐久（v10.1，只有工具这类有耐久的物品才有；0 或没有 = 全新） */
  damage?: number
  /** v19：附魔：id → 等级（"minecraft:sharpness": 5）。附魔书上的是“存着的”，拿在手上没用 */
  ench?: Record<string, number>
  /** v19：铁砧改的名字 */
  name?: string
  /** v19：在铁砧上加工过几次的代价（原版 repair_cost：每次 × 2 + 1） */
  repairCost?: number
  /** v26：瓶子里、药箭上是哪种药水（"minecraft:swiftness"）；瓶子没写就是水 */
  potion?: string
  /** v31：弩里上好的箭（药箭还记着是哪种） */
  charged?: { item: string; potion?: string }
  /** v33：盔甲上的纹饰（items/trims.ts） */
  trim?: { pattern: string; material: string }
  /** v36：潜影盒里装着什么（27 格）；空的没有这一项 */
  contents?: (ItemStack | null)[]
  /** v36：烟花火箭几级（1..3），没写是 1 */
  flight?: number
  /** v40：皮甲染成什么颜色（0xRRGGBB） */
  dye?: number
  /** v40：迷之炖菜吃下去有什么效果：[效果, 多少 tick] */
  stew?: [string, number]
}

/** 原版全部物品 → 最大堆叠数（tools/vanilla/gen-items.py，来自数据报告） */
export const MAX_STACK = new Map<string, number>((ITEM_LIST as [string, number][]).map(([n, m]) => [n, m]))
// v14：mod 的物品（方块物品 + mod.json 里的 items），接在原版后面
for (const it of modItems()) {
  if (MAX_STACK.has(it.id)) throw new Error(`物品 ${it.id} 注册了两次`)
  MAX_STACK.set(it.id, it.maxStack)
}

export const isItem = (name: string) => MAX_STACK.has(name)
export const maxStack = (item: string) => MAX_STACK.get(item) ?? 64

/** 名字不一样的“物品 → 方块”（原版 Items 里 new BlockItem(Blocks.XXX) 名字对不上的那些） */
const PLACES: Record<string, string> = {
  redstone: 'redstone_wire',
  string: 'tripwire',
  wheat_seeds: 'wheat',
  carrot: 'carrots',
  potato: 'potatoes',
  beetroot_seeds: 'beetroots',
  melon_seeds: 'melon_stem',
  pumpkin_seeds: 'pumpkin_stem',
  sweet_berries: 'sweet_berry_bush',
  glow_berries: 'cave_vines',
  cocoa_beans: 'cocoa',
  torchflower_seeds: 'torchflower_crop',
  pitcher_pod: 'pitcher_crop',
  powder_snow_bucket: 'powder_snow'
}
/** 反过来：方块 → 拿到的物品（原版 getCloneItemStack：贴墙的火把是火把，红石线是红石粉……） */
const PICKS: Record<string, string> = Object.fromEntries(Object.entries(PLACES).map(([i, b]) => [b, i]))
Object.assign(PICKS, {
  wall_torch: 'torch',
  soul_wall_torch: 'soul_torch',
  redstone_wall_torch: 'redstone_torch',
  water: 'water_bucket',
  lava: 'lava_bucket',
  piston_head: 'piston',
  tall_seagrass: 'seagrass',
  kelp_plant: 'kelp',
  cave_vines_plant: 'glow_berries',
  weeping_vines_plant: 'weeping_vines',
  twisting_vines_plant: 'twisting_vines',
  big_dripleaf_stem: 'big_dripleaf',
  bamboo_sapling: 'bamboo',
  attached_melon_stem: 'melon_seeds',
  attached_pumpkin_stem: 'pumpkin_seeds'
})

/** 物品放下去是哪个方块（默认状态）；放不下去的返回 undefined */
export function blockOfItem(item: string): number | undefined {
  const [ns, short] = splitId(item)
  // v14：mod 的方块物品就是同名的方块
  if (ns !== 'minecraft') return isItem(item) ? BLOCK_BY_NAME[item] : undefined
  return BLOCK_BY_NAME[`minecraft:${PLACES[short] ?? short}`]
}

/** 方块（状态）对应的物品（创造模式的“选方块”）；没有返回 undefined */
export function itemOfBlock(s: number): string | undefined {
  const full = NAME_BY_BLOCK[BLOCK_OF[s]]
  if (!full) return undefined
  const [ns, name] = splitId(full)
  if (ns !== 'minecraft') return isItem(full) ? full : undefined
  const short = PICKS[name] ?? name.replace(/_wall_(sign|hanging_sign|banner|skull|head|fan)$/, '_$1').replace(/_coral_wall_fan$/, '_coral_fan')
  const id = `minecraft:${short}`
  return isItem(id) ? id : undefined
}

/** 一组东西显示的名字（v19：铁砧改过名字的用改的；v26：药水看里面是什么） */
export const stackName = (st: ItemStack): string => st.name ?? potionName(st) ?? itemName(st.item)

/** 显示用的名字：原版的英文名（"oak_planks" → "Oak Planks"），没有翻译文件 */
export function itemName(item: string): string {
  // v14：mod 写了名字就用它的
  const named = modName(item)
  if (named) return named
  return splitId(item)[1]
    .split('_')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ')
}
