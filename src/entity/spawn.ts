import { BLOCK_OF, COLLISION, FLUID_KIND, FluidKind, NAME_BY_BLOCK, STATE_COUNT, STURDY, fullStateName } from '../terrain/blocks'
import { blocksMotion } from '../terrain/worldgen/feature/core'
import { collisionBoxes } from '../control/shapes'
import { AABB } from '../control/physics'
import { LIGHT_EMISSION } from '../terrain/light/LightEngine'
import { isSignalSource } from '../terrain/redstone'
import { LegacyRandomSource } from '../terrain/worldgen/random/LegacyRandomSource'
import { toLong } from '../terrain/worldgen/random/RandomSource'
import { inTag } from '../terrain/worldgen/feature/tags'
import { ENTITY_TYPES, type EntityTypeInfo } from './types'

/**
 * 区块生成时放的动物（v11，原版 ChunkGenerator.spawnOriginalMobs → NaturalSpawner.spawnMobsForChunkGeneration）。
 *
 * 每个区块一次，随机数是 java.util.Random（原版 new WorldgenRandom(new LegacyRandomSource(...)) 包着的是 Legacy，
 * 和地物用的 Xoroshiro 不一样），种子是区块的装饰种子。规则：
 *
 *   群系 = 区块最小角、世界最高处的群系
 *   while (nextFloat < 群系的 creature_spawn_probability，默认 0.1)：
 *     按权重挑一种动物，数量 min..max；在区块里随机挑一个起点
 *     每只最多试 4 次：
 *       高度 = 这一列的高度图（大多是 MOTION_BLOCKING_NO_LEAVES）
 *       脚下能站、脚和头的位置是空的（isSpawnPositionOk）
 *         → x、z 夹在区块里（离边至少一个身宽），碰撞箱里没有方块、符合这种动物的规则（脚下方块的标签、亮度 > 8）
 *           不符合就 continue：注意这时不走下面的“挪一挪”
 *         → 朝向 = nextFloat × 360；碰撞箱里没有液体 → 放下，这只完成
 *       起点随机挪一挪：x、z 各加 nextInt(5) - nextInt(5)，出了区块就从起点重新挪
 *
 * 种类、位置、朝向都由这个随机数决定；羊的颜色、是不是幼崽用的是世界的另一个随机数（finalizeSpawn），不由这里决定。
 * 我们还没做的动物（马、兔子、狐狸……）也要照样走一遍：它们会消耗随机数。
 * 结果和原版服务端生成的世界逐只对照（tests/spawn.test.ts）。
 */

export interface CreatureSpawner {
  type: string
  weight: number
  minCount: number
  maxCount: number
}

/** 放动物时能看到的世界：当前区块（和它旁边一圈）的方块、光照、群系 */
export interface SpawnLevel {
  minY: number
  height: number
  seaLevel: number
  /** v49：有顶（下界）：从顶往下，穿过顶上那层石头，再穿过空的，找到第一个不空的 */
  ceiling?: boolean
  /** 状态（世界坐标；只会问当前区块和它旁边一格） */
  state(x: number, y: number, z: number): number
  /** 原版 getRawBrightness(pos, 0)：天空光和方块光里大的那个 */
  brightness(x: number, y: number, z: number): number
  /** 方块坐标 → 群系（原版 BiomeManager 的抖动缩放） */
  biome(x: number, y: number, z: number): string
  /** 群系的 creature 刷怪表和概率 */
  creatures(biome: string): { spawners: CreatureSpawner[]; probability: number }
  biomeInTag(biome: string, tag: string): boolean
}

export interface SpawnedMob {
  type: string
  x: number
  y: number
  z: number
  /** 原版 yRot（度） */
  yaw: number
  /** v39：狼：那里是什么群系（花色看它） */
  biome?: string
}

