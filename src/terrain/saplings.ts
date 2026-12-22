import { parseState as toState, fullStateName, NAME_BY_STATE, FLUIDS, FluidKind, BlockType, BLOCK_OF, stateOf, withState, propOf } from './blocks'
import { inTag } from './worldgen/feature/tags'
import { treeFeature } from './worldgen/feature/tree'
import type { WorldGenLevel } from './worldgen/feature/core'
import type { FeaturePlacer } from './worldgen/feature/placement'
import type { RandomSource } from './worldgen/random/RandomSource'

/**
 * 树苗长成树（v17，原版 SaplingBlock + TreeGrower）。
 *
 * 长树用的就是区块生成时的那套树（worldgen/feature/tree.ts），同一个随机数长出来和原版逐格相同。
 * 树的参数（高多少、树叶什么形状）原版写在数据包的 configured_feature 里；游戏在主线程里长树，公开版又没有原版数据包，
 * 所以树苗会用到的这十几种手抄在下面（tests/growth.test.ts 里和原版数据包比对过）。
 */
type Json = Record<string, unknown>
const uniform = (min: number, max: number) => ({ type: 'uniform', min_inclusive: min, max_inclusive: max })
const PODZOL = [{ type: 'alter_ground', provider: { type: 'simple_state_provider', state: { Name: 'minecraft:podzol', Properties: { snowy: 'false' } } } }]

/** wood 木头种类；trunk [类型, 基础高度, 随机 a, 随机 b]；size [limit, lower, upper] */
function tree(wood: string, trunk: [string, number, number, number], foliage: Json, size: [number, number, number], more: { trunk?: Json; size?: Json; decorators?: Json[]; vines?: boolean } = {}): Json {
  const provider = (Name: string, Properties?: Json) => ({ type: 'simple_state_provider', state: Properties ? { Name, Properties } : { Name } })
  return {
    decorators: more.decorators ?? [],
    dirt_provider: provider('minecraft:dirt'),
    foliage_placer: { offset: 0, ...foliage, type: `${foliage.type}_foliage_placer` },
    foliage_provider: provider(`minecraft:${wood}_leaves`, { distance: '7', persistent: 'false', waterlogged: 'false' }),
    force_dirt: false,
    ignore_vines: more.vines ?? true,
    minimum_size: { type: 'two_layers_feature_size', limit: size[0], lower_size: size[1], upper_size: size[2], ...more.size },
    trunk_placer: { type: `${trunk[0]}_trunk_placer`, base_height: trunk[1], height_rand_a: trunk[2], height_rand_b: trunk[3], ...more.trunk },
    trunk_provider: provider(`minecraft:${wood}_log`, { axis: 'y' })
  }
}

const BLOB = { type: 'blob', height: 3, radius: 2 }
const OAK = tree('oak', ['straight', 4, 2, 0], BLOB, [1, 0, 1])
const FANCY_OAK = tree('oak', ['fancy', 3, 11, 0], { type: 'fancy', height: 4, offset: 4, radius: 2 }, [0, 0, 0], { size: { min_clipped_height: 4 } })
const BIRCH = tree('birch', ['straight', 5, 2, 0], BLOB, [1, 0, 1])
const CHERRY = tree(
  'cherry',
  ['cherry', 7, 1, 0],
  { type: 'cherry', height: 5, radius: 4, corner_hole_chance: 0.25, hanging_leaves_chance: 0.16666667, hanging_leaves_extension_chance: 0.33333334, wide_bottom_layer_hole_chance: 0.25 },
  [1, 0, 2],
  {
    trunk: {
      branch_count: { type: 'weighted_list', distribution: [1, 2, 3].map((data) => ({ data, weight: 1 })) },
      branch_end_offset_from_top: uniform(-1, 0),
      branch_horizontal_length: uniform(2, 4),
      branch_start_offset_from_top: { min_inclusive: -4, max_inclusive: -3 }
    }
  }
)
/** 附近有花时长的树：5% 带蜂巢 */
const bees = (t: Json): Json => ({ ...t, decorators: [{ type: 'beehive', probability: 0.05 }] })
const megaSpruce = (min: number, max: number) => tree('spruce', ['giant', 13, 2, 14], { type: 'mega_pine', radius: 0, crown_height: uniform(min, max) }, [1, 1, 2], { decorators: PODZOL, vines: false })
const darkOak = (wood: string) =>
  tree(wood, ['dark_oak', 6, 2, 1], { type: 'dark_oak', radius: 0 }, [1, 0, 2], { size: { type: 'three_layers_feature_size', middle_size: 1, upper_limit: 1 } })

