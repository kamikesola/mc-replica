import { LegacyRandomSource } from '../random/LegacyRandomSource'
import { PerlinSimplexNoise } from '../noise/PerlinSimplexNoise'

/**
 * 生物群系的数据（worldgen/biome/*.json）和由它算出来的温度、颜色。
 *
 * v4 用到的字段：
 *   temperature / downfall      温度、湿度：决定草和树叶的颜色、会不会下雪
 *   temperature_modifier        "frozen"：冰冻海洋，温度按噪声忽高忽低（海面上一块块的冰）
 *   effects.water_color         水的颜色
 *   effects.grass_color / foliage_color          直接指定的草 / 树叶颜色（恶地、沼泽等）
 *   effects.grass_color_modifier                 "swamp"（两种绿色按噪声交替）/ "dark_forest"（偏暗）
 * v6：effects.sky_color / fog_color             天空、雾的颜色（玩家周围的群系按 CubicSampler 平均）
 * v20：has_precipitation                         会不会下雨下雪
 * v11：spawners.creature / creature_spawn_probability   区块生成时放的动物（默认概率 0.1）
 * v11.1：spawners.monster                       晚上、暗处刷的怪物（没有群系数据时用原版大多数群系的那一张表）
 */
export interface BiomeData {
  id: string
  temperature: number
  downfall: number
  temperatureModifier: 'none' | 'frozen'
  /** 会不会下雨下雪（v20，has_precipitation）：沙漠、热带草原、恶地不会 */
  precipitation: boolean
  waterColor: number
  grassColor?: number
  foliageColor?: number
  grassColorModifier: 'none' | 'swamp' | 'dark_forest'
  skyColor: number
  fogColor: number
  /** 区块生成时可能放的动物（v11） */
  creatures: { type: string; weight: number; minCount: number; maxCount: number }[]
  creatureProbability: number
  /** 会刷的怪物（v11.1） */
  monsters: { type: string; weight: number; minCount: number; maxCount: number }[]
  /** 刷得密不密（v30，spawn_costs）：怪物 → 电荷、预算；灵魂沙峡谷、诡异森林才有 */
  spawnCosts?: Record<string, { charge: number; energy_budget: number }>
}

/**
 * 原版大多数主世界群系的怪物表（BiomeDefaultFeatures.monsters(95, 5, 100, false)）：没有群系数据（公开版的 demo）时用它。
 * 僵尸村民还没做，抽到了就不刷
 */
export const DEFAULT_MONSTERS: BiomeData['monsters'] = [
  { type: 'minecraft:spider', weight: 100, minCount: 4, maxCount: 4 },
  { type: 'minecraft:zombie', weight: 95, minCount: 4, maxCount: 4 },
  { type: 'minecraft:zombie_villager', weight: 5, minCount: 1, maxCount: 1 },
  { type: 'minecraft:skeleton', weight: 100, minCount: 4, maxCount: 4 },
  { type: 'minecraft:creeper', weight: 100, minCount: 4, maxCount: 4 },
  { type: 'minecraft:slime', weight: 100, minCount: 4, maxCount: 4 },
  { type: 'minecraft:enderman', weight: 10, minCount: 1, maxCount: 4 },
  { type: 'minecraft:witch', weight: 5, minCount: 1, maxCount: 1 }
]

/**
 * 公开版的主世界只有一种群系，以前一只动物都没有（v39 补上）：平原的动物表，加上森林的狼。
 * 这不是原版哪个群系的表，装了原版数据就用不到
 */
const DEFAULT_CREATURES: BiomeData['creatures'] = (
  [
    ['sheep', 12, 4, 4],
    ['pig', 10, 4, 4],
    ['chicken', 10, 4, 4],
    ['cow', 8, 4, 4],
    ['horse', 5, 2, 6],
    ['donkey', 1, 1, 3],
    ['wolf', 5, 4, 4]
  ] as const
).map(([type, weight, minCount, maxCount]) => ({ type: `minecraft:${type}`, weight, minCount, maxCount }))