const name = (s: number) => NAME_BY_BLOCK[BLOCK_OF[s]]
const blocksMotionOrFluid = (s: number, leaves: boolean) => {
  const n = name(s)
  if (!leaves && inTag(n, 'minecraft:leaves')) return false
  return MOTION_BLOCKING[s] === 1 || FLUID_KIND[s] !== FluidKind.none
}

/**
 * 原版 blocksMotion：大多数方块和 v5 地物用的判断一样。雪层例外：原版的 legacySolid 是按碰撞箱算的
 * （碰撞箱平均边长 ≥ 0.729 或者高 ≥ 1 才算），1 层雪碰撞箱是空的、2 层太薄，3 层起才挡路。
 * 这一点和原版对照时才发现：雪地里的狼能生成在落了雪的树底下，因为高度图穿过了 1 层雪和树叶
 */
const MOTION_BLOCKING = Uint8Array.from({ length: STATE_COUNT }, (_, s) => {
  const n = fullStateName(s)
  const snow = /^minecraft:snow\[layers=(\d)\]/.exec(n)
  if (snow) return Number(snow[1]) >= 3 ? 1 : 0
  return blocksMotion(n) ? 1 : 0
})

/** 高度图：从上往下第一个挡路（或者有液体）的方块的上面一格 */
function heightmap(level: SpawnLevel, type: string, x: number, z: number): number {
  const leaves = type === 'MOTION_BLOCKING'
  for (let y = level.minY + level.height - 1; y >= level.minY; y--) if (blocksMotionOrFluid(level.state(x, y, z), leaves)) return y + 1
  return level.minY
}

/** 原版 isPathfindable(LAND)：大多数方块是“碰撞箱不是完整方块”；雪层按层数（< 5 层能走） */
function pathfindableLand(s: number): boolean {
  const n = name(s)
  if (n === 'minecraft:snow') return Number(/layers=(\d)/.exec(fullStateName(s))?.[1] ?? 1) < 5
  return COLLISION[s] !== 1
}

/** 原版 getTopNonCollidingPos */
function topPos(level: SpawnLevel, t: EntityTypeInfo, x: number, z: number): number {
  let y = heightmap(level, t.heightmap, x, z)
  if (level.ceiling) {
    do y--
    while (level.state(x, y, z) !== 0 && y > level.minY)
    do y--
    while (level.state(x, y, z) === 0 && y > level.minY)
  }
  if (t.placement === 'on_ground' && pathfindableLand(level.state(x, y - 1, z))) return y - 1
  return y
}

/** 原版 BlockState.isValidSpawn：顶面坚固、不太亮；冰只给北极熊，树叶只给鹦鹉，玻璃、屏障、岩浆块不行 */
export function validSpawnOn(s: number, type: string): boolean {
  const n = name(s)
  if (inTag(n, 'minecraft:leaves')) return type === 'parrot' || type === 'ocelot'
  if (n === 'minecraft:ice') return type === 'polar_bear'
  if (n === 'minecraft:magma_block') return ENTITY_TYPES[type]?.fireImmune ?? false
  if (/glass$|^minecraft:barrier$/.test(n)) return false
  return ((STURDY[s] >> 1) & 1) === 1 && LIGHT_EMISSION[s] < 14
}

/** 原版 NaturalSpawner.isValidEmptySpawnBlock：不是完整方块、不发红石信号、没有液体、不是铁轨、不危险 */
export function validEmpty(s: number, t: EntityTypeInfo): boolean {
  if (COLLISION[s] === 1 || isSignalSource(s) || FLUID_KIND[s] !== FluidKind.none) return false
  const n = name(s)
  if (inTag(n, 'minecraft:prevent_mob_spawning_inside')) return false
  if (t.immune?.includes(n)) return true
  // 原版 EntityType.isBlockDangerous：会烧的（火、岩浆、岩浆块、点着的营火）、凋灵玫瑰、甜浆果丛、仙人掌、细雪
  if (t.fireImmune && /^minecraft:(soul_)?(fire|campfire)$|^minecraft:(magma_block|lava_cauldron)$/.test(n)) return true
  if (/^minecraft:(soul_)?fire$|^minecraft:lava$|^minecraft:magma_block$|^minecraft:lava_cauldron$/.test(n)) return false
  if (/campfire$/.test(n) && fullStateName(s).includes('lit=true')) return false
  return !/^minecraft:(wither_rose|sweet_berry_bush|cactus|powder_snow)$/.test(n)
}

