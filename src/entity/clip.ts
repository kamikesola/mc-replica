import { AABB, type ShapeFn, type Vec3 } from '../control/physics'

/**
 * 线段和方块碰撞箱求交（v11.1，原版 BlockGetter.clip + ClipContext.Block.COLLIDER、Fluid.NONE）。
 *
 * 三个地方用到：
 *   怪物看不看得见玩家（Sensing.hasLineOfSight：两只眼睛之间连线）
 *   箭这一 tick 会不会撞到方块
 *   爆炸“看见”一只生物的比例（getSeenPercent：从生物身上很多点往爆炸中心连线，没被挡住的占多少）
 *
 * 和原版一样按格子走（BlockGetter.traverseBlocks：DDA，起点和终点都往外延 1e-7），每一格用它自己的碰撞箱求交，
 * 碰到的第一格就返回（不是所有格子里最近的）；起点就在这一格的碰撞箱里面时，算在起点撞上（VoxelShape.clip）。
 * 玻璃、树叶的碰撞箱是完整方块，所以也挡视线、挡箭；草、花没有碰撞箱，不挡。
 */

export interface ClipHit {
  /** 撞到的点 */
  x: number
  y: number
  z: number
  /** 撞到的方块 */
  bx: number
  by: number
  bz: number
  /** 在线段上的比例 0..1 */
  t: number
}

/** 线段 from → to 撞到的第一个方块；没撞到返回 null（原版 HitResult.Type.MISS） */
export function clipBlocks(shape: ShapeFn, from: Vec3, to: Vec3): ClipHit | null {
  // 原版 VoxelShape.clip：太短的线不算
  if ((to.x - from.x) ** 2 + (to.y - from.y) ** 2 + (to.z - from.z) ** 2 < 1e-7) return null
  // 原版 traverseBlocks：两端各往外延 1e-7（Mth.lerp(-1e-7, to, from)）。写法要和原版一样：
  // 正好斜着穿过格子的棱时，先走哪一格看的就是最后一位小数（v27 用末影人拿方块对出来的）
  const ax = from.x + -1e-7 * (to.x - from.x)
  const ay = from.y + -1e-7 * (to.y - from.y)
  const az = from.z + -1e-7 * (to.z - from.z)
  const bx = to.x + -1e-7 * (from.x - to.x)
  const by = to.y + -1e-7 * (from.y - to.y)
  const bz = to.z + -1e-7 * (from.z - to.z)
  let x = Math.floor(ax)
  let y = Math.floor(ay)
  let z = Math.floor(az)
  const first = cellHit(shape, x, y, z, from, to)
  if (first) return first
  const dx = bx - ax
  const dy = by - ay
  const dz = bz - az
  const sx = Math.sign(dx)
  const sy = Math.sign(dy)
  const sz = Math.sign(dz)
  const tdx = sx === 0 ? Infinity : sx / dx
  const tdy = sy === 0 ? Infinity : sy / dy
  const tdz = sz === 0 ? Infinity : sz / dz
  // 这个方向不动的轴永远跨不过格子边界：Infinity（不能写成 Infinity × 0，那是 NaN，循环会停不下来）
  let tx = sx === 0 ? Infinity : tdx * (sx > 0 ? 1 - frac(ax) : frac(ax))
  let ty = sy === 0 ? Infinity : tdy * (sy > 0 ? 1 - frac(ay) : frac(ay))
  let tz = sz === 0 ? Infinity : tdz * (sz > 0 ? 1 - frac(az) : frac(az))
  while (tx <= 1 || ty <= 1 || tz <= 1) {
    if (tx < ty) {
      if (tx < tz) {
        x += sx
        tx += tdx
      } else {
        z += sz
        tz += tdz
      }
    } else if (ty < tz) {
      y += sy
      ty += tdy
    } else {
      z += sz
      tz += tdz
    }
    const h = cellHit(shape, x, y, z, from, to)
    if (h) return h
  }
  return null
}

const frac = (v: number) => v - Math.floor(v)

