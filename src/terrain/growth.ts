import { BLOCK_BY_NAME, BLOCK_OF, BlockType, FLUIDS, FluidKind, fullStateName, NAME_BY_STATE, propOf, STATE_COUNT, stateOf, withState } from './blocks'
import { LIGHT_BLOCK, OCCLUDE_DOWN } from './light/LightEngine'
import { isSolidBlock, survives } from './plants'
import { advanceTree, isGrowingSapling } from './saplings'
import { inTag } from './worldgen/feature/tags'
import { LegacyRandomSource } from './worldgen/random/LegacyRandomSource'
import type { RandomSource } from './worldgen/random/RandomSource'

/**
 * 会自己变化的方块（v17，原版各个方块的 randomTick）：
 *
 *   作物        小麦、胡萝卜、马铃薯、甜菜根，西瓜 / 南瓜的茎（长满了在旁边结果），下界疣，甜浆果丛，可可果
 *   一节节长的   甘蔗、仙人掌（最多 3 格）
 *   树苗        长成树（saplings.ts）
 *   耕地        附近有水或者淋着雨（v20）就湿，没水慢慢变干，干透了又没种东西就变回泥土
 *   草方块、菌丝 往旁边的泥土上蔓延；上面被盖住了变成泥土
 *   树叶        离原木太远（distance 7）就掉
 *   冰、雪层     旁边有光源就化
 *
 * 哪一格什么时候被挑中是 randomTick.ts 的事。这里消耗随机数的顺序和原版一样：
 * tests/growth.test.ts 用原版服务端同一个种子跑出来的结果逐格对照。
 *
 * 另外管两种计划刻：树叶旁边变了 → 1 tick 后重新算 distance；耕地上面压了东西 → 1 tick 后变泥土。
 */
export interface GrowthWorld {
  readonly minY: number
  readonly height: number
  /** 状态；没加载是 null */
  get(x: number, y: number, z: number): number | null
  /** 写一格，通知邻居 */
  set(x: number, y: number, z: number, s: number): void
  /** 天空光、方块光；还没点亮是 null */
  light(x: number, y: number, z: number): { sky: number; block: number } | null
  /** 原版 Level.skyDarken：白天 0，半夜 11 */
  skyDarken(): number
  /** v20：原版 Level.isRainingAt：这一格正淋着雨（雪不算） */
  rainingAt?(x: number, y: number, z: number): boolean
  /** 按战利品表掉东西（树叶掉树苗、棍子、苹果） */
  drop(x: number, y: number, z: number, s: number): void
  /** 耕地变成完整的泥土：站在上面的往上抬 1/16 格（原版 pushEntitiesUp） */
  pushUp?(x: number, y: number, z: number): void
  /** v30：传送门的一格被挑中了：可能走出一只僵尸猪灵 */
  portal?(x: number, y: number, z: number, r: RandomSource): void
}

const block = (n: string) => BLOCK_BY_NAME[`minecraft:${n}`]
const DIRT = block('dirt')
const FARMLAND = block('farmland')
const AIR = BlockType.air
const num = (s: number, p: string) => Number(propOf(s, p))
const f32 = Math.fround

/** 每种会随机刻的方块怎么变 */
type Kind = 'crop' | 'stem' | 'wart' | 'cane' | 'berry' | 'cocoa' | 'sapling' | 'farmland' | 'grass' | 'leaves' | 'ice' | 'snow' | 'portal'
const KIND: Record<string, Kind> = {
  wheat: 'crop', carrots: 'crop', potatoes: 'crop', beetroots: 'crop',
  melon_stem: 'stem', pumpkin_stem: 'stem',
  nether_wart: 'wart', sugar_cane: 'cane', cactus: 'cane', sweet_berry_bush: 'berry', cocoa: 'cocoa',
  farmland: 'farmland', grass_block: 'grass', mycelium: 'grass', ice: 'ice', snow: 'snow', nether_portal: 'portal'
}
const MAX_AGE: Record<string, number> = { wheat: 7, carrots: 7, potatoes: 7, beetroots: 3, nether_wart: 3, sweet_berry_bush: 3, cocoa: 2 }

