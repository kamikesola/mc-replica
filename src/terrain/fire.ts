import { BLOCK_BY_NAME, BLOCK_OF, BlockType, FLUIDS, FluidKind, NAME_BY_BLOCK, propOf, STATE_COUNT, stateOf, STURDY, withState } from './blocks'
import FLAMMABLE from './flammable.json'
import { lightable, type Axis } from './portal'
import { inTag } from './worldgen/feature/tags'
import { LegacyRandomSource } from './worldgen/random/LegacyRandomSource'
import type { RandomSource } from './worldgen/random/RandomSource'

/**
 * 火（v20，移植自原版 1.21.4 FireBlock）：会变老、会蔓延、会把东西烧掉，被雨浇灭。
 *
 * 每团火每 30~39 tick 动一次（计划刻）：
 *   1. 淋到雨：20% + 年龄 × 3% 的机会灭掉（烧在下界岩、岩浆块上的永远不灭）
 *   2. 年龄 0..15，有 1/3 的机会长 1
 *   3. 旁边没有能烧的东西：脚下不结实、或者年龄 > 3 就灭
 *   4. 六面各看一次：按那个方块“多容易烧掉”（flammable.json 第二个数）决定它这次有没有被烧掉——
 *      烧掉的地方一半机会接着着火，一半变成空气
 *   5. 周围 3×3、往下 1 格往上 4 格的空气：旁边有能烧的（第一个数“多容易点着”）就可能冒出新的火，越高越难
 *
 * 随机数的用法和原版一样，tests/weather.test.ts 用同一个种子的结果逐格对照（消耗的个数也对）。
 *
 * v21：烧到 TNT 就点着它。v28：在黑曜石门框里点火会开门（portal.ts；火放下去的那一刻由 Terrain 看）。没做：幽匿。
 */
export interface FireWorld {
  get(x: number, y: number, z: number): number | null
  set(x: number, y: number, z: number, s: number): void
  /** 只改数据，不用重建网格（火变老看不出来） */
  setQuiet?(x: number, y: number, z: number, s: number): void
  /** 原版 Level.isRainingAt */
  rainingAt(x: number, y: number, z: number): boolean
  /** 原版 Difficulty.getId：和平 0、简单 1、普通 2、困难 3（越难火蔓延得越快） */
  difficulty(): number
  /** 这里的群系火灭得快（原版标签 #increased_fire_burnout：丛林、沼泽、雪山……） */
  humid(x: number, y: number, z: number): boolean
  /** v21：烧掉的是 TNT：点着 */
  prime?(x: number, y: number, z: number): void
}

const block = (n: string) => BLOCK_BY_NAME[`minecraft:${n}`]
const FIRE = block('fire')
const SOUL_FIRE = block('soul_fire')
const TNT = block('tnt')
const AIR = BlockType.air

/** 状态 → 多容易点着 / 多容易烧掉（原版 igniteOdds / burnOdds；含水的不烧） */
export const IGNITE_ODDS = new Uint8Array(STATE_COUNT)
export const BURN_ODDS = new Uint8Array(STATE_COUNT)
for (let s = 0; s < STATE_COUNT; s++) {
  const odds = (FLAMMABLE as unknown as Record<string, [number, number]>)[(NAME_BY_BLOCK[BLOCK_OF[s]] ?? '').replace('minecraft:', '')]
  if (!odds || propOf(s, 'waterlogged') === 'true') continue
  IGNITE_ODDS[s] = odds[0]
  BURN_ODDS[s] = odds[1]
}

/** 原版标签 #increased_fire_burnout */
export const HUMID_BIOMES = new Set(['bamboo_jungle', 'mushroom_fields', 'mangrove_swamp', 'snowy_slopes', 'frozen_peaks', 'jagged_peaks', 'swamp', 'jungle'].map((b) => `minecraft:${b}`))

/** 下、上、北、南、西、东（原版 Direction.values()） */
const SIX: [number, number, number, string | null][] = [[0, -1, 0, null], [0, 1, 0, 'up'], [0, 0, -1, 'north'], [0, 0, 1, 'south'], [-1, 0, 0, 'west'], [1, 0, 0, 'east']]

type Get = { get(x: number, y: number, z: number): number | null }