const NETHER_WASTES_MONSTERS: BiomeData['monsters'] = (
  [
    ['ghast', 50],
    ['zombified_piglin', 100],
    ['magma_cube', 2],
    ['enderman', 1],
    ['piglin', 15]
  ] as const
).map(([type, weight]) => ({ type: `minecraft:${type}`, weight, minCount: 4, maxCount: 4 }))

/** 没有原版群系数据时的默认值（温度 0.8、湿度 0.4，和平原一样） */
export function defaultBiome(id: string): BiomeData {
  // v28：公开版的简化下界：雾是暗红色的，不下雨。
  // v29：刷怪表照原版写全（以前只写了末影人，下界的刷怪规矩改对以后会刷得满地都是）；猪灵还没做，抽到了那一群就不刷
  if (id === 'minecraft:nether_wastes')
    return { ...defaultBiome(''), id, temperature: 2, downfall: 0, precipitation: false, skyColor: 0x6eb1ff, fogColor: 0x330808, creatures: [{ type: 'minecraft:strider', weight: 60, minCount: 1, maxCount: 2 }], monsters: NETHER_WASTES_MONSTERS }
  // v34：公开版的简化末地：天空是黑的、雾是灰紫色，不下雨，只刷末影人
  if (/^minecraft:(the_end|end_\w+|small_end_islands)$/.test(id))
    return { ...defaultBiome(''), id, temperature: 0.5, downfall: 0.5, precipitation: false, skyColor: 0, fogColor: 0xa080a0, creatures: [], monsters: [{ type: 'minecraft:enderman', weight: 10, minCount: 4, maxCount: 4 }] }
  return { id, temperature: 0.8, downfall: 0.4, temperatureModifier: 'none', precipitation: true, waterColor: 0x3f76e4, grassColorModifier: 'none', skyColor: 0x78a7ff, fogColor: 0xc0d8ff, creatures: DEFAULT_CREATURES, creatureProbability: 0.1, monsters: DEFAULT_MONSTERS }
}

export function parseBiome(id: string, json: unknown): BiomeData {
  const o = json as Record<string, unknown>
  const effects = (o.effects ?? {}) as Record<string, unknown>
  return {
    id,
    temperature: Number(o.temperature ?? 0.8),
    downfall: Number(o.downfall ?? 0.4),
    temperatureModifier: o.temperature_modifier === 'frozen' ? 'frozen' : 'none',
    precipitation: o.has_precipitation !== false,
    waterColor: Number(effects.water_color ?? 0x3f76e4),
    grassColor: effects.grass_color === undefined ? undefined : Number(effects.grass_color),
    foliageColor: effects.foliage_color === undefined ? undefined : Number(effects.foliage_color),
    grassColorModifier: effects.grass_color_modifier === 'swamp' ? 'swamp' : effects.grass_color_modifier === 'dark_forest' ? 'dark_forest' : 'none',
    skyColor: Number(effects.sky_color ?? 0x78a7ff),
    fogColor: Number(effects.fog_color ?? 0xc0d8ff),
    creatures: (((o.spawners as Record<string, unknown> | undefined)?.creature ?? []) as BiomeData['creatures']).map((c) => ({
      type: c.type,
      weight: c.weight,
      minCount: c.minCount,
      maxCount: c.maxCount
    })),
    creatureProbability: Number(o.creature_spawn_probability ?? 0.1),
    monsters: (((o.spawners as Record<string, unknown> | undefined)?.monster ?? []) as BiomeData['monsters']).map((c) => ({
      type: c.type,
      weight: c.weight,
      minCount: c.minCount,
      maxCount: c.maxCount
    })),
    spawnCosts: Object.keys((o.spawn_costs ?? {}) as object).length ? (o.spawn_costs as BiomeData['spawnCosts']) : undefined
  }
}

// 原版写死种子的三个噪声（Biome 类的静态字段）
const TEMPERATURE_NOISE = new PerlinSimplexNoise(new LegacyRandomSource(1234n), [0])
const FROZEN_TEMPERATURE_NOISE = new PerlinSimplexNoise(new LegacyRandomSource(3456n), [-2, -1, 0])
export const BIOME_INFO_NOISE = new PerlinSimplexNoise(new LegacyRandomSource(2345n), [0])

