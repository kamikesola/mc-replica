import { BLOCK_OF, BlockType, FLUIDS, FluidKind, NAME_BY_BLOCK, parseState, propOf, withState } from '../terrain/blocks'
import { isSolidBlock } from '../terrain/plants'
import { inTag } from '../terrain/placement'

/**
 * 桶（v21，原版 BucketItem、各种方块的 pickupBlock / placeLiquid、CauldronInteraction）。
 *
 * 倒：对着的那一格能含水（台阶、栅栏、楼梯……）而且倒的是水 → 让它含水；否则倒在点到的那一面外面那格。
 *     倒的地方是草、雪层这种能替换的，或者不是实心的（火把、花、铁轨）→ 冲掉，掉东西
 *     岩浆不能含在方块里；下界倒水会“嘶”一声蒸发掉
 * 舀：水源、岩浆源、细雪 → 变成空气；含水的方块 → 变干；流动的舀不起来
 *
 * 每种状态倒水、倒岩浆、舀，两万七千多个状态和原版对照过（tests/fishing.test.ts；斜着的铁轨和活珊瑚、海泡菜没法比，除外）。
 */

export type Liquid = 'water' | 'lava'

export const bucketLiquid = (item: string | undefined): Liquid | null => (item === 'minecraft:water_bucket' ? 'water' : item === 'minecraft:lava_bucket' ? 'lava' : null)

const nameOf = (s: number) => (NAME_BY_BLOCK[BLOCK_OF[s]] ?? '').replace('minecraft:', '')
const SOURCE = { water: BlockType.water as number, lava: BlockType.lava as number }

/** 装得下水的方块（原版 LiquidBlockContainer）：能含水的，加上本来就长在水里的海草、海带（它们收了水也没变化） */
export const holdsWater = (s: number): boolean => propOf(s, 'waterlogged') !== undefined || /^(kelp|kelp_plant|seagrass|tall_seagrass)$/.test(nameOf(s))

/** 原版 canPlaceLiquid：双层台阶、屏障、海草海带不收 */
const takesWater = (s: number): boolean => propOf(s, 'waterlogged') !== undefined && nameOf(s) !== 'barrier' && propOf(s, 'type') !== 'double'

/** 原版 placeLiquid：含水；蜡烛、营火会灭 */
function soak(s: number): number {
  if (propOf(s, 'waterlogged') !== 'false') return s
  const wet = withState(s, { waterlogged: 'true' })
  return /(candle|campfire)$/.test(nameOf(s)) ? withState(wet, { lit: 'false' }) : wet
}

/**
 * 往 s 这一格倒（原版 BucketItem.emptyContents）：倒不进去返回 null，否则返回倒完是什么。
 * broken：原来的方块被冲掉了，要掉东西
 */
export function pour(s: number, liquid: Liquid): { state: number; broken: boolean } | null {
  // 原版 canBeReplaced(流体)：#replaceable 的，或者不是实心的
  const soft = s === BlockType.air || inTag('replaceable', s) || (!isSolidBlock(s) && !/^end_(portal|gateway)$/.test(nameOf(s)))
  if (!soft && !(liquid === 'water' && takesWater(s))) return null
  if (liquid === 'water' && holdsWater(s)) return { state: soak(s), broken: false }
  const pure = /^(water|lava|air|cave_air|void_air)$/.test(nameOf(s))
  return { state: SOURCE[liquid], broken: soft && !pure }
}

/** 用空桶舀 s（原版 pickupBlock）：舀到什么、那一格变成什么；舀不了返回 null */
export function scoop(s: number, creative = false): { item: string; state: number } | null {
  const n = nameOf(s)
  if (n === 'powder_snow') return { item: 'minecraft:powder_snow_bucket', state: BlockType.air }
  if (n === 'bubble_column') return { item: 'minecraft:water_bucket', state: BlockType.air }
  if (n === 'water' || n === 'lava') return FLUIDS[s].source ? { item: `minecraft:${n}_bucket`, state: BlockType.air } : null
  if (propOf(s, 'waterlogged') !== 'true' || (n === 'barrier' && !creative)) return null
  const dry = withState(s, { waterlogged: 'false' })
  if (dry !== s) return { item: 'minecraft:water_bucket', state: dry }
  // 活珊瑚、海泡菜在这里永远含水（terrain/states.ts）：珊瑚离了水过几秒就死，直接变成死的；海泡菜不让舀
  const dead = parseState(`minecraft:dead_${n}`)
  return dead === undefined ? null : { item: 'minecraft:water_bucket', state: withState(withState(dead, { waterlogged: 'false' }), { facing: propOf(s, 'facing') ?? 'north' }) }
}

/** 准星要不要停在这一格（拿着空桶时源头也算；原版 ClipContext.Fluid.SOURCE_ONLY） */
export const isSource = (s: number): boolean => FLUIDS[s].kind !== FluidKind.none && FLUIDS[s].source

/**
 * 对着炼药锅用手上的东西（原版 CauldronInteraction）：返回炼药锅变成什么、手上的换成什么；没反应返回 null。
 * 水桶、岩浆桶、细雪桶：不管里面原来是什么，直接装满；空桶：满的才舀得起来；玻璃瓶舀一格水，水瓶倒一格
 */
export function useCauldron(s: number, item: string, underwater = false): { state: number; item: string } | null {
  const n = nameOf(s)
  if (!/^(water_|lava_|powder_snow_)?cauldron$/.test(n)) return null
  const level = Number(propOf(s, 'level') ?? 0)
  const at = (name: string) => parseState(`minecraft:${name}`)!
  switch (item) {
    case 'minecraft:water_bucket':
      return { state: at('water_cauldron[level=3]'), item: 'minecraft:bucket' }
    case 'minecraft:lava_bucket':
      return underwater ? { state: s, item } : { state: at('lava_cauldron'), item: 'minecraft:bucket' }
    case 'minecraft:powder_snow_bucket':
      return underwater ? { state: s, item } : { state: at('powder_snow_cauldron[level=3]'), item: 'minecraft:bucket' }
    case 'minecraft:bucket':
      if (n === 'lava_cauldron') return { state: at('cauldron'), item: 'minecraft:lava_bucket' }
      if (level !== 3) return null
      return { state: at('cauldron'), item: n === 'water_cauldron' ? 'minecraft:water_bucket' : 'minecraft:powder_snow_bucket' }
    case 'minecraft:glass_bottle':
      if (n !== 'water_cauldron') return null
      return { state: at(level > 1 ? `water_cauldron[level=${level - 1}]` : 'cauldron'), item: 'minecraft:potion' }
    case 'minecraft:potion':
      if (n === 'cauldron') return { state: at('water_cauldron[level=1]'), item: 'minecraft:glass_bottle' }
      if (n !== 'water_cauldron' || level === 3) return null
      return { state: at(`water_cauldron[level=${level + 1}]`), item: 'minecraft:glass_bottle' }
  }
  return null
}