/** 原版 SpawnPlacementType.isSpawnPositionOk */
export function positionOk(level: Pick<SpawnLevel, 'state'>, t: EntityTypeInfo, type: string, x: number, y: number, z: number): boolean {
  if (t.placement === 'in_lava') return FLUID_KIND[level.state(x, y, z)] === FluidKind.lava
  if (t.placement !== 'on_ground') return true
  return validSpawnOn(level.state(x, y - 1, z), type) && validEmpty(level.state(x, y, z), t) && validEmpty(level.state(x, y + 1, z), t)
}

/** 碰撞箱里有没有方块（原版 noCollision；区块生成时看不到别的实体，所以只看方块） */
export function noCollision(level: Pick<SpawnLevel, 'state'>, box: AABB): boolean {
  for (let x = Math.floor(box.minX); x <= Math.floor(box.maxX - 1e-7); x++)
    for (let y = Math.floor(box.minY) - 1; y <= Math.floor(box.maxY - 1e-7); y++)
      for (let z = Math.floor(box.minZ); z <= Math.floor(box.maxZ - 1e-7); z++)
        if (collisionBoxes(level.state(x, y, z)).some((b) => b.move(x, y, z).intersects(box))) return false
  return true
}

/** 碰撞箱里有没有液体（原版 containsAnyLiquid：按 floor(min) .. ceil(max) 的格子） */
export function anyLiquid(level: Pick<SpawnLevel, 'state'>, box: AABB): boolean {
  for (let x = Math.floor(box.minX); x < Math.ceil(box.maxX); x++)
    for (let y = Math.floor(box.minY); y < Math.ceil(box.maxY); y++)
      for (let z = Math.floor(box.minZ); z < Math.ceil(box.maxZ); z++) if (FLUID_KIND[level.state(x, y, z)] !== FluidKind.none) return true
  return false
}

/** 炽足兽（v49，原版 Strider.checkStriderSpawnRules）：往上穿过岩浆，上面是空的 */
export function striderRule(level: Pick<SpawnLevel, 'state'>, x: number, y: number, z: number): boolean {
  do y++
  while (FLUID_KIND[level.state(x, y, z)] === FluidKind.lava)
  return level.state(x, y, z) === 0
}

/** 这种动物在这里能不能生成（原版各动物的 checkXxxSpawnRules；区块生成不免亮度检查） */
function rulesOk(level: SpawnLevel, t: EntityTypeInfo, x: number, y: number, z: number): boolean {
  const below = name(level.state(x, y - 1, z))
  const bright = level.brightness(x, y, z) > 8
  const r = t.rule
  if (r.kind === 'strider') return striderRule(level, x, y, z)
  if (r.kind === 'tag') return inTag(below, `minecraft:${r.tag}`) && bright
  if (r.kind === 'turtle') return y < level.seaLevel + 4 && inTag(below, 'minecraft:sand') && bright
  if (r.kind !== 'polar_bear') return false // 怪物不在区块生成时放
  // 北极熊：冻洋里站在冰上，别的地方按普通动物（草方块）
  if (level.biomeInTag(level.biome(x, y, z), `minecraft:${r.biomeTag}`)) return bright && inTag(below, `minecraft:${r.tag}`)
  return inTag(below, 'minecraft:animals_spawnable_on') && bright
}

const f32 = Math.fround

/**
 * 原版 Mob.checkSpawnRules → PathfinderMob：getWalkTargetValue(脚下的位置) ≥ 0。
 * 动物（Animal）：脚下是草方块 → 10，否则看亮度：亮度曲线(光照) - 0.5（主世界的曲线 l/15 ÷ (4 - 3·l/15)，光照 ≥ 12 才不小于 0）。
 * 所以狐狸、狼站在灰化土、雪上时，要比“亮度 > 8”更亮才行。哞菇看菌丝（不看草方块），海龟看水和沙子
 */