const at = (w: Get, x: number, y: number, z: number) => w.get(x, y, z) ?? AIR
/** 上表面撑得住东西（原版 isFaceSturdy(UP)） */
const sturdyTop = (s: number) => ((STURDY[s] >> 1) & 1) === 1
const nextToFuel = (w: Get, x: number, y: number, z: number) => SIX.some(([dx, dy, dz]) => IGNITE_ODDS[at(w, x + dx, y + dy, z + dz)] > 0)

export const isFire = (s: number) => BLOCK_OF[s] === FIRE || BLOCK_OF[s] === SOUL_FIRE

/** 原版 BaseFireBlock.getState：这一格点火是什么样的——灵魂沙上是灵魂火；脚下有东西就是地上的火，悬空的贴着旁边能烧的 */
export function fireState(w: Get, x: number, y: number, z: number, age = 0): number {
  const below = at(w, x, y - 1, z)
  if (inTag(NAME_BY_BLOCK[BLOCK_OF[below]], 'minecraft:soul_fire_base_blocks')) return SOUL_FIRE
  if (IGNITE_ODDS[below] > 0 || sturdyTop(below)) return stateOf(FIRE, { age })
  const sides: Record<string, boolean | number> = { age }
  for (const [dx, dy, dz, name] of SIX) if (name) sides[name] = IGNITE_ODDS[at(w, x + dx, y + dy, z + dz)] > 0
  return stateOf(FIRE, sides)
}

/** 原版 canSurvive：普通的火要脚下结实，或者旁边有能烧的；灵魂火只看脚下 */
export function fireSurvives(w: Get, x: number, y: number, z: number, s: number): boolean {
  const below = at(w, x, y - 1, z)
  if (BLOCK_OF[s] === SOUL_FIRE) return inTag(NAME_BY_BLOCK[BLOCK_OF[below]], 'minecraft:soul_fire_base_blocks')
  return sturdyTop(below) || nextToFuel(w, x, y, z)
}

/** 旁边变了（原版 updateShape）：待不住就灭，否则重新看贴着哪几面 */
export function fireShape(w: Get, x: number, y: number, z: number, s: number): number {
  if (!fireSurvives(w, x, y, z, s)) return AIR
  return BLOCK_OF[s] === SOUL_FIRE ? s : fireState(w, x, y, z, Number(propOf(s, 'age')))
}

/**
 * 能不能在这一格点火（原版 BaseFireBlock.canBePlacedAt）；能的话返回火的状态。
 * v28：facing 是人水平朝着哪个轴；火待不住的地方，在黑曜石门框里也能点（马上就变成传送门）
 */
export function ignitable(w: Get & { minY?: number }, x: number, y: number, z: number, facing?: Axis): number | null {
  if (w.get(x, y, z) !== AIR) return null
  const s = fireState(w, x, y, z)
  if (fireSurvives(w, x, y, z, s)) return s
  return facing && lightable(w, x, y, z, facing) ? s : null
}

export class Fire {
  /** 原版游戏规则 doFireTick：关了火就不蔓延、不熄灭、闪电也不点火 */
  enabled = true
  private time = 0
  /** 计划刻："x,y,z" → 到期的 tick */
  private scheduled = new Map<string, number>()

  constructor(
    private readonly w: FireWorld,
    readonly random: RandomSource = new LegacyRandomSource(BigInt(Math.floor(Math.random() * 2 ** 48)))
  ) {}

  clear(): void {
    this.scheduled.clear()
  }

  /** 烧着的火有几团（F3 用） */
  get size(): number {
    return this.scheduled.size
  }

  /** (x, y, z) 变了：是火就安排它的下一次（原版 onPlace；已经安排过的不动） */
  changed(x: number, y: number, z: number, s: number): void {
    if (BLOCK_OF[s] !== FIRE) return
    const k = `${x},${y},${z}`
    if (!this.scheduled.has(k)) this.scheduled.set(k, this.time + 30 + this.random.nextInt(10))
  }

  /** 每个游戏 tick */
  tick(): void {
    this.time++
    if (!this.scheduled.size) return
    const due: string[] = []
    for (const [k, t] of this.scheduled) if (t <= this.time) due.push(k)
    for (const k of due) {
      this.scheduled.delete(k)
      const [x, y, z] = k.split(',').map(Number)
      const s = this.w.get(x, y, z)
      if (s === null || BLOCK_OF[s] !== FIRE) continue // 灭了，或者区块卸载了（再加载时 Terrain 会重新安排）
      this.changed(x, y, z, s)
      if (this.enabled) this.burn(x, y, z, s)
    }
  }