const kindOf = new Map<number, Kind>()
/** 状态 → 会不会随机刻（原版 isRandomlyTicking：长满的作物、没有腐烂的树叶不会） */
export const RANDOM_TICKING = new Uint8Array(STATE_COUNT)
const HAS_DISTANCE = new Uint8Array(STATE_COUNT)
for (let s = 0; s < STATE_COUNT; s++) {
  const full = NAME_BY_STATE[s] ?? ''
  if (!full.startsWith('minecraft:')) continue
  const n = full.slice(10)
  const leaves = n.endsWith('_leaves')
  if (leaves) HAS_DISTANCE[s] = 1
  const kind: Kind | undefined = KIND[n] ?? (isGrowingSapling(n) ? 'sapling' : leaves ? 'leaves' : undefined)
  if (!kind) continue
  kindOf.set(BLOCK_OF[s], kind)
  if (leaves) RANDOM_TICKING[s] = propOf(s, 'distance') === '7' && propOf(s, 'persistent') === 'false' ? 1 : 0
  else RANDOM_TICKING[s] = n in MAX_AGE && num(s, 'age') >= MAX_AGE[n] ? 0 : 1
}
const short = (s: number) => NAME_BY_STATE[s].slice(10)

/** 从上面照下来的光，被 s 的底面整个挡住吗（原版 LightEngine.getLightBlockInto 里按形状判断的那部分） */
const occludesBelow = (s: number) => OCCLUDE_DOWN[s] === 1 || /^minecraft:(dirt_path|farmland)|_stairs\[.*half=bottom/.test(fullStateName(s))

const HORIZONTAL: [number, number, string][] = [[0, -1, 'north'], [1, 0, 'east'], [0, 1, 'south'], [-1, 0, 'west']]
const SIX: [number, number, number][] = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]]

export class Growth {
  private time = 0
  /** 计划刻："x,y,z" → 到期的 tick */
  private scheduled = new Map<string, number>()

  constructor(
    private readonly w: GrowthWorld,
    /** 原版 Level.random（RandomSource.create()） */
    readonly random: RandomSource = new LegacyRandomSource(BigInt(Math.floor(Math.random() * 2 ** 48)))
  ) {}

  clear(): void {
    this.scheduled.clear()
  }

  // ---------------------------------------------------------------- 随机刻

  randomTick(x: number, y: number, z: number, s: number, r: RandomSource = this.random): void {
    if (!RANDOM_TICKING[s]) return
    const w = this.w
    switch (kindOf.get(BLOCK_OF[s])) {
      case 'crop':
        // 原版 BeetrootBlock：先有 1/3 的机会这次不长，再和别的作物一样
        if (short(s) === 'beetroots' && r.nextInt(3) === 0) return
        if (this.raw(x, y, z) < 9) return
        if (r.nextInt(Math.floor(f32(25 / this.growthSpeed(x, y, z, s))) + 1) === 0) w.set(x, y, z, withState(s, { age: num(s, 'age') + 1 }))
        return
      case 'stem':
        return this.stem(x, y, z, s, r)
      case 'wart':
        if (r.nextInt(10) === 0) w.set(x, y, z, withState(s, { age: num(s, 'age') + 1 }))
        return
      case 'cane':
        return this.cane(x, y, z, s)
      case 'berry':
        if (r.nextInt(5) === 0 && this.raw(x, y + 1, z) >= 9) w.set(x, y, z, withState(s, { age: num(s, 'age') + 1 }))
        return
      case 'cocoa':
        if (r.nextInt(5) === 0) w.set(x, y, z, withState(s, { age: num(s, 'age') + 1 }))
        return
      case 'sapling':
        if (this.bright(x, y + 1, z) >= 9 && r.nextInt(7) === 0) this.growTree(x, y, z, s, r)
        return
      case 'farmland':
        return this.farmland(x, y, z, s)
      case 'grass':
        return this.spread(x, y, z, s, r)
      case 'portal':
        return w.portal?.(x, y, z, r)
      case 'leaves':
        w.drop(x, y, z, s)
        w.set(x, y, z, AIR)
        return
      case 'ice':
        // 原版 IceBlock：方块光 > 11 − 冰自己挡的光；化成水（下界直接没了，那里放不了冰，不管）
        if ((w.light(x, y, z)?.block ?? 0) > 11 - LIGHT_BLOCK[s]) w.set(x, y, z, BlockType.water)
        return
      case 'snow':
        if ((w.light(x, y, z)?.block ?? 0) > 11) {
          w.drop(x, y, z, s)
          w.set(x, y, z, AIR)
        }
        return
    }
  }

