import { modBlock } from '../mod/content'
import { BLOCK_COUNT, BLOCK_OF, BlockType, FLUIDS, FluidKind, NAME_BY_BLOCK, parseState, propOf, STURDY } from './blocks'
import { DIR_VEC, inTag, type PlaceWorld } from './placement'

/**
 * 会往下掉的方块（v22，原版 FallingBlock）：沙子、沙砾、混凝土粉末、铁砧、龙蛋。
 *
 * 放下的时候、旁边变了的时候，约好 2 tick 以后看一眼脚下（龙蛋 5 tick）：是空的就变成实体往下掉（entity/fallingBlock.ts）。
 * 所以挖掉一根沙柱最下面的一格，上面的一格接一格地下来，不是一整根一起掉。
 * 生成的世界里悬空的沙子没人碰过，不会掉，和原版一样。
 */

/** 方块 → 掉之前等几 tick（0 = 不会掉） */
export const FALL_DELAY = Uint8Array.from({ length: BLOCK_COUNT }, (_, b) => {
  const n = NAME_BY_BLOCK[b] ?? ''
  if (modBlock(n)?.falling) return 2
  if (n === 'minecraft:dragon_egg') return 5
  return /^minecraft:(sand|red_sand|gravel|suspicious_sand|suspicious_gravel|\w+_concrete_powder|(chipped_|damaged_)?anvil)$/.test(n) ? 2 : 0
})
export const isFalling = (s: number): boolean => FALL_DELAY[BLOCK_OF[s]] > 0
export const isAnvil = (s: number): boolean => /^minecraft:(chipped_|damaged_)?anvil$/.test(NAME_BY_BLOCK[BLOCK_OF[s]])
export const isPowder = (s: number): boolean => NAME_BY_BLOCK[BLOCK_OF[s]].endsWith('_concrete_powder')

const nameOf = (s: number) => (NAME_BY_BLOCK[BLOCK_OF[s]] ?? '').slice(10)

/** 上面的沙子会不会掉进这一格（原版 FallingBlock.isFree）：空气、火、流体、草这种能替换的 */
export const isFree = (s: number): boolean => s === BlockType.air || inTag('fire', s) || /^(water|lava|cave_air|void_air)$/.test(nameOf(s)) || inTag('replaceable', s)

/** 掉到这一格时能不能把它替换掉（原版 canBeReplaced，手上是空的）：雪只有一层的行 */
export const canLandIn = (s: number): boolean => (nameOf(s) === 'snow' ? propOf(s, 'layers') === '1' : inTag('replaceable', s) || s === BlockType.air || nameOf(s) === 'sculk_vein')

/** 混凝土粉末碰到这一格会变硬吗（有水，不管是不是含在方块里） */
const wet = (s: number): boolean => FLUIDS[s].kind === FluidKind.water
export const hardened = (s: number): number => parseState(NAME_BY_BLOCK[BLOCK_OF[s]].replace('_concrete_powder', '_concrete')) ?? s

/**
 * 粉末旁边有没有水（原版 ConcretePowderBlock.touchesLiquid）：上面和四周；下面的不算，除非自己这一格就是水（here）。
 * 含水的方块朝着粉末的那一面是整面的，水出不来
 */
export function touchesWater(w: Pick<PlaceWorld, 'get'>, x: number, y: number, z: number, here: number): boolean {
  for (let d = 0; d < 6; d++) {
    if (d === 0 && !wet(here)) continue
    const [dx, dy, dz] = DIR_VEC[d]
    const n = w.get(x + dx, y + dy, z + dz)
    // 朝着粉末的那一面：方向反过来（placement 的方向和 STURDY 的位是同一个顺序）
    if (n !== null && wet(n) && !((STURDY[n] >> (d ^ 1)) & 1)) return true
  }
  return false
}

/** 铁砧砸一下：好的 → 开裂的 → 损坏的 → 没了（null） */
export function wornAnvil(s: number): number | null {
  const facing = propOf(s, 'facing')
  const next = { anvil: 'chipped_anvil', chipped_anvil: 'damaged_anvil' }[nameOf(s)]
  return next ? parseState(`minecraft:${next}[facing=${facing}]`)! : null
}

export interface FallingWorld {
  get(x: number, y: number, z: number): number | null
  readonly minY: number
  /** 混凝土粉末碰到水，变硬 */
  set(x: number, y: number, z: number, s: number): void
  /** 脚下空了：把方块换成实体 */
  drop(x: number, y: number, z: number, s: number): void
}

/** 记着哪些方块要看一眼脚下（计划刻） */
export class Falling {
  private time = 0
  private scheduled = new Map<string, number>()

  constructor(private readonly w: FallingWorld) {}

  clear(): void {
    this.scheduled.clear()
  }

  get size(): number {
    return this.scheduled.size
  }

  /** (x, y, z) 变了：它自己和旁边 6 格里会掉的，过一会儿看看脚下（原版 onPlace / updateShape） */
  changed(x: number, y: number, z: number): void {
    this.touch(x, y, z)
    for (const [dx, dy, dz] of DIR_VEC) this.touch(x + dx, y + dy, z + dz)
  }

  private touch(x: number, y: number, z: number): void {
    const s = this.w.get(x, y, z)
    if (s === null || !isFalling(s)) return
    if (isPowder(s) && touchesWater(this.w, x, y, z, s)) return this.w.set(x, y, z, hardened(s))
    const k = `${x},${y},${z}`
    if (!this.scheduled.has(k)) this.scheduled.set(k, this.time + FALL_DELAY[BLOCK_OF[s]])
  }

  tick(): void {
    this.time++
    if (!this.scheduled.size) return
    for (const [k, t] of [...this.scheduled]) {
      if (t > this.time) continue
      this.scheduled.delete(k)
      const [x, y, z] = k.split(',').map(Number)
      const s = this.w.get(x, y, z)
      const below = this.w.get(x, y - 1, z)
      if (s === null || !isFalling(s) || y < this.w.minY || (below !== null && !isFree(below)) || (below === null && y > this.w.minY)) continue
      this.w.drop(x, y, z, s)
    }
  }
}