const f32 = Math.fround

/**
 * 某个位置的温度（原版 Biome.getHeightAdjustedTemperature，float 运算）：
 *   冰冻海洋：按噪声，有的地方温度变成 0.2
 *   y > 80：越高越冷，每 40 格降 0.05，再加一点噪声
 */
export function temperatureAt(b: Pick<BiomeData, 'temperature' | 'temperatureModifier'>, x: number, y: number, z: number): number {
  let f = f32(b.temperature)
  if (b.temperatureModifier === 'frozen') {
    const d = FROZEN_TEMPERATURE_NOISE.getValue(x * 0.05, z * 0.05, false) * 7.0
    const e = BIOME_INFO_NOISE.getValue(x * 0.2, z * 0.2, false)
    if (d + e < 0.3) {
      const h = BIOME_INFO_NOISE.getValue(x * 0.09, z * 0.09, false)
      if (h < 0.8) f = f32(0.2)
    }
  }
  if (y > 80) {
    const g = f32(TEMPERATURE_NOISE.getValue(f32(x / 8), f32(z / 8), false) * 8.0)
    return f32(f - f32(f32(f32(g + y) - 80) * f32(0.05)) / 40)
  }
  return f
}

/** 冷到会下雪（原版 coldEnoughToSnow：温度 < 0.15） */
export function coldEnoughToSnow(b: BiomeData, x: number, y: number, z: number): boolean {
  return temperatureAt(b, x, y, z) < f32(0.15)
}

// ---------------------------------------------------------------- 颜色

const pack = (r: number, g: number, b: number) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)

/**
 * 原版的草 / 树叶颜色来自一张 256×256 的颜色图（colormap/grass.png、foliage.png），按温度 t 和 u = 湿度 × t 查。
 * 那两张图是 Mojang 的资源，不能放进仓库，所以这里用一个二次多项式近似：
 *   通道 = a0 + a1·t + a2·u + a3·t² + a4·u² + a5·t·u
 * 系数是用 13 个已知群系颜色（平原、森林、桦木林、丛林、稀疏丛林、针叶林、雪原、沙漠、草甸、蘑菇岛、
 * 风袭丘陵、裸岩山峰、海洋）最小二乘拟合的，这 13 个群系的误差：草 ≤ 1 个色阶，树叶 ≤ 2 个色阶。
 */
const GRASS_FIT = [
  [127.948, 63.292, -22.644, -0.338, 4.082, -101.523],
  [180.283, 5.097, 1.642, -2.313, -1.096, 21.42],
  [150.821, -62.439, -13.644, -3.338, -0.607, -20.112]
]
const FOLIAGE_FIT = [
  [96.062, 79.14, -29.359, -1.242, -3.489, -116.037],
  [161.251, 9.346, -5.925, -6.515, 3.828, 30.614],
  [123.311, -74.385, -17.5, -6.79, -0.891, -24.342]
]
function colormap(temperature: number, downfall: number, fit: number[][]): number {
  const t = Math.min(1, Math.max(0, temperature))
  const u = Math.min(1, Math.max(0, downfall)) * t // 原版：湿度先乘温度
  const f = [1, t, u, t * t, u * u, t * u]
  const [r, g, b] = fit.map((a) => Math.min(255, Math.max(0, a.reduce((s, k, i) => s + k * f[i], 0))))
  return pack(r, g, b)
}

export function grassColor(b: BiomeData, x: number, z: number): number {
  if (b.grassColorModifier === 'swamp') {
    // 沼泽：两种绿色按噪声交替
    return BIOME_INFO_NOISE.getValue(x * 0.0225, z * 0.0225, false) < -0.1 ? 0x4c763c : 0x6a7039
  }
  const base = b.grassColor ?? colormap(b.temperature, b.downfall, GRASS_FIT)
  if (b.grassColorModifier === 'dark_forest') return ((base & 0xfefefe) + 0x28340a) >> 1
  return base
}

export function foliageColor(b: BiomeData): number {
  return b.foliageColor ?? colormap(b.temperature, b.downfall, FOLIAGE_FIT)
}
