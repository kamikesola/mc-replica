import { thunder } from '../sound/things'
import { BLOCK_BY_NAME, BLOCK_OF, propOf, STATE_COUNT, stateOf, STATES, withState } from '../terrain/blocks'
import { ignitable } from '../terrain/fire'
import type { RandomSource } from '../terrain/worldgen/random/RandomSource'

/**
 * 闪电（v20，移植自原版 1.21.4 LightningBolt 和 ServerLevel.findLightningTargetAround）。
 *
 * 雷暴时每个区块每 tick 有 1/100000 的机会落雷：挑一列 → 128 格内有避雷针（而且它是那一列最高的）就劈最近的那根，
 * 否则挑中的那一列附近（水平 3 格）有看得到天的生物就劈它，都没有就劈地面。
 *
 * 一道闪电活几个 tick，闪 1~3 下：
 *   第一个 tick   避雷针通电 8 tick；脚下的铜去掉氧化（外加周围随机走几步）；普通、困难难度下在四周点几团火
 *   每次闪        再点一次火（一团）；周围 3 格的生物挨 5 点伤害、烧 8 秒——但有半秒的无敌时间，所以通常只疼一次
 *   形状          种子 seed 决定（weather/render.ts 画），每闪一下换一个
 */
export interface LightningWorld {
  get(x: number, y: number, z: number): number | null
  set(x: number, y: number, z: number, s: number): void
  /** 普通、困难：落地时多点 4 次火 */
  spreadsFire(): boolean
  /** 游戏规则 doFireTick */
  fireTick(): boolean
  /** 避雷针通电（红石那边 8 tick 以后关） */
  powerRod(x: number, y: number, z: number, s: number): void
  /** 伤到这个盒子里的东西 */
  hurt(bolt: LightningBolt): void
}

const ROD = BLOCK_BY_NAME['minecraft:lightning_rod']
export const isRod = (s: number) => BLOCK_OF[s] === ROD

// ---------------------------------------------------------------- 铜

/** 状态 → 少氧化一级 / 完全没氧化的样子（-1 = 不是会氧化的铜；自己 = 已经是最新的） */
const CLEANER = new Int32Array(STATE_COUNT).fill(-1)
const CLEANEST = new Int32Array(STATE_COUNT).fill(-1)
{
  const STAGES = ['', 'exposed_', 'weathered_', 'oxidized_']
  // 没氧化的那一级名字不规则：exposed_copper ← copper_block，别的只是去掉前缀
  const name = (stage: number, base: string) => `minecraft:${stage === 0 && base === 'copper' ? 'copper_block' : STAGES[stage] + base}`
  for (const base of ['copper', 'cut_copper', 'cut_copper_stairs', 'cut_copper_slab', 'chiseled_copper', 'copper_grate', 'copper_bulb', 'copper_door', 'copper_trapdoor']) {
    const blocks = [0, 1, 2, 3].map((i) => BLOCK_BY_NAME[name(i, base)])
    if (blocks.some((b) => b === undefined)) continue
    for (let s = 0; s < STATE_COUNT; s++) {
      const i = blocks.indexOf(BLOCK_OF[s])
      if (i < 0) continue
      const props: Record<string, string> = {}
      for (const [k] of STATES.defs[BLOCK_OF[s]]?.props ?? []) props[k] = propOf(s, k)!
      CLEANER[s] = stateOf(blocks[Math.max(0, i - 1)], props)
      CLEANEST[s] = stateOf(blocks[0], props)
    }
  }
}

/** 原版 LightningBolt.clearCopperOnLightningStrike：劈到的铜变新，再从它出发随机走 3~5 趟，每趟 1~8 步，走到的铜都新一级 */
export function cleanCopper(w: Pick<LightningWorld, 'get' | 'set'>, x: number, y: number, z: number, r: RandomSource): void {
  let s = w.get(x, y, z)
  if (s !== null && isRod(s)) {
    // 避雷针：看它插着的那个方块
    const [dx, dy, dz] = OPPOSITE[propOf(s, 'facing')!]
    x += dx
    y += dy
    z += dz
    s = w.get(x, y, z)
  }
  if (s === null || CLEANEST[s] < 0) return
  w.set(x, y, z, CLEANEST[s])
  const walks = r.nextInt(3) + 3
  for (let i = 0; i < walks; i++) {
    const steps = r.nextInt(8) + 1
    let p: [number, number, number] | null = [x, y, z]
    for (let k = 0; k < steps && p; k++) p = cleanStep(w, p, r)
  }
}

