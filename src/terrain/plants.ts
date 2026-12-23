import { COLLISION, COLLISION_SHAPES, FLUIDS, FluidKind, NAME_BY_STATE, parseState, propOf, STATE_COUNT, STURDY } from './blocks'
import FORCE_SOLID from './forceSolid.json'
import STATE_DEFS from './stateDefs.json'
import SUPPORT_RUNS from './support.json'
import { canSurvive, isAir, type WorldGenLevel } from './worldgen/feature/core'
import { inTag } from './worldgen/feature/tags'

/**
 * 植物能不能待在这儿（v17，原版 BlockBehaviour.canSurvive）：花草要泥土，作物要耕地，甘蔗要挨着水，仙人掌四周不能有东西……
 *
 * 地物生成时已经有一份（worldgen/feature/core.ts 的 canSurvive，按方块名），这里接着用它，补上地物里没有的：
 * 作物（还要亮度 ≥ 8）、下界疣、可可果、地毯、雪层，以及蘑菇真正的亮度判断（生成时还没有光照）。
 *
 * v23：火把、红石线、中继器、压力板、铁轨、拉杆、按钮也在这里：脚下（或者贴着的那面墙）没了就掉。
 *
 * 用在两个地方：放的时候（placement：放不了就不放）、旁边变了的时候（updateShape：待不住就掉下来）。
 */
export interface SurviveWorld {
  get(x: number, y: number, z: number): number | null
  /** 天空光、方块光；没点亮、不知道时是 null 或者不给，当成够亮 */
  light?(x: number, y: number, z: number): { sky: number; block: number } | null
}

const CROPS = /^(wheat|carrots|potatoes|beetroots|torchflower_crop|pitcher_crop)$/
const STEMS = /^(attached_)?(melon|pumpkin)_stem$/
const CARPET = /_carpet$/
const PLANTS =
  /^(short_grass|fern|tall_grass|large_fern|dead_bush|dandelion|torchflower|poppy|blue_orchid|allium|azure_bluet|.+_tulip|oxeye_daisy|cornflower|wither_rose|lily_of_the_valley|(open|closed)_eyeblossom|sunflower|lilac|rose_bush|peony|pitcher_plant|pink_petals|.+_sapling|mangrove_propagule|azalea|flowering_azalea|sweet_berry_bush|brown_mushroom|red_mushroom|(crimson|warped)_(fungus|roots)|nether_sprouts|nether_wart|cocoa|sugar_cane|cactus|bamboo|bamboo_sapling|lily_pad|snow)$/

/** 要靠着东西的零件（v23） */
const ATTACHED = /^((soul_|redstone_)?(wall_)?torch|redstone_wire|repeater|comparator|.+_pressure_plate|((powered|detector|activator)_)?rail|ladder|lever|.+_button)$/

/**
 * 顶面托不托得住小东西（v23，从原版导出，support.json）：1 正中间托得住（火把：栅栏、墙顶上也行），2 四边托得住（中继器、压力板、铁轨）。
 * 文件里按原版的状态顺序，连着一样的合在一起
 */
const SUPPORT = new Uint8Array(STATE_COUNT)
for (const [name, runs] of Object.entries(SUPPORT_RUNS as unknown as Record<string, [number, number][]>)) {
  const defs = (STATE_DEFS as unknown as Record<string, { props: [string, string[]][] }>)[`minecraft:${name}`]
  let list = ['']
  for (const [k, values] of defs?.props ?? []) list = list.flatMap((t) => values.map((v) => `${t},${k}=${v}`))
  const states = list.map((t) => parseState(t ? `minecraft:${name}[${t.slice(1)}]` : `minecraft:${name}`))
  let i = 0
  for (const [bits, n] of runs) for (let j = 0; j < n; j++, i++) if (states[i] !== undefined) SUPPORT[states[i]!] = bits
}

const short = (s: number) => (NAME_BY_STATE[s] ?? '').replace('minecraft:', '')