function walkTargetOk(level: SpawnLevel, type: string, x: number, y: number, z: number): boolean {
  if (type === 'strider') return true // 岩浆里 10
  const below = name(level.state(x, y - 1, z))
  if (type === 'mooshroom') {
    if (below === 'minecraft:mycelium') return true
  } else if (type === 'turtle') {
    if (FLUID_KIND[level.state(x, y, z)] === FluidKind.water || inTag(below, 'minecraft:sand')) return true
  } else if (below === 'minecraft:grass_block') return true
  const f = f32(level.brightness(x, y, z) / 15)
  return f32(f32(f / f32(4 - f32(3 * f))) - 0.5) >= 0
}

export function spawnForChunk(level: SpawnLevel, seed: bigint, cx: number, cz: number): SpawnedMob[] {
  const i = cx * 16
  const j = cz * 16
  const biome = level.biome(i, level.minY + level.height - 1, j)
  const { spawners, probability } = level.creatures(biome)
  if (spawners.length === 0) return []
  const total = spawners.reduce((s, x) => s + x.weight, 0)

  // 原版：WorldgenRandom(LegacyRandomSource).setDecorationSeed
  const r = new LegacyRandomSource(seed)
  const a = r.nextLong() | 1n
  const b = r.nextLong() | 1n
  r.setSeed(toLong(toLong(BigInt(i) * a + BigInt(j) * b) ^ seed))

  const out: SpawnedMob[] = []
  while (r.nextFloat() < f32(probability)) {
    if (total === 0) continue
    // WeightedRandomList.getRandom：nextInt(总权重)，依次减
    let w = r.nextInt(total)
    let sp = spawners[0]
    for (const s of spawners) {
      w -= s.weight
      if (w < 0) {
        sp = s
        break
      }
    }
    const type = sp.type.replace('minecraft:', '')
    const t = ENTITY_TYPES[type]
    const k = sp.minCount + r.nextInt(1 + sp.maxCount - sp.minCount)
    let l = i + r.nextInt(16)
    let m = j + r.nextInt(16)
    const n = l
    const o = m
    for (let p = 0; p < k; p++) {
      let ok = false
      for (let q = 0; !ok && q < 4; q++) {
        if (t) {
          const y = topPos(level, t, l, m)
          if (positionOk(level, t, type, l, y, m)) {
            const f = f32(t.width) // 原版 float：0.9F = 0.8999999761581421
            const d = Math.min(Math.max(l, i + f), i + 16 - f)
            const e = Math.min(Math.max(m, j + f), j + 16 - f)
            const box = new AABB(d - f / 2, y, e - f / 2, d + f / 2, y + t.height, e + f / 2)
            if (!noCollision(level, box) || !rulesOk(level, t, Math.floor(d), y, Math.floor(e))) continue
            const yaw = f32(r.nextFloat() * 360)
            // 原版 Mob.checkSpawnRules（走路的价值 ≥ 0）和 checkSpawnObstruction（碰撞箱里没有液体）
            if (walkTargetOk(level, type, Math.floor(d), y, Math.floor(e)) && (type === 'strider' || !anyLiquid(level, box))) {
              out.push({ type, x: d, y, z: e, yaw, ...(type === 'wolf' ? { biome: level.biome(Math.floor(d), y, Math.floor(e)) } : {}) })
              ok = true
            }
          }
        }
        l += r.nextInt(5) - r.nextInt(5)
        for (m += r.nextInt(5) - r.nextInt(5); l < i || l >= i + 16 || m < j || m >= j + 16; m = o + r.nextInt(5) - r.nextInt(5)) l = n + r.nextInt(5) - r.nextInt(5)
      }
    }
  }
  return out
}
