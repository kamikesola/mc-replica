import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import type { Vec3 } from './physics'

/**
 * 脚下的方块怎么影响移动（v24 从 entity/move.ts 挪出来，玩家、生物也用上）：
 * 冰和粘液块滑，灵魂沙和蜂蜜块走得慢，蜂蜜块上跳不高，贴着蜂蜜块的侧面慢慢往下滑。
 */
const f32 = Math.fround
const table = (o: Record<string, number>, normal: number) => Float32Array.from(NAME_BY_BLOCK, (n) => o[n] ?? normal)

/** 摩擦（原版 Block.friction） */
const FRICTION = table({ 'minecraft:ice': 0.98, 'minecraft:packed_ice': 0.98, 'minecraft:frosted_ice': 0.98, 'minecraft:blue_ice': 0.989, 'minecraft:slime_block': 0.8 }, 0.6)
/** 走路快慢（原版 speedFactor） */
const SPEED = table({ 'minecraft:soul_sand': 0.4, 'minecraft:honey_block': 0.4 }, 1)
/** 跳多高（原版 jumpFactor） */
const JUMP = table({ 'minecraft:honey_block': 0.5 }, 1)
const HONEY = NAME_BY_BLOCK.indexOf('minecraft:honey_block')
const IN_WATER = new Set(['minecraft:water', 'minecraft:bubble_column'])

export const frictionOf = (s: number): number => FRICTION[BLOCK_OF[s]]
/** at：脚所在那一格；under：脚下那一格（原版 Entity.getBlockSpeedFactor，水里不看脚下） */
export function speedFactor(at: number, under: number): number {
  const f = SPEED[BLOCK_OF[at]]
  return f !== 1 || IN_WATER.has(NAME_BY_BLOCK[BLOCK_OF[at]].replace(/flowing_/, '')) ? f : SPEED[BLOCK_OF[under]]
}
/** 原版 getBlockJumpFactor */
export const jumpFactor = (at: number, under: number): number => (JUMP[BLOCK_OF[at]] !== 1 ? JUMP[BLOCK_OF[at]] : JUMP[BLOCK_OF[under]])

const before = (vy: number) => vy / f32(0.98) + 0.08
const after = (vy: number) => (vy - 0.08) * f32(0.98)

/** 贴着蜂蜜块往下滑（原版 HoneyBlock.entityInside）：最快每 tick 0.05 格，落地也不疼。返回 true 就是在滑 */
export function honeySlide(p: Vec3, v: Vec3, onGround: boolean, width: number, height: number, block: (x: number, y: number, z: number) => number): boolean {
  if (onGround || before(v.y) >= -0.08) return false
  const h = width / 2
  let slid = false
  const e = 1e-7
  for (let y = Math.floor(p.y + e); y <= Math.floor(p.y + height - e); y++)
    for (let z = Math.floor(p.z - h + e); z <= Math.floor(p.z + h - e); z++)
      for (let x = Math.floor(p.x - h + e); x <= Math.floor(p.x + h - e); x++) {
        if (BLOCK_OF[block(x, y, z)] !== HONEY || p.y > y + 0.9375 - 1e-7 || before(v.y) >= -0.08) continue
        const far = 0.4375 + f32(width) / 2
        if (Math.abs(x + 0.5 - p.x) + 1e-7 <= far && Math.abs(z + 0.5 - p.z) + 1e-7 <= far) continue
        const old = before(v.y)
        if (old < -0.13) {
          v.x *= -0.05 / old
          v.z *= -0.05 / old
        }
        v.y = after(-0.05)
        slid = true
      }
  return slid
}