/** 状态 → 要不要检查“待不待得住” */
export const NEEDS_SUPPORT = new Uint8Array(STATE_COUNT)
for (let s = 0; s < STATE_COUNT; s++) {
  const n = short(s)
  if (!(PLANTS.test(n) || CROPS.test(n) || STEMS.test(n) || CARPET.test(n) || ATTACHED.test(n))) continue
  // 两格高的：上半只看下半在不在（placement.updateShape 管）；挂着的红树胎生苗长在树叶下面，不查
  if (propOf(s, 'half') === 'upper' || propOf(s, 'hanging') === 'true') continue
  NEEDS_SUPPORT[s] = 1
}

/** 原版写明了算不算实心的（v21，从原版导出）：告示牌、压力板、灯笼……算，杜鹃花丛、梯子、末地烛、雪层……不算；脚手架的碰撞箱是活的，也不算 */
const FORCED = new Map<string, boolean>([...FORCE_SOLID.on.map((n) => [`minecraft:${n}`, true] as const), ...[...FORCE_SOLID.off, 'scaffolding'].map((n) => [`minecraft:${n}`, false] as const)])

/** 原版 BlockState.isSolid（calculateSolid）：写明了的照写的；其他的看碰撞箱，外框的平均边长 ≥ 0.7291666 或者高 ≥ 1。作物、地毯不算，台阶、栅栏算 */
export function isSolidBlock(s: number): boolean {
  const forced = FORCED.get(NAME_BY_STATE[s])
  if (forced !== undefined) return forced
  const a = COLLISION_SHAPES[COLLISION[s]]
  if (!a.length) return false
  const lo = [1, 1, 1]
  const hi = [0, 0, 0]
  for (let i = 0; i < a.length; i += 6)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], a[i + k])
      hi[k] = Math.max(hi[k], a[i + 3 + k])
    }
  const [w, h, d] = hi.map((v, k) => v - lo[k])
  return (w + h + d) / 3 >= 0.7291666666666666 || h >= 1
}

/** 原版 getRawBrightness(pos, 0)：不管现在是不是夜里 */
const brightness = (w: SurviveWorld, x: number, y: number, z: number) => {
  const l = w.light?.(x, y, z)
  return l ? Math.max(l.sky, l.block) : 15
}

const SIDE: Record<string, [number, number]> = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }

/** 零件待不待得住（v23） */
/** 坡的高的那一头 */
const SLOPE: Record<string, [number, number] | undefined> = { ascending_east: [1, 0], ascending_west: [-1, 0], ascending_north: [0, -1], ascending_south: [0, 1] }

function attached(n: string, s: number, under: number, at: (x: number, y: number, z: number) => number | null, x: number, y: number, z: number): boolean {
  const face = propOf(s, 'face')
  if (face === 'ceiling') {
    const above = at(x, y + 1, z)
    return above === null || (STURDY[above] & 1) === 1
  }
  if (face === 'wall' || n.includes('wall_torch') || n === 'ladder') {
    // 朝北的贴在南边的方块的北面上（STURDY 的位：下 上 北 南 西 东）
    const facing = propOf(s, 'facing')!
    const [dx, dz] = SIDE[facing]
    const wall = at(x - dx, y, z - dz)
    return wall === null || ((STURDY[wall] >> ['down', 'up', 'north', 'south', 'west', 'east'].indexOf(facing)) & 1) === 1
  }
  const full = ((STURDY[under] >> 1) & 1) === 1
  if (face === 'floor') return full
  if (n === 'redstone_wire') return full || short(under) === 'hopper'
  if (n.endsWith('torch')) return (SUPPORT[under] & 1) === 1
  if (n.endsWith('pressure_plate')) return SUPPORT[under] !== 0
  return (SUPPORT[under] & 2) !== 0
}

