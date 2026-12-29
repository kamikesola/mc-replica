import SHAPES_JSON from '../terrain/blockShapes.json'
import { modBlock } from '../mod/content'
import { BLOCK_OF, FLUID_KIND, FluidKind, NAME_BY_BLOCK, STATE_COUNT } from '../terrain/blocks'
import { AABB, type ShapeFn, type Vec3 } from '../control/physics'
import { clipBlocks } from './clip'

/**
 * 爆炸（v11.1，原版 ServerExplosion，1.21.4）。苦力怕炸开时用（以后 TNT 也是这个）。
 *
 * 1. 哪些方块会被炸掉（calculateExplodedPositions）
 *    从中心往 16×16×16 立方体表面上的 1352 个方向各发一条“射线”，每条的力量 = 半径 × (0.7 + 随机 × 0.6)。
 *    每走 0.3 格：力量减去 (这一格的爆炸抗性 + 0.3) × 0.3，再减 0.225；减完还大于 0，这一格就炸掉。
 *    空气（没有液体）不减抗性。水、岩浆的抗性是 100，所以水里爆炸炸不掉方块；黑曜石 1200、基岩 360 万，炸不动。
 *
 * 2. 伤到哪些生物（hurtEntities）：半径 × 2 范围内
 *    距离比 d = 生物脚下到中心的距离 / (半径 × 2)，d > 1 的不管
 *    可见比例 seen：从生物碰撞箱上的一排点往中心连线，没被方块挡住的占多少（getSeenPercent）
 *    冲击 i = (1 - d) × seen
 *    伤害 = (i² + i) / 2 × 7 × 半径 × 2 + 1     → 苦力怕（半径 3）贴脸是 43（普通难度打玩家），简单 22.5，困难 64.5
 *    击退 = 从中心指向生物眼睛的方向 × i（直接加到速度上）
 *
 * 3. 炸掉的方块按战利品表掉东西，但每个掉落物只有 1 / 半径 的概率留下来（survives_explosion、explosion_decay）。
 *
 * 1 有随机数，原版每次都不一样，没法逐格对照；2 没有随机数，用原版服务端对照过伤害（tests/fixtures/explosion11.1.json）。
 */

const RESISTANCE_BY_NAME = (SHAPES_JSON as unknown as { resistance: Record<string, number> }).resistance

/** 每个状态的爆炸抗性：方块的抗性，有液体（水、岩浆、含水的方块）就至少 100。纯空气是 -1（不算） */
export const RESISTANCE = Float32Array.from({ length: STATE_COUNT }, (_, s) => {
  const n = NAME_BY_BLOCK[BLOCK_OF[s]]
  const fluid = FLUID_KIND[s] !== FluidKind.none
  if (/^minecraft:(cave_|void_)?air$/.test(n) && !fluid) return -1
  return Math.max(modBlock(n)?.resistance ?? RESISTANCE_BY_NAME[n] ?? 0, fluid ? 100 : 0)
})

const f32 = Math.fround

export interface ExplosionWorld {
  block(x: number, y: number, z: number): number
  /** 世界的高度范围（出了范围的射线停下） */
  minY: number
  maxY: number
  /** v25：这一格炸不掉，也挡不住（点着的 TNT 矿车不炸铁轨和铁轨下面的方块） */
  spared?(x: number, y: number, z: number): boolean
  /** v41：这一格的抗性最多算多少（蓝色的凋灵头颅把撞得碎的方块都当成 0.8） */
  cap?(x: number, y: number, z: number): number
}