  /** 原版 getRawBrightness(pos, 0)：夜里也按白天的天空光算，所以作物夜里照样长。没点亮的当成 0（先不长） */
  private raw(x: number, y: number, z: number): number {
    const l = this.w.light(x, y, z)
    return l ? Math.max(l.sky, l.block) : 0
  }
  /** 原版 getMaxLocalRawBrightness：天空光要减掉天黑的程度，所以草和树苗夜里不长（除非有灯） */
  private bright(x: number, y: number, z: number): number {
    const l = this.w.light(x, y, z)
    return l ? Math.max(l.sky - this.w.skyDarken(), l.block) : 0
  }

  /**
   * 原版 CropBlock.getGrowthSpeed：自己脚下的耕地干 1、湿 3，周围 8 格的耕地各算 1/4；
   * 同一种作物连成片（横竖两个方向都有，或者斜着有）速度减半——所以隔行种长得快
   */
  private growthSpeed(x: number, y: number, z: number, s: number): number {
    const w = this.w
    let f = 1
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const b = w.get(x + dx, y - 1, z + dz)
        let g = 0
        if (b !== null && BLOCK_OF[b] === FARMLAND) g = num(b, 'moisture') > 0 ? 3 : 1
        if (dx || dz) g /= 4
        f += g
      }
    const same = (dx: number, dz: number) => {
      const b = w.get(x + dx, y, z + dz)
      return b !== null && BLOCK_OF[b] === BLOCK_OF[s]
    }
    const ew = same(-1, 0) || same(1, 0)
    const ns = same(0, -1) || same(0, 1)
    if ((ew && ns) || same(-1, -1) || same(1, -1) || same(1, 1) || same(-1, 1)) f /= 2
    return f
  }

  /** 原版 StemBlock.randomTick：没长满就长一级；长满了随机挑一边，是空的、下面是耕地或泥土就结一个瓜 */
  private stem(x: number, y: number, z: number, s: number, r: RandomSource): void {
    if (this.raw(x, y, z) < 9) return
    if (r.nextInt(Math.floor(f32(25 / this.growthSpeed(x, y, z, s))) + 1) !== 0) return
    const age = num(s, 'age')
    if (age < 7) return this.w.set(x, y, z, withState(s, { age: age + 1 }))
    const [dx, dz, facing] = HORIZONTAL[r.nextInt(4)]
    const below = this.w.get(x + dx, y - 1, z + dz)
    if (this.w.get(x + dx, y, z + dz) !== AIR || below === null) return
    if (BLOCK_OF[below] !== FARMLAND && !inTag(NAME_BY_STATE[below], 'minecraft:dirt')) return
    const fruit = short(s).replace('_stem', '')
    this.w.set(x + dx, y, z + dz, block(fruit))
    this.w.set(x, y, z, stateOf(block(`attached_${fruit}_stem`), { facing }))
  }

  /** 甘蔗、仙人掌：上面空着、连自己不到 3 格高，被挑中 16 次长一节 */
  private cane(x: number, y: number, z: number, s: number): void {
    const w = this.w
    if (w.get(x, y + 1, z) !== AIR) return
    let h = 1
    for (; h < 3; h++) {
      const b = w.get(x, y - h, z)
      if (b === null || BLOCK_OF[b] !== BLOCK_OF[s]) break
    }
    if (h >= 3) return
    const age = num(s, 'age')
    if (age < 15) return w.set(x, y, z, withState(s, { age: age + 1 }))
    w.set(x, y, z, withState(s, { age: 0 }))
    w.set(x, y + 1, z, BLOCK_OF[s])
    // 仙人掌旁边挨着方块：长出来马上又掉（原版靠 neighborChanged 安排的计划刻）——“仙人掌农场”的原理
    if (!survives(w, x, y + 1, z, BLOCK_OF[s])) this.schedule(x, y + 1, z, 1)
  }

  private farmland(x: number, y: number, z: number, s: number): void {
    const m = num(s, 'moisture')
    if (this.nearWater(x, y, z) || this.w.rainingAt?.(x, y + 1, z)) {
      if (m < 7) this.w.set(x, y, z, withState(s, { moisture: 7 }))
    } else if (m > 0) this.w.set(x, y, z, withState(s, { moisture: m - 1 }))
    else {
      // 原版 #maintains_farmland：种着东西的不会变回泥土
      const above = this.w.get(x, y + 1, z)
      if (above === null || !/^minecraft:(wheat|carrots|potatoes|beetroots|(attached_)?(melon|pumpkin)_stem|torchflower(_crop)?|pitcher_crop)$/.test(NAME_BY_STATE[above])) this.toDirt(x, y, z)
    }
  }

  /** 原版 FarmBlock.isNearWater：水平 4 格以内、同一层或高一层有水 */
  private nearWater(x: number, y: number, z: number): boolean {
    for (let dy = 0; dy <= 1; dy++)
      for (let dz = -4; dz <= 4; dz++)
        for (let dx = -4; dx <= 4; dx++) {
          const b = this.w.get(x + dx, y + dy, z + dz)
          if (b !== null && FLUIDS[b].kind === FluidKind.water) return true
        }
    return false
  }

  toDirt(x: number, y: number, z: number): void {
    this.w.set(x, y, z, DIRT)
    this.w.pushUp?.(x, y, z)
  }

  /** 原版 SpreadingSnowyDirtBlock.canBeGrass：上面透不透光（一层雪例外） */
  private canBeGrass(x: number, y: number, z: number): boolean {
    const above = this.w.get(x, y + 1, z)
    if (above === null) return true
    if (short(above) === 'snow' && propOf(above, 'layers') === '1') return true
    if (FLUIDS[above].kind && FLUIDS[above].amount === 8) return false
    return LIGHT_BLOCK[above] < 15 && !occludesBelow(above)
  }

  private spread(x: number, y: number, z: number, s: number, r: RandomSource): void {
    const w = this.w
    if (!w.light(x, y + 1, z) && y + 1 < w.minY + w.height) return // 还没点亮
    if (!this.canBeGrass(x, y, z)) return w.set(x, y, z, DIRT)
    if (this.bright(x, y + 1, z) < 9) return
    for (let i = 0; i < 4; i++) {
      const px = x + r.nextInt(3) - 1
      const py = y + r.nextInt(5) - 3
      const pz = z + r.nextInt(3) - 1
      const b = w.get(px, py, pz)
      if (b === null || BLOCK_OF[b] !== DIRT || !this.canBeGrass(px, py, pz)) continue
      const above = w.get(px, py + 1, pz)
      if (above === null || FLUIDS[above].kind === FluidKind.water) continue
      w.set(px, py, pz, withState(BLOCK_OF[s], { snowy: /^(snow|snow_block|powder_snow)$/.test(short(above)) }))
    }
  }

  private growTree(x: number, y: number, z: number, s: number, r: RandomSource): boolean {
    const cells = advanceTree(this.w, r, x, y, z, s)
    for (const c of cells) this.w.set(...c)
    return cells.length > 0
  }

  // ---------------------------------------------------------------- 骨粉

  /**
   * 对着 (x, y, z) 撒一把骨粉（原版 BoneMealItem.growCrop）。返回 false = 这个方块用不了，骨粉不消耗；
   * 树苗只有 45% 的机会起作用，但骨粉照样用掉。草方块（长一片花草）还没做
   */
  boneMeal(x: number, y: number, z: number, s: number): boolean {
    const n = short(s)
    const kind = kindOf.get(BLOCK_OF[s])
    if (kind === 'sapling') {
      if (this.random.nextFloat() < 0.45) this.performBoneMeal(x, y, z, s)
      return true
    }
    const max = kind === 'stem' ? 7 : kind === 'wart' ? -1 : (MAX_AGE[n] ?? -1)
    if (max < 0 || num(s, 'age') >= max) return false
    this.performBoneMeal(x, y, z, s)
    return true
  }

  /** 原版各个方块的 performBonemeal */
  performBoneMeal(x: number, y: number, z: number, s: number, r: RandomSource = this.random): void {
    const kind = kindOf.get(BLOCK_OF[s])
    const age = num(s, 'age')
    const n = short(s)
    if (kind === 'sapling') this.growTree(x, y, z, s, r)
    else if (kind === 'crop') {
      // 一次长 2~5 级，甜菜根只有它的三分之一（0 或 1 级）
      const add = r.nextInt(4) + 2
      const next = Math.min(MAX_AGE[n], age + (n === 'beetroots' ? Math.floor(add / 3) : add))
      if (next !== age) this.w.set(x, y, z, withState(s, { age: next }))
    } else if (kind === 'stem') {
      const next = Math.min(7, age + r.nextInt(4) + 2)
      const grown = withState(s, { age: next })
      this.w.set(x, y, z, grown)
      if (next === 7) this.randomTick(x, y, z, grown, r) // 长满了马上试一次结果
    } else if (kind === 'berry' || kind === 'cocoa') this.w.set(x, y, z, withState(s, { age: age + 1 }))
  }

  // ---------------------------------------------------------------- 计划刻

  private schedule(x: number, y: number, z: number, delay: number): void {
    const k = `${x},${y},${z}`
    if (!this.scheduled.has(k)) this.scheduled.set(k, this.time + delay)
  }

  /** (x, y, z) 变了：旁边的树叶要重新算 distance，下面的耕地可能被压住 */
  changed(x: number, y: number, z: number): void {
    const s = this.w.get(x, y, z)
    if (s === null) return
    const d = distanceAt(s) + 1
    for (const [dx, dy, dz] of SIX) {
      const n = this.w.get(x + dx, y + dy, z + dz)
      // 原版 LeavesBlock.updateShape：新的邻居给不出更近的、也不影响现在的，就不用算
      if (n !== null && HAS_DISTANCE[n] && (d !== 1 || num(n, 'distance') !== d)) this.schedule(x + dx, y + dy, z + dz, 1)
    }
    const below = this.w.get(x, y - 1, z)
    if (below !== null && BLOCK_OF[below] === FARMLAND && !farmlandSurvives(s)) this.schedule(x, y - 1, z, 1)
  }

  /** 每个游戏 tick */
  tick(): void {
    this.time++
    if (!this.scheduled.size) return
    const due = [...this.scheduled].filter(([, t]) => t <= this.time)
    for (const [k] of due) this.scheduled.delete(k)
    for (const [k] of due) {
      const [x, y, z] = k.split(',').map(Number)
      const s = this.w.get(x, y, z)
      if (s !== null) this.scheduledTick(x, y, z, s)
    }
  }

  /** 原版各个方块的 tick */
  scheduledTick(x: number, y: number, z: number, s: number): void {
    if (HAS_DISTANCE[s]) {
      let d = 7
      for (const [dx, dy, dz] of SIX) {
        const n = this.w.get(x + dx, y + dy, z + dz)
        if (n === null) return // 旁边没加载：看不清，先不动
        d = Math.min(d, distanceAt(n) + 1)
      }
      if (d !== num(s, 'distance')) this.w.set(x, y, z, withState(s, { distance: d }))
    } else if (BLOCK_OF[s] === FARMLAND) {
      const above = this.w.get(x, y + 1, z)
      if (above !== null && !farmlandSurvives(above)) this.toDirt(x, y, z)
    } else if (kindOf.get(BLOCK_OF[s]) === 'cane' && !survives(this.w, x, y, z, s)) {
      this.w.drop(x, y, z, s)
      this.w.set(x, y, z, AIR)
    }
  }
}

/** 原版 LeavesBlock.getDistanceAt：原木 0，树叶是它自己的 distance，别的 7 */
export function distanceAt(s: number): number {
  if (HAS_DISTANCE[s]) return num(s, 'distance')
  return inTag(NAME_BY_STATE[s], 'minecraft:logs') ? 0 : 7
}

/** 原版 FarmBlock.canSurvive：上面不能是实心的（栅栏门、移动中的活塞例外） */
const farmlandSurvives = (above: number) => !isSolidBlock(above) || /_fence_gate$|moving_piston$/.test(NAME_BY_STATE[above])