/** 原版 configured_feature 的名字 → 参数 */
export const TREES: Record<string, Json> = {
  oak: OAK,
  fancy_oak: FANCY_OAK,
  oak_bees_005: bees(OAK),
  fancy_oak_bees_005: bees(FANCY_OAK),
  birch: BIRCH,
  birch_bees_005: bees(BIRCH),
  spruce: tree('spruce', ['straight', 5, 2, 1], { type: 'spruce', offset: uniform(0, 2), radius: uniform(2, 3), trunk_height: uniform(1, 2) }, [2, 0, 2]),
  mega_spruce: megaSpruce(13, 17),
  mega_pine: megaSpruce(3, 7),
  jungle_tree_no_vine: tree('jungle', ['straight', 4, 8, 0], BLOB, [1, 0, 1]),
  mega_jungle_tree: tree('jungle', ['mega_jungle', 10, 2, 19], { type: 'jungle', height: 2, radius: 2 }, [1, 1, 2], { decorators: [{ type: 'trunk_vine' }, { type: 'leave_vine', probability: 0.25 }], vines: false }),
  acacia: tree('acacia', ['forking', 5, 2, 2], { type: 'acacia', radius: 2 }, [1, 0, 2]),
  cherry: CHERRY,
  cherry_bees_005: bees(CHERRY),
  dark_oak: darkOak('dark_oak'),
  pale_oak_bonemeal: darkOak('pale_oak')
}

/** 原版 TreeGrower：mega 是 2×2 棵一起长的大树，secondary 是按 chance 的概率换成的另一种，flowers 是附近有花时的 */
interface Grower {
  chance?: number
  mega?: string
  secondaryMega?: string
  tree?: string
  secondaryTree?: string
  flowers?: string
  secondaryFlowers?: string
}
const GROWERS: Record<string, Grower> = {
  oak_sapling: { chance: 0.1, tree: 'oak', secondaryTree: 'fancy_oak', flowers: 'oak_bees_005', secondaryFlowers: 'fancy_oak_bees_005' },
  spruce_sapling: { chance: 0.5, mega: 'mega_spruce', secondaryMega: 'mega_pine', tree: 'spruce' },
  birch_sapling: { tree: 'birch', flowers: 'birch_bees_005' },
  jungle_sapling: { mega: 'mega_jungle_tree', tree: 'jungle_tree_no_vine' },
  acacia_sapling: { tree: 'acacia' },
  cherry_sapling: { tree: 'cherry', flowers: 'cherry_bees_005' },
  dark_oak_sapling: { mega: 'dark_oak' },
  pale_oak_sapling: { mega: 'pale_oak_bonemeal' }
}
export const isGrowingSapling = (name: string) => name in GROWERS

const placers = new Map<string, FeaturePlacer>()
const placer = (id: string) => {
  let p = placers.get(id)
  if (!p) placers.set(id, (p = treeFeature(TREES[id])))
  return p
}

export interface TreeWorld {
  readonly minY: number
  readonly height: number
  get(x: number, y: number, z: number): number | null
}

/**
 * 原版 SaplingBlock.advanceTree：第一次只是 stage 0 → 1，第二次才长成树。返回要写的格子（长不了返回空的）。
 * 先写在一张临时的表里：地方不够、长到没加载的区块里去，就整个作废，世界不动
 */
