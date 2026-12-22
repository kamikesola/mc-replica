import { BLOCK_BY_NAME, BLOCK_OF, BlockType, FLUID_KIND, FluidKind, FLUIDS, NAME_BY_BLOCK, propOf, STATE_COUNT, stateOf, withState } from '../terrain/blocks'
import { survives } from '../terrain/plants'
import { temperatureAt, type BiomeData } from '../terrain/worldgen/biome/Biome'
import type { RandomSource } from '../terrain/worldgen/random/RandomSource'
import PASS from './passRain.json'

/**
 * 雨雪落在世界上（v20，移植自原版 1.21.4 Biome.getPrecipitationAt、ServerLevel.tickPrecipitation、Level.isRainingAt）。
 *
 *   一格下的是什么   群系不下雨（沙漠、热带草原、恶地）→ 什么也没有；温度 < 0.15 → 雪；否则雨。
 *                    温度在 y > 80 以后越高越低（worldgen/biome/Biome.ts），所以同一座山，山脚下雨、山顶下雪
 *   雨落到哪         每一列最高的“挡得住移动的方块或者液体”上面（原版 Heightmap MOTION_BLOCKING）。树叶挡雨，花草、火把、绊线不挡
 *   随机的一列       每个区块每 tick 有 randomTickSpeed / 48 的机会挑一列：
 *                      顶上是水、够冷、不亮 → 结冰（不下雪也会；四边都是水的那种先不冻，所以湖从岸边往里冻）
 *                      在下雪 → 积一层雪（游戏规则 snowAccumulationHeight，默认最多 1 层）
 *                      炼药锅：下雨 5% 加一级水，下雪 10% 加一级细雪
 */
export type Precipitation = 'none' | 'rain' | 'snow'

/** 算降水要用的群系数据（Worker 每个区块给一次，见 worker 的 climate 任务） */
export type Climate = Pick<BiomeData, 'id' | 'temperature' | 'temperatureModifier' | 'precipitation'>

const f32 = Math.fround

/** 原版 Biome.coldEnoughToSnow */
export const cold = (c: Climate, x: number, y: number, z: number) => temperatureAt(c, x, y, z) < f32(0.15)

/** 原版 Biome.getPrecipitationAt */
export function precipitationAt(c: Climate, x: number, y: number, z: number): Precipitation {
  return !c.precipitation ? 'none' : cold(c, x, y, z) ? 'snow' : 'rain'
}

const pass = new Set((PASS as string[]).map((n) => `minecraft:${n}`))
/** 状态 → 挡不挡雨（原版 Heightmap.Types.MOTION_BLOCKING：挡住移动，或者里面有液体；雪层不算挡） */
export const MOTION_BLOCKING: Uint8Array = Uint8Array.from({ length: STATE_COUNT }, (_, s) => (!pass.has(NAME_BY_BLOCK[BLOCK_OF[s]]) || FLUID_KIND[s] !== FluidKind.none ? 1 : 0))

export interface PrecipitationWorld {
  readonly minY: number
  readonly height: number
  get(x: number, y: number, z: number): number | null
  set(x: number, y: number, z: number, s: number): void
  light(x: number, y: number, z: number): { sky: number; block: number } | null
  /** 这一列雨落到的那一格（MOTION_BLOCKING 高度：最高的挡雨方块上面一格）；没加载是 null */
  top(x: number, z: number): number | null
  /** 这一列地面的群系；还不知道是 null */
  climate(x: number, z: number): Climate | null
}

const block = (n: string) => BLOCK_BY_NAME[`minecraft:${n}`]
const ICE = block('ice')
const SNOW = block('snow')
const CAULDRON = block('cauldron')
const WATER_CAULDRON = block('water_cauldron')
const SNOW_CAULDRON = block('powder_snow_cauldron')

