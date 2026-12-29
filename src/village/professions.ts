/**
 * 村民的职业和“哪里人”（v40，原版 VillagerProfession、VillagerType、VillagerData）。
 *
 * 职业看工作方块：没工作的大村民找到一个没人用的工作方块，走过去，就成了那一行；方块没了就失业（没做过买卖的话）。
 * 哪里人看出生的地方是什么群系，只管穿什么。
 */

export const VILLAGER_TYPES = ['desert', 'jungle', 'plains', 'savanna', 'snow', 'swamp', 'taiga'] as const
export type VillagerType = (typeof VILLAGER_TYPES)[number]

const BIOMES: [VillagerType, string][] = [
  ['desert', 'badlands desert eroded_badlands wooded_badlands'],
  ['jungle', 'bamboo_jungle jungle sparse_jungle'],
  ['savanna', 'savanna_plateau savanna windswept_savanna'],
  ['snow', 'deep_frozen_ocean frozen_ocean frozen_river ice_spikes snowy_beach snowy_taiga snowy_plains grove snowy_slopes frozen_peaks jagged_peaks'],
  ['swamp', 'swamp mangrove_swamp'],
  ['taiga', 'old_growth_spruce_taiga old_growth_pine_taiga windswept_gravelly_hills windswept_hills taiga windswept_forest']
]
const BY_BIOME = new Map(BIOMES.flatMap(([t, l]) => l.split(' ').map((b) => [`minecraft:${b}` as string, t] as const)))
/** 这个群系的人是哪里人（没列的都是平原人） */
export const typeOfBiome = (biome: string | null | undefined): VillagerType => BY_BIOME.get(biome ?? '') ?? 'plains'

export interface Profession {
  id: string
  /** 中文名 */
  name: string
  /** 工作方块；null 是没有（失业、傻子） */
  station: RegExp | null
  /** 除了食物还捡什么；还会去照看什么（农民的耕地） */
  wants?: string[]
  second?: string
  /** 围裙的颜色（mod 的职业） */
  color?: number
}

const P = (id: string, name: string, station: string | null, extra: Partial<Profession> = {}): [string, Profession] => [`minecraft:${id}` as string, { id: `minecraft:${id}`, name, station: station ? new RegExp(`^minecraft:(${station})$`) : null, ...extra }]

export const NONE = 'minecraft:none'
export const NITWIT = 'minecraft:nitwit'
export const FARMER = 'minecraft:farmer'

/** 15 种（顺序就是原版注册的顺序）；mod 的接在后面 */
export const PROFESSIONS = new Map<string, Profession>([
  P('none', '村民', null),
  P('armorer', '盔甲匠', 'blast_furnace'),
  P('butcher', '屠夫', 'smoker'),
  P('cartographer', '制图师', 'cartography_table'),
  P('cleric', '牧师', 'brewing_stand'),
  P('farmer', '农民', 'composter', { wants: ['minecraft:wheat', 'minecraft:wheat_seeds', 'minecraft:beetroot_seeds', 'minecraft:bone_meal'], second: 'minecraft:farmland' }),
  P('fisherman', '渔夫', 'barrel'),
  P('fletcher', '制箭师', 'fletching_table'),
  P('leatherworker', '皮匠', '(water_|lava_|powder_snow_)?cauldron'),
  P('librarian', '图书管理员', 'lectern'),
  P('mason', '石匠', 'stonecutter'),
  P('nitwit', '傻子', null),
  P('shepherd', '牧羊人', 'loom'),
  P('toolsmith', '工具匠', 'smithing_table'),
  P('weaponsmith', '武器匠', 'grindstone')
])
export const professionOf = (id: string | undefined): Profession => PROFESSIONS.get(id ?? NONE) ?? PROFESSIONS.get(NONE)!
/** mod 加一种职业：工作方块不能和别的撞 */
export function addProfession(p: { id: string; name: string; station: string; color?: number }): void {
  if (PROFESSIONS.has(p.id)) throw new Error(`职业 ${p.id} 已经有了`)
  if (professionAt(p.station)) throw new Error(`${p.station} 已经是别的职业的工作方块了`)
  PROFESSIONS.set(p.id, { id: p.id, name: p.name, station: new RegExp(`^${p.station.replace(/[^\w:]/g, '\\$&')}$`), color: p.color })
}
/** 这个方块是谁的工作方块 */
export function professionAt(block: string): string | null {
  for (const p of PROFESSIONS.values()) if (p.station?.test(block)) return p.id
  return null
}

// ---------------------------------------------------------------- 等级

export const LEVEL_NAMES = ['新手', '学徒', '老手', '专家', '大师']
/** 到每一级一共要多少经验 */
const XP = [0, 10, 70, 150, 250]
export const levelFloor = (level: number): number => (level >= 1 && level < 5 ? XP[level - 1] : 0)
export const levelCeil = (level: number): number => (level >= 1 && level < 5 ? XP[level] : 0)
export const canLevelUp = (level: number, xp: number): boolean => level >= 1 && level < 5 && xp >= levelCeil(level)