export function advanceTree(w: TreeWorld, r: RandomSource, x: number, y: number, z: number, s: number): [number, number, number, number][] {
  if (propOf(s, 'stage') === '0') return [[x, y, z, withState(s, { stage: 1 })]]
  const name = NAME_BY_STATE[s].slice(10)
  const g = GROWERS[name]
  if (!g) return []
  const chance = Math.fround(g.chance ?? 0)

  // 2×2 的大树
  if (g.mega) {
    const mega = g.secondaryMega && r.nextFloat() < chance ? g.secondaryMega : g.mega
    const same = (x: number, z: number) => {
      const b = w.get(x, y, z)
      return b !== null && BLOCK_OF[b] === BLOCK_OF[s]
    }
    for (const i of [0, -1])
      for (const j of [0, -1]) {
        if (!(same(x + i, z + j) && same(x + i + 1, z + j) && same(x + i, z + j + 1) && same(x + i + 1, z + j + 1))) continue
        const clear: [number, number, number, number][] = [0, 1].flatMap((a) => [0, 1].map((b): [number, number, number, number] => [x + i + a, y, z + j + b, BlockType.air]))
        return grow(w, r, mega, x + i, y, z + j, clear) // 原版第一个凑得齐的 2×2 就定了，长不出来也不再试小树
      }
  }
  // 小树
  let id: string | undefined
  if (r.nextFloat() < chance) id = (hasFlowers(w, x, y, z) && g.secondaryFlowers) || g.secondaryTree
  id ??= (g.flowers && hasFlowers(w, x, y, z) ? g.flowers : undefined) ?? g.tree
  if (!id) return []
  // 树苗的位置先换成它里面的流体（没有就是空气）
  return grow(w, r, id, x, y, z, [[x, y, z, FLUIDS[s].kind === FluidKind.water ? BlockType.water : BlockType.air]])
}

/** 原版 TreeGrower.hasFlowers：5×3×5 的范围里有没有花 */
function hasFlowers(w: TreeWorld, x: number, y: number, z: number): boolean {
  for (let dy = -1; dy <= 1; dy++)
    for (let dz = -2; dz <= 2; dz++)
      for (let dx = -2; dx <= 2; dx++) {
        const b = w.get(x + dx, y + dy, z + dz)
        if (b !== null && inTag(NAME_BY_STATE[b], 'minecraft:flowers')) return true
      }
  return false
}

function grow(w: TreeWorld, r: RandomSource, id: string, x: number, y: number, z: number, clear: [number, number, number, number][]): [number, number, number, number][] {
  const out = new Map<string, [number, number, number, number]>()
  const put = (x: number, y: number, z: number, s: number) => void out.set(`${x},${y},${z}`, [x, y, z, s])
  for (const c of clear) put(...c)
  let unloaded = false
  const at = (x: number, y: number, z: number): number => {
    const o = out.get(`${x},${y},${z}`)
    if (o) return o[3]
    const b = w.get(x, y, z)
    if (b === null) unloaded = true
    return b ?? BlockType.bedrock
  }
  const level = {
    minY: w.minY,
    height: w.height,
    getBlock: (x: number, y: number, z: number) => NAME_BY_STATE[at(x, y, z)],
    getState: (x: number, y: number, z: number) => fullStateName(at(x, y, z)),
    setBlock: (x: number, y: number, z: number, state: string) => {
      if (y < w.minY || y >= w.minY + w.height) return false
      if (w.get(x, y, z) === null) unloaded = true
      put(x, y, z, toState(state) ?? stateOf(BlockType.air))
      return true
    },
    canWrite: () => true
  } as unknown as WorldGenLevel
  if (!placer(id)(level, r, x, y, z) || unloaded) return []
  return [...out.values()].filter(([x, y, z, s]) => w.get(x, y, z) !== s)
}