/** 一格的碰撞箱和线段（原版 VoxelShape.clip）：起点（往前挪 0.001）在里面就算起点撞上，否则取最近的面 */
function cellHit(shape: ShapeFn, x: number, y: number, z: number, from: Vec3, to: Vec3): ClipHit | null {
  const boxes = shape(x, y, z)
  if (boxes.length === 0) return null
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dz = to.z - from.z
  const px = from.x + dx * 0.001
  const py = from.y + dy * 0.001
  const pz = from.z + dz * 0.001
  for (const b of boxes) if (boxContains(b.move(x, y, z), { x: px, y: py, z: pz })) return { x: px, y: py, z: pz, bx: x, by: y, bz: z, t: 0.001 }
  let best = Infinity
  for (const b of boxes) {
    const t = segmentBox(from, dx, dy, dz, b.move(x, y, z))
    if (t !== null && t < best) best = t
  }
  if (best === Infinity) return null
  return { x: from.x + dx * best, y: from.y + dy * best, z: from.z + dz * best, bx: x, by: y, bz: z, t: best }
}

/**
 * 线段 o + t·d（t ∈ (0, 1)）从外面进入盒子的 t（原版 AABB.clip / clipPoint）：
 * 每个轴只看射线朝着的那一面（往 +x 走看 minX 那一面），t 必须严格大于 0，另外两个坐标在面上（容差 1e-7）。
 * 所以从盒子表面出发、往外走的线不算撞上（站在地上的生物身上的点往上连线，不会被脚下的方块挡住）。
 * 起点在盒子里面的情况由调用的一方先判断（原版 VoxelShape.clip、ProjectileUtil 都是先看 contains）
 */
export function segmentBox(o: Vec3, dx: number, dy: number, dz: number, b: AABB): number | null {
  let t = 1
  let hit = false
  const cp = (d0: number, d1: number, d2: number, begin: number, lo1: number, hi1: number, lo2: number, hi2: number, s0: number, s1: number, s2: number) => {
    const k = (begin - s0) / d0
    const a = s1 + k * d1
    const c = s2 + k * d2
    if (0 < k && k < t && lo1 - 1e-7 < a && a < hi1 + 1e-7 && lo2 - 1e-7 < c && c < hi2 + 1e-7) {
      t = k
      hit = true
    }
  }
  if (dx > 1e-7) cp(dx, dy, dz, b.minX, b.minY, b.maxY, b.minZ, b.maxZ, o.x, o.y, o.z)
  else if (dx < -1e-7) cp(dx, dy, dz, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, o.x, o.y, o.z)
  if (dy > 1e-7) cp(dy, dz, dx, b.minY, b.minZ, b.maxZ, b.minX, b.maxX, o.y, o.z, o.x)
  else if (dy < -1e-7) cp(dy, dz, dx, b.maxY, b.minZ, b.maxZ, b.minX, b.maxX, o.y, o.z, o.x)
  if (dz > 1e-7) cp(dz, dx, dy, b.minZ, b.minX, b.maxX, b.minY, b.maxY, o.z, o.x, o.y)
  else if (dz < -1e-7) cp(dz, dx, dy, b.maxZ, b.minX, b.maxX, b.minY, b.maxY, o.z, o.x, o.y)
  return hit ? t : null
}

/** 点在盒子里（原版 AABB.contains：min ≤ v < max） */
export const boxContains = (b: AABB, p: Vec3) => p.x >= b.minX && p.x < b.maxX && p.y >= b.minY && p.y < b.maxY && p.z >= b.minZ && p.z < b.maxZ

/** 两点之间有没有方块挡着（原版 Sensing.hasLineOfSight 用的是眼睛到眼睛） */
export const lineOfSight = (shape: ShapeFn, from: Vec3, to: Vec3): boolean => clipBlocks(shape, from, to) === null

/** 射线和盒子求交（slab 法），返回距离；起点在盒子里返回 0 */
export function rayBox(o: Vec3, d: Vec3, b: AABB): number | null {
  let t0 = 0
  let t1 = Infinity
  for (const [oa, da, lo, hi] of [
    [o.x, d.x, b.minX, b.maxX],
    [o.y, d.y, b.minY, b.maxY],
    [o.z, d.z, b.minZ, b.maxZ]
  ]) {
    if (Math.abs(da) < 1e-12) {
      if (oa < lo || oa > hi) return null
      continue
    }
    let a = (lo - oa) / da
    let c = (hi - oa) / da
    if (a > c) [a, c] = [c, a]
    t0 = Math.max(t0, a)
    t1 = Math.min(t1, c)
    if (t0 > t1) return null
  }
  return t0
}