  /** 点一团火；待不住的马上就没了（原版 BaseFireBlock.onPlace），所以半空的东西烧掉以后是空气 */
  private light(x: number, y: number, z: number, age: number): void {
    const s = fireState(this.w, x, y, z, age)
    this.w.set(x, y, z, fireSurvives(this.w, x, y, z, s) ? s : AIR)
  }

  /** 原版 FireBlock.tick */
  burn(x: number, y: number, z: number, s: number, r: RandomSource = this.random): void {
    const w = this.w
    if (!fireSurvives(w, x, y, z, s)) w.set(x, y, z, AIR)
    const below = at(w, x, y - 1, z)
    const forever = /^minecraft:(netherrack|magma_block)$/.test(NAME_BY_BLOCK[BLOCK_OF[below]])
    const age = Number(propOf(s, 'age'))
    if (!forever && this.wet(x, y, z) && r.nextFloat() < f32(f32(0.2) + f32(age * f32(0.03)))) return w.set(x, y, z, AIR)
    const older = Math.min(15, age + (r.nextInt(3) >> 1))
    if (older !== age) (w.setQuiet ?? w.set).call(w, x, y, z, withState(s, { age: older }))
    if (!forever) {
      if (!nextToFuel(w, x, y, z)) {
        if (!sturdyTop(at(w, x, y - 1, z)) || age > 3) w.set(x, y, z, AIR)
        return
      }
      if (age === 15 && r.nextInt(4) === 0 && !(IGNITE_ODDS[at(w, x, y - 1, z)] > 0)) return w.set(x, y, z, AIR)
    }
    const humid = w.humid(x, y, z)
    const k = humid ? -50 : 0
    this.burnOut(x + 1, y, z, 300 + k, r, age)
    this.burnOut(x - 1, y, z, 300 + k, r, age)
    this.burnOut(x, y - 1, z, 250 + k, r, age)
    this.burnOut(x, y + 1, z, 250 + k, r, age)
    this.burnOut(x, y, z - 1, 300 + k, r, age)
    this.burnOut(x, y, z + 1, 300 + k, r, age)
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++)
        for (let dy = -1; dy <= 4; dy++) {
          if (!dx && !dy && !dz) continue
          const px = x + dx
          const py = y + dy
          const pz = z + dz
          const odds = this.igniteOdds(px, py, pz)
          if (odds <= 0) continue
          let chance = Math.floor((odds + 40 + w.difficulty() * 7) / (age + 30))
          if (humid) chance >>= 1
          if (chance > 0 && r.nextInt(dy > 1 ? 100 + (dy - 1) * 100 : 100) <= chance && !this.wet(px, py, pz)) this.light(px, py, pz, Math.min(15, age + (r.nextInt(5) >> 2)))
        }
  }

  /** 原版 checkBurnOut：这个方块这次有没有被烧掉 */
  private burnOut(x: number, y: number, z: number, chance: number, r: RandomSource, age: number): void {
    const w = this.w
    const s = at(w, x, y, z)
    const odds = BURN_ODDS[s]
    if (r.nextInt(chance) >= odds) return
    if (r.nextInt(age + 10) < 5 && !w.rainingAt(x, y, z)) this.light(x, y, z, Math.min(15, age + (r.nextInt(5) >> 2)))
    else w.set(x, y, z, AIR)
    if (BLOCK_OF[s] === TNT) w.prime?.(x, y, z)
  }

  /** 原版 getIgniteOdds：这一格是空气才行，看六面最容易点着的那个 */
  private igniteOdds(x: number, y: number, z: number): number {
    if (this.w.get(x, y, z) !== AIR) return 0
    let m = 0
    for (const [dx, dy, dz] of SIX) m = Math.max(m, IGNITE_ODDS[at(this.w, x + dx, y + dy, z + dz)])
    return m
  }

  /** 原版 isNearRain：自己或者前后左右有一格淋着雨 */
  private wet(x: number, y: number, z: number): boolean {
    const w = this.w
    return w.rainingAt(x, y, z) || w.rainingAt(x - 1, y, z) || w.rainingAt(x + 1, y, z) || w.rainingAt(x, y, z - 1) || w.rainingAt(x, y, z + 1)
  }
}

const f32 = Math.fround

/** 含水的、水里的火点不着（右键时用） */
export const isWet = (s: number) => FLUIDS[s].kind !== FluidKind.none