/** 周围 3×3×3 里随机试 10 格，碰到第一个会氧化的铜就把它擦新一级、走过去 */
function cleanStep(w: Pick<LightningWorld, 'get' | 'set'>, [x, y, z]: [number, number, number], r: RandomSource): [number, number, number] | null {
  for (let i = 0; i < 10; i++) {
    const px = x - 1 + r.nextInt(3)
    const py = y - 1 + r.nextInt(3)
    const pz = z - 1 + r.nextInt(3)
    const s = w.get(px, py, pz)
    if (s === null || CLEANER[s] < 0) continue
    if (CLEANER[s] !== s) w.set(px, py, pz, CLEANER[s])
    return [px, py, pz]
  }
  return null
}

const OPPOSITE: Record<string, [number, number, number]> = { up: [0, -1, 0], down: [0, 1, 0], north: [0, 0, 1], south: [0, 0, -1], west: [1, 0, 0], east: [-1, 0, 0] }

// ---------------------------------------------------------------- 闪电

export class LightningBolt {
  life = 2
  flashes: number
  /** 形状的种子 */
  seed: bigint
  removed = false
  /** 只是好看，不伤人不点火（原版 visualOnly） */
  visualOnly = false

  /** (x, y, z)：落地点，方块底面的中心 */
  constructor(
    readonly x: number,
    readonly y: number,
    readonly z: number,
    readonly random: RandomSource
  ) {
    this.seed = random.nextLong()
    this.flashes = random.nextInt(3) + 1
  }

  /** 原版 LightningBolt.tick。worldRandom 是世界的随机数（擦铜用） */
  tick(w: LightningWorld, worldRandom: RandomSource): void {
    if (this.life === 2) {
      thunder(this) // v37
      if (w.spreadsFire()) this.fire(w, 4)
      const [x, y, z] = this.strikePos
      const s = w.get(x, y, z)
      if (s !== null && isRod(s)) w.powerRod(x, y, z, withState(s, { powered: true }))
      cleanCopper(w, x, y, z, worldRandom)
    }
    this.life--
    if (this.life < 0) {
      if (this.flashes === 0) this.removed = true
      else if (this.life < -this.random.nextInt(10)) {
        this.flashes--
        this.life = 1
        this.seed = this.random.nextLong()
        this.fire(w, 0)
      }
    }
    if (this.life >= 0 && !this.visualOnly) w.hurt(this)
  }

  /** 劈到的那个方块：落地点往下一点点 */
  get strikePos(): [number, number, number] {
    return [Math.floor(this.x), Math.floor(this.y - 1e-6), Math.floor(this.z)]
  }

  /** 原版 spawnFire：脚下一团，再在周围 3×3×3 里随机试 extra 格 */
  fire(w: LightningWorld, extra: number): void {
    if (this.visualOnly || !w.fireTick()) return
    const x = Math.floor(this.x)
    const y = Math.floor(this.y)
    const z = Math.floor(this.z)
    const light = (x: number, y: number, z: number) => {
      const s = ignitable(w, x, y, z)
      if (s !== null) w.set(x, y, z, s)
    }
    light(x, y, z)
    for (let i = 0; i < extra; i++) light(x + this.random.nextInt(3) - 1, y + this.random.nextInt(3) - 1, z + this.random.nextInt(3) - 1)
  }
}

export interface TargetWorld {
  readonly minY: number
  readonly height: number
  /** MOTION_BLOCKING 高度（雨落到的那一格） */
  top(x: number, z: number): number | null
  /** 最高的非空气方块上面一格（原版 WORLD_SURFACE 高度） */
  surface(x: number, z: number): number | null
  /** 附近加载着的避雷针 */
  rods(x: number, z: number, radius: number): Iterable<[number, number, number]>
  /** 这一列附近（水平 3 格）看得到天的生物的脚下 */
  living(x: number, y: number, z: number): [number, number, number][]
}

/** 原版 findLightningTargetAround：挑中 (x, z) 这一列以后，实际劈哪 */
export function lightningTarget(w: TargetWorld, x: number, z: number, random: RandomSource): [number, number, number] | null {
  const top = w.top(x, z)
  if (top === null) return null
  let best: [number, number, number] | null = null
  let bd = 128 * 128
  for (const [rx, ry, rz] of w.rods(x, z, 128)) {
    if (w.surface(rx, rz) !== ry + 1) continue
    const d = (rx - x) ** 2 + (ry - top) ** 2 + (rz - z) ** 2
    if (d <= bd && (!best || d < bd)) {
      bd = d
      best = [rx, ry + 1, rz]
    }
  }
  if (best) return best
  const near = w.living(x, top, z)
  if (near.length) return near[random.nextInt(near.length)]
  return [x, top === w.minY - 1 ? top + 2 : top, z]
}