/** 原版 Biome.shouldFreeze(level, pos, true)：冷、方块光 < 10、是水源方块本身，四边至少有一边不是水 */
function shouldFreeze(w: PrecipitationWorld, c: Climate, x: number, y: number, z: number): boolean {
  if (!cold(c, x, y, z) || y < w.minY || y >= w.minY + w.height) return false
  if ((w.light(x, y, z)?.block ?? 15) >= 10) return false
  const s = w.get(x, y, z)
  // 原版还要求方块是 LiquidBlock：含水的台阶不冻
  if (s !== BlockType.water) return false
  const water = (dx: number, dz: number) => {
    const n = w.get(x + dx, y, z + dz)
    return n !== null && FLUIDS[n].kind === FluidKind.water
  }
  return !(water(-1, 0) && water(1, 0) && water(0, -1) && water(0, 1))
}

/** 原版 Biome.shouldSnow：冷、方块光 < 10、空气或者已经是雪层，而且雪放得住 */
function shouldSnow(w: PrecipitationWorld, c: Climate, x: number, y: number, z: number): boolean {
  if (!cold(c, x, y, z) || y < w.minY || y >= w.minY + w.height) return false
  if ((w.light(x, y, z)?.block ?? 15) >= 10) return false
  const s = w.get(x, y, z)
  return s !== null && (s === BlockType.air || BLOCK_OF[s] === SNOW) && survives(w, x, y, z, SNOW)
}

/** 原版 ServerLevel.tickPrecipitation：挑中了 (x, z) 这一列。raining = Level.isRaining */
export function tickPrecipitation(w: PrecipitationWorld, x: number, z: number, raining: boolean, maxLayers: number, random: RandomSource): void {
  const y = w.top(x, z)
  const c = w.climate(x, z)
  if (y === null || !c) return
  if (shouldFreeze(w, c, x, y - 1, z)) w.set(x, y - 1, z, ICE)
  if (!raining) return
  if (maxLayers > 0 && shouldSnow(w, c, x, y, z)) {
    const s = w.get(x, y, z)!
    if (BLOCK_OF[s] === SNOW) {
      const n = Number(propOf(s, 'layers'))
      if (n < Math.min(maxLayers, 8)) w.set(x, y, z, withState(s, { layers: n + 1 }))
    } else w.set(x, y, z, SNOW)
  }
  const p = precipitationAt(c, x, y - 1, z)
  if (p !== 'none') fillCauldron(w, x, y - 1, z, p, random)
}

/** 原版 CauldronBlock / LayeredCauldronBlock.handlePrecipitation：空锅接满一级；有水的只接雨、有细雪的只接雪 */
function fillCauldron(w: PrecipitationWorld, x: number, y: number, z: number, p: 'rain' | 'snow', random: RandomSource): void {
  const s = w.get(x, y, z)
  if (s === null) return
  const b = BLOCK_OF[s]
  if (b !== CAULDRON && b !== WATER_CAULDRON && b !== SNOW_CAULDRON) return
  if (!(random.nextFloat() < f32(p === 'rain' ? 0.05 : 0.1))) return
  if (b === CAULDRON) w.set(x, y, z, stateOf(p === 'rain' ? WATER_CAULDRON : SNOW_CAULDRON, { level: 1 }))
  else if ((b === WATER_CAULDRON) === (p === 'rain')) {
    const level = Number(propOf(s, 'level'))
    if (level < 3) w.set(x, y, z, withState(s, { level: level + 1 }))
  }
}

/** 原版 Level.isRainingAt：在下雨、看得到天（天空光 15）、上面没有挡雨的，而且这一格下的是雨不是雪 */
export function rainingAt(w: PrecipitationWorld, raining: boolean, x: number, y: number, z: number): boolean {
  if (!raining) return false
  if ((w.light(x, y, z)?.sky ?? 0) < 15) return false
  const top = w.top(x, z)
  if (top === null || top > y) return false
  const c = w.climate(x, z)
  return !!c && precipitationAt(c, x, y, z) === 'rain'
}