/** 方块 s 能不能待在 (x, y, z)；不是植物的都返回 true */
export function survives(w: SurviveWorld, x: number, y: number, z: number, s: number): boolean {
  if (!NEEDS_SUPPORT[s]) return true
  const n = short(s)
  const at = (x: number, y: number, z: number) => w.get(x, y, z)
  const under = at(x, y - 1, z)
  if (under === null) return true // 没加载：别乱掉
  const below = NAME_BY_STATE[under]
  if (CROPS.test(n)) return below === 'minecraft:farmland' && brightness(w, x, y, z) >= 8
  if (STEMS.test(n)) return below === 'minecraft:farmland'
  if (CARPET.test(n)) return !isAir(below)
  if (ATTACHED.test(n)) {
    if (!attached(n, s, under, at, x, y, z)) return false
    // v25：坡上的铁轨，高的那一头也要有方块托着
    const side = n.endsWith('rail') ? SLOPE[propOf(s, 'shape')!] : undefined
    if (!side) return true
    const high = at(x + side[0], y, z + side[1])
    return high === null || (SUPPORT[high] & 2) !== 0
  }
  switch (n) {
    case 'nether_wart':
      return below === 'minecraft:soul_sand'
    case 'cocoa': {
      const [dx, dz] = SIDE[propOf(s, 'facing')!]
      const log = at(x + dx, y, z + dz)
      return log === null || /^minecraft:(stripped_)?jungle_(log|wood)$/.test(NAME_BY_STATE[log])
    }
    case 'torchflower':
    case 'pitcher_plant':
      return inTag(below, 'minecraft:dirt') || below === 'minecraft:farmland'
    case 'azalea':
    case 'flowering_azalea':
      // 地物里用的是 #azalea_grows_on（还有沙子、陶瓦），能不能待住看的是泥土类 + 黏土
      return inTag(below, 'minecraft:dirt') || /^minecraft:(farmland|clay)$/.test(below)
    case 'wither_rose':
      return inTag(below, 'minecraft:dirt') || /^minecraft:(farmland|netherrack|soul_sand|soul_soil)$/.test(below)
    case 'snow':
      // 原版 SnowLayerBlock：冰、浮冰、屏障上不行；蜂蜜块、灵魂沙、泥巴上行；别的看顶面完不完整
      if (inTag(below, 'minecraft:snow_layer_cannot_survive_on')) return false
      return inTag(below, 'minecraft:snow_layer_can_survive_on') || ((STURDY[under] >> 1) & 1) === 1 || below.endsWith('_leaves') || (below === 'minecraft:snow' && propOf(under, 'layers') === '8')
    case 'cactus': {
      // 四周不能有实心方块、岩浆；上面不能是液体（下面照地物那份：仙人掌、沙子）
      for (const [dx, dz] of Object.values(SIDE)) {
        const b = at(x + dx, y, z + dz)
        if (b !== null && (isSolidBlock(b) || FLUIDS[b].kind === FluidKind.lava)) return false
      }
      const above = at(x, y + 1, z)
      return (below === 'minecraft:cactus' || inTag(below, 'minecraft:sand')) && (above === null || !/^minecraft:(water|lava)$/.test(NAME_BY_STATE[above]))
    }
    case 'bamboo_sapling':
      return inTag(below, 'minecraft:bamboo_plantable_on')
  }
  const name = (x: number, y: number, z: number) => {
    const b = at(x, y, z)
    return b === null ? 'minecraft:air' : FLUIDS[b].kind && propOf(b, 'waterlogged') === 'true' ? `${NAME_BY_STATE[b]}[waterlogged=true]` : NAME_BY_STATE[b]
  }
  // 蘑菇：亮度 < 13 才算暗处。core 里用“没有天空光的维度”表示暗，这里按真的亮度给它
  const level = { getBlock: name, getState: name, hasSkyLight: brightness(w, x, y, z) >= 13 } as unknown as WorldGenLevel
  return canSurvive(NAME_BY_STATE[s], level, x, y, z)
}