/** 会被炸掉的方块（原版 calculateExplodedPositions）。random 是 nextFloat：原版用的是世界的随机数 */
export function explodedBlocks(world: ExplosionWorld, cx: number, cy: number, cz: number, radius: number, random: () => number): [number, number, number][] {
  const seen = new Set<string>()
  const out: [number, number, number][] = []
  for (let j = 0; j < 16; j++)
    for (let k = 0; k < 16; k++)
      for (let l = 0; l < 16; l++) {
        if (j !== 0 && j !== 15 && k !== 0 && k !== 15 && l !== 0 && l !== 15) continue
        let d0 = f32(f32(f32(j / 15) * 2) - 1)
        let d1 = f32(f32(f32(k / 15) * 2) - 1)
        let d2 = f32(f32(f32(l / 15) * 2) - 1)
        const d3 = Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2)
        d0 /= d3
        d1 /= d3
        d2 /= d3
        let f = f32(radius * f32(0.7 + f32(random() * 0.6)))
        let x = cx
        let y = cy
        let z = cz
        for (; f > 0; f = f32(f - 0.22500001)) {
          const bx = Math.floor(x)
          const by = Math.floor(y)
          const bz = Math.floor(z)
          if (by < world.minY || by >= world.maxY) break
          let r = RESISTANCE[world.block(bx, by, bz)]
          if (world.cap && r > 0) r = Math.min(r, world.cap(bx, by, bz))
          const spared = world.spared?.(bx, by, bz) ?? false
          if (r >= 0) f = f32(f - f32(f32((spared ? 0 : r) + 0.3) * 0.3))
          if (f > 0 && !spared) {
            const key = `${bx},${by},${bz}`
            if (!seen.has(key)) {
              seen.add(key)
              out.push([bx, by, bz])
            }
          }
          x += d0 * f32(0.3)
          y += d1 * f32(0.3)
          z += d2 * f32(0.3)
        }
      }
  return out
}

/**
 * 爆炸“看见”一个碰撞箱的比例（原版 ServerExplosion.getSeenPercent）：
 * 在碰撞箱里按 1 / (边长 × 2 + 1) 的步长取点（x、z 方向居中），每个点往中心连线，没撞到方块的占多少
 */
export function seenPercent(shape: ShapeFn, center: Vec3, box: AABB): number {
  const d0 = 1 / ((box.maxX - box.minX) * 2 + 1)
  const d1 = 1 / ((box.maxY - box.minY) * 2 + 1)
  const d2 = 1 / ((box.maxZ - box.minZ) * 2 + 1)
  const d3 = (1 - Math.floor(1 / d0) * d0) / 2
  const d4 = (1 - Math.floor(1 / d2) * d2) / 2
  if (d0 < 0 || d1 < 0 || d2 < 0) return 0
  let i = 0
  let j = 0
  for (let a = 0; a <= 1; a += d0)
    for (let b = 0; b <= 1; b += d1)
      for (let c = 0; c <= 1; c += d2) {
        const p = { x: box.minX + a * (box.maxX - box.minX) + d3, y: box.minY + b * (box.maxY - box.minY), z: box.minZ + c * (box.maxZ - box.minZ) + d4 }
        if (!clipBlocks(shape, p, center)) i++
        j++
      }
  return f32(f32(i) / f32(j))
}

/** 原版 EntityDimensions.makeBoundingBox：半宽和高是 float（宽 0.6 的半宽是 0.30000001192…） */
export function entityBox(pos: Vec3, width: number, height: number): AABB {
  const h = f32(f32(width) / 2)
  const ht = f32(height)
  return new AABB(pos.x - h, pos.y, pos.z - h, pos.x + h, pos.y + ht, pos.z + h)
}

export interface ExplosionHit {
  /** 受到的伤害（还没算护甲、难度） */
  damage: number
  /** 加到速度上的击退 */
  push: Vec3
}

/**
 * 爆炸对一个生物（原版 hurtEntities）：pos 是脚下，eyeY 是眼睛高度（方向用眼睛，距离用脚下）。
 * 太远（超过半径 × 2）返回 null
 */
export function explosionHit(shape: ShapeFn, center: Vec3, radius: number, pos: Vec3, eyeY: number, width: number, height: number): ExplosionHit | null {
  const f = f32(radius * 2)
  const d0 = Math.sqrt((pos.x - center.x) ** 2 + (pos.y - center.y) ** 2 + (pos.z - center.z) ** 2) / f
  if (d0 > 1) return null
  let dx = pos.x - center.x
  let dy = eyeY - center.y
  let dz = pos.z - center.z
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
  if (len === 0) return null
  dx /= len
  dy /= len
  dz /= len
  const seen = seenPercent(shape, center, entityBox(pos, width, height))
  // 原版 ExplosionDamageCalculator.getEntityDamageAmount
  const i = (1 - d0) * seen
  const damage = f32(((i * i + i) / 2) * 7 * f + 1)
  const k = (1 - d0) * seen
  return { damage, push: { x: dx * k, y: dy * k, z: dz * k } }
}
